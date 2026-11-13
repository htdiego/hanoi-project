import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { initializeApp as initializeAdminApp } from 'firebase-admin/app'
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore'
import { initializeApp, deleteApp } from 'firebase/app'
import { initializeAuth, inMemoryPersistence, connectAuthEmulator, signInAnonymously } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator, writeBatch, doc, getDoc, getDocs, collection, deleteDoc, disableNetwork, enableNetwork, terminate, setLogLevel } from 'firebase/firestore'
import { createFirestoreUploader } from '../src/firestoreUpload.ts'
import { documentId } from '../src/eventSchema.ts'
import { game, allTypes } from './fixtures.ts'

const projectId = 'demo-hanoi-spark-tests'
if (process.env.GCLOUD_PROJECT !== projectId || !process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('請使用 npm run test:emulator；測試必須在隔離的 demo 專案執行。')
}
const admin = getAdminFirestore(initializeAdminApp({ projectId }))
const clients = []
setLogLevel('silent') // Expected permission-denied tests should not flood the console.
async function client(login = true, timeout = 15000, onWrite) {
  const app = initializeApp({ projectId, apiKey: 'demo-api-key', appId: 'demo-test' }, crypto.randomUUID())
  const auth = initializeAuth(app, { persistence: inMemoryPersistence })
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true })
  const db = getFirestore(app)
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':')
  connectFirestoreEmulator(db, host, Number(port))
  clients.push({ app, db })
  const uid = login ? (await signInAnonymously(auth)).user.uid : 'not-signed-in'
  return { db, uid, upload: createFirestoreUploader(db, timeout, onWrite) }
}
function rawBatch(db, uid, event, { marker = true, register = true, id = documentId(event) } = {}) {
  const batch = writeBatch(db)
  if (register) {
    batch.set(doc(db, 'players', event.player_id), { owner_uid: uid }, { merge: true })
    batch.set(doc(db, 'sessions', event.session_id), { owner_uid: uid, player_id: event.player_id }, { merge: true })
  }
  batch.set(doc(db, 'events', id), { event, owner_uid: uid }, { mergeFields: ['event','owner_uid'] })
  if (marker) batch.set(doc(db, 'eventIds', event.event_id), { owner_uid: uid, document_id: id }, { merge: true })
  return batch
}
const denied = promise => assert.rejects(promise, error => error.code === 'permission-denied')

test('Spark Web SDK → Auth → Firestore rules', { timeout: 180000 }, async t => {
  try {
    const first = await client(), other = await client()
    const original = game()
    await t.test('unauthenticated writes are rejected by Firestore', async () => {
      const guest = await client(false)
      await denied(rawBatch(guest.db, guest.uid, game()).commit())
    })
    await t.test('all ten actual event types pass server rules and preserve raw payloads', async () => {
      const events = allTypes()
      const response = await first.upload(first.uid, events)
      assert.deepEqual(response.rejected, [], JSON.stringify(response.rejected.map(item => ({ ...item, type: events.find(event => event.event_id === item.eventId)?.type }))))
      assert.deepEqual(response.acceptedEventIds, events.map(event => event.event_id))
      for (const event of events) {
        const snapshot = await admin.doc(`events/${documentId(event)}`).get()
        assert.deepEqual(snapshot.get('event'), event)
        assert.equal(snapshot.get('owner_uid'), first.uid)
      }
    })
    await t.test('first write, lost acknowledgment, concurrent retry and reordered object keys', async () => {
      assert.deepEqual((await first.upload(first.uid, [original])).acceptedEventIds, [original.event_id])
      const before = (await admin.collection('events').count().get()).data().count
      const reordered = Object.fromEntries(Object.entries(original).reverse())
      const replies = await Promise.all([first.upload(first.uid, [original]), first.upload(first.uid, [reordered])])
      assert.ok(replies.every(reply => reply.acceptedEventIds[0] === original.event_id))
      assert.equal((await admin.collection('events').count().get()).data().count, before)
    })
    await t.test('usage observes successful document writes including no-op retries without creating measurement documents', async () => {
      const observations = []
      const measured = await client(true, 15000, observation => observations.push(observation))
      const event = game()
      await measured.upload(measured.uid,[event])
      await measured.upload(measured.uid,[event])
      const confirmed = observations.filter(item => item.outcome === 'confirmed')
      assert.equal(confirmed.reduce((sum,item) => sum+item.documentWrites,0),6)
      assert.deepEqual(confirmed.map(item => [item.phase,item.documentWrites]),[['registration',2],['event',2],['event',2]])
      const before = (await admin.collection('events').count().get()).data().count
      const brokenMeasurement = createFirestoreUploader(measured.db,15000,() => { throw new Error('blocked local storage') })
      assert.deepEqual((await brokenMeasurement(measured.uid,[event])).acceptedEventIds,[event.event_id])
      assert.equal((await admin.collection('events').count().get()).data().count,before)
    })
    await t.test('valid 4/5-disk moves and illegal attempts stay within the Rules budget', async () => {
      const template = allTypes()[2]
      for (const n of [4,5]) {
        const event = { ...template, event_id: crypto.randomUUID(), session_id: crypto.randomUUID(), player_id: crypto.randomUUID(),
          disk: n, state_before: [...Array(n-1).fill(1),0].join(','), state_after: [...Array(n-1).fill(1),2].join(','),
          dist_before: 2**(n-1), dist_after: 2**(n-1)-1 }
        const reply = await first.upload(first.uid,[event])
        assert.deepEqual(reply.acceptedEventIds,[event.event_id],JSON.stringify({ n, ...reply }))
      }
      const illegal = { ...template, event_id: crypto.randomUUID(), session_id: crypto.randomUUID(), disk: 2,
        state_before: '2,0,0', state_after: '2,0,0', dist_before: 6, dist_after: 6, is_legal: false, is_optimal: false, move_idx: null }
      assert.deepEqual((await first.upload(first.uid,[illegal])).acceptedEventIds,[illegal.event_id])
    })
    await t.test('same document with changed content is rejected; removing optional fields cannot hide changes', async () => {
      await denied(rawBatch(first.db, first.uid, { ...original, t_mono_ms: 101 }).commit())
      const event = { ...allTypes()[8], reason: 'player_requested' }
      await first.upload(first.uid, [event])
      const { reason, ...withoutReason } = event
      assert.equal(reason, 'player_requested')
      const reply = await first.upload(first.uid, [withoutReason])
      assert.equal(reply.rejected[0].retryable, false)
      assert.equal((await admin.doc(`events/${documentId(event)}`).get()).get('event.reason'), reason)
    })
    await t.test('another UID cannot claim an existing player, session or event', async () => {
      for (const event of [game({ player_id: original.player_id }), game({ session_id: original.session_id }), original]) {
        const reply = await other.upload(other.uid, [event])
        assert.equal(reply.rejected[0].code, 'permission-denied')
      }
    })
    await t.test('event UUID uniqueness, exact document IDs and atomic marker linkage are enforced', async () => {
      await denied(rawBatch(first.db, first.uid, game({ event_id: original.event_id })).commit())
      await denied(rawBatch(first.db, first.uid, game(), { marker: false }).commit())
      await denied(rawBatch(first.db, first.uid, game(), { id: 'wrong-document-id' }).commit())
      const batch = writeBatch(first.db)
      batch.set(doc(first.db, 'eventIds', crypto.randomUUID()), { owner_uid: first.uid, document_id: documentId(original) })
      await denied(batch.commit())
    })
    await t.test('direct SDK bypass cannot submit extra personal fields, formal data or invalid boards', async () => {
      for (const event of [game({ email: 'forbidden@example.com' }), game({ is_pilot: false }), game({ mode: 'collect' }),
        game({ seq: 0 }), game({ start_state: '2,2,2' }), game({ optimal_total: 8 }), game({ game_id: null })]) {
        await denied(rawBatch(first.db, first.uid, event).commit())
      }
    })
    await t.test('server rejects inconsistent moves, timings, probabilities, RNG and hint parameters', async () => {
      const events = allTypes()
      const move = events[2], decision = events[3], shown = events[5]
      for (const event of [{ ...move, disk: 3 }, { ...move, state_after: '2,2,2' }, { ...move, active_operation_ms: 1000 },
        { ...decision, arm: 'none' }, { ...decision, probs: { none: 0, review: 0, subgoal: 0, planning: 1 } },
        { ...shown, params: { disk: 6, from: 0, to: 2 } }]) await denied(rawBatch(first.db, first.uid, event).commit())
    })
    await t.test('partial rejection keeps valid events and none decisions do not require hint_shown', async () => {
      const valid = game(), invalid = game({ email: 'invalid@example.com' })
      const response = await first.upload(first.uid, [invalid, valid])
      assert.deepEqual(response.acceptedEventIds, [valid.event_id])
      assert.equal(response.rejected[0].code, 'invalid-event')
      const none = { ...allTypes()[3], trigger_reasons: ['periodic'], probs: { none: .25, review: .25, subgoal: .25, planning: .25 }, rng_draw: 0, arm: 'none' }
      assert.deepEqual((await first.upload(first.uid, [none])).acceptedEventIds, [none.event_id])
    })
    await t.test('client cannot read any collection, delete, or change stored metadata', async () => {
      for (const path of [`events/${documentId(original)}`, `players/${original.player_id}`, `sessions/${original.session_id}`, `eventIds/${original.event_id}`]) {
        await denied(getDoc(doc(first.db, path)))
        await denied(deleteDoc(doc(first.db, path)))
      }
      await denied(getDocs(collection(first.db, 'events')))
      const batch = writeBatch(first.db)
      batch.set(doc(first.db, 'events', documentId(original)), { owner_uid: other.uid }, { merge: true })
      await denied(batch.commit())
    })
    await t.test('concurrent first claims bind a player to exactly one UID', async () => {
      const player = crypto.randomUUID()
      const replies = await Promise.all([first.upload(first.uid, [game({ player_id: player })]), other.upload(other.uid, [game({ player_id: player })])])
      assert.equal(replies.filter(reply => reply.acceptedEventIds.length === 1).length, 1)
      assert.equal(replies.filter(reply => reply.rejected[0]?.code === 'permission-denied').length, 1)
    })
    await t.test('offline writes are not acknowledged locally; reconnect retries settle without duplication', async () => {
      const offline = await client(true, 250)
      const event = game()
      await disableNetwork(offline.db)
      const reply = await offline.upload(offline.uid, [event])
      assert.deepEqual(reply.acceptedEventIds, [])
      assert.equal(reply.rejected[0].retryable, true)
      assert.equal((await admin.doc(`events/${documentId(event)}`).get()).exists, false)
      await enableNetwork(offline.db)
      const response = await createFirestoreUploader(offline.db)(offline.uid, [event])
      assert.deepEqual(response.acceptedEventIds, [event.event_id])
      assert.equal((await admin.collection('events').where('event.event_id', '==', event.event_id).get()).size, 1)
    })
    await t.test('two offline participants keep their original player IDs and sessions', async () => {
      const older = game({ player_id: original.player_id, session_id: original.session_id, seq: 2 })
      const next = game()
      assert.deepEqual((await first.upload(first.uid, [older, next])).acceptedEventIds, [older.event_id,next.event_id])
      assert.equal((await admin.doc(`events/${documentId(older)}`).get()).get('event.player_id'), original.player_id)
    })
    await t.test('legacy server metadata survives exact retries', async () => {
      const event = game()
      await admin.doc(`players/${event.player_id}`).set({ owner_uid: first.uid, created_at: new Date() })
      await admin.doc(`sessions/${event.session_id}`).set({ owner_uid: first.uid, player_id: event.player_id, created_at: new Date() })
      const ref = admin.doc(`events/${documentId(event)}`)
      await ref.set({ event, owner_uid: first.uid, payload_hash: 'legacy-hash', received_at: new Date() })
      await admin.doc(`eventIds/${event.event_id}`).set({ owner_uid: first.uid, document_id: documentId(event) })
      const before = (await ref.get()).data()
      assert.deepEqual((await first.upload(first.uid, [event])).acceptedEventIds, [event.event_id])
      assert.deepEqual((await ref.get()).data(), before)
    })
    await t.test('administrator export works without client reads or Functions', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'hanoi-spark-export-'))
      const file = join(directory, 'pilot.jsonl')
      try {
        const child = spawnSync(process.execPath, ['scripts/export-events.mjs', '--project', projectId, '--out', file], { encoding: 'utf8', timeout: 30000 })
        assert.equal(child.status, 0, child.stderr)
        const events = (await readFile(file,'utf8')).trim().split('\n').map(line => JSON.parse(line))
        assert.deepEqual(events.find(event => event.event_id === original.event_id), original)
      } finally { await unlink(file); await rmdir(directory) }
    })
  } finally {
    for (const { db, app } of clients) { await terminate(db); await deleteApp(app) }
    await admin.terminate()
  }
})
