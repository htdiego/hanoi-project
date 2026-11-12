import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const projectId = 'demo-hanoi-collect'
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('此測試只能透過 npm run test:emulator 在本機模擬器執行。')
}
const db = getFirestore(initializeApp({ projectId }))
const endpoint = `http://127.0.0.1:5001/${projectId}/asia-east1/uploadEvents`
async function anonymous() {
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
  })
  assert.equal(response.status, 200)
  return response.json()
}
async function upload(events, token) {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ data: { events } }),
  })
  return { status: response.status, body: await response.json() }
}
function game(overrides = {}) {
  return {
    event_id: crypto.randomUUID(), player_id: crypto.randomUUID(), session_id: crypto.randomUUID(), game_id: crypto.randomUUID(), seq: 1,
    t_client: new Date().toISOString(), t_mono_ms: 100, app_version: '0.12.0-pilot', config_hash: 'integration-test',
    is_pilot: true, is_practice: true, type: 'game_start', n_disks: 3, attempt_no: 1,
    start_state: '0,0,0', mode: 'prototype', optimal_total: 7, ...overrides,
  }
}
test('real Auth → callable Function → Firestore contracts', { timeout: 120_000 }, async t => {
  const first = await anonymous(), other = await anonymous()
  const original = game()
  await t.test('anonymous token is mandatory', async () => {
    const response = await upload([original])
    assert.equal(response.status, 401)
    assert.equal(response.body.error.status, 'UNAUTHENTICATED')
  })
  await t.test('accept and retain raw payload with trusted ownership metadata', async () => {
    const response = await upload([original], first.idToken)
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.deepEqual(response.body.result.acceptedEventIds, [original.event_id])
    const snapshot = await db.doc(`events/${original.session_id}_1`).get()
    assert.deepEqual(snapshot.get('event'), original)
    assert.equal(snapshot.get('owner_uid'), first.localId)
    assert.ok(snapshot.get('received_at'))
  })
  await t.test('lost acknowledgment and concurrent retries remain a single event', async () => {
    const before = (await db.collection('events').count().get()).data().count
    const reversed = Object.fromEntries(Object.entries(original).reverse())
    for (const response of await Promise.all([upload([original], first.idToken), upload([reversed], first.idToken)])) {
      assert.equal(response.status, 200)
      assert.deepEqual(response.body.result.acceptedEventIds, [original.event_id])
    }
    assert.equal((await db.collection('events').count().get()).data().count, before)
  })
  await t.test('same document ID with altered content is rejected and never overwrites', async () => {
    const response = await upload([{ ...original, t_mono_ms: 101 }], first.idToken)
    assert.equal(response.body.result.rejected[0].code, 'event-conflict')
    assert.equal((await db.doc(`events/${original.session_id}_1`).get()).get('event.t_mono_ms'), 100)
  })
  await t.test('another UID cannot append to an existing player', async () => {
    const response = await upload([game({ player_id: original.player_id })], other.idToken)
    assert.equal(response.body.result.rejected[0].code, 'owner-mismatch')
  })
  await t.test('session and event UUID cannot be reassigned', async () => {
    const sessionConflict = await upload([game({ session_id: original.session_id, seq: 2 })], first.idToken)
    assert.equal(sessionConflict.body.result.rejected[0].code, 'owner-mismatch')
    const idConflict = await upload([game({ event_id: original.event_id })], first.idToken)
    assert.equal(idConflict.body.result.rejected[0].code, 'event-id-conflict')
  })
  await t.test('invalid event is rejected individually while another event is accepted', async () => {
    const valid = game(), invalid = game({ email: 'not-allowed@example.com' })
    const response = await upload([valid, invalid], first.idToken)
    assert.deepEqual(response.body.result.acceptedEventIds, [valid.event_id])
    assert.deepEqual(response.body.result.rejected, [{ eventId: invalid.event_id, retryable: false, code: 'invalid-event' }])
  })
  await t.test('none decision points are stored without requiring hint_shown', async () => {
    const decision = { ...game(), type: 'decision_point', dp_id: crypto.randomUUID(), move_idx: 2,
      trigger_reasons: ['long_pause'], state: '1,2,0', dist: 5, pause_ms: 10000, moves_since_progress: 0,
      probs: { none: .25, review: .25, subgoal: .25, planning: .25 }, arm: 'none', rng_draw: 0.1, is_demo: true }
    for (const key of ['n_disks', 'attempt_no', 'start_state', 'mode', 'optimal_total']) delete decision[key]
    assert.deepEqual((await upload([decision], first.idToken)).body.result.acceptedEventIds, [decision.event_id])
  })
  await t.test('offline queued events from successive players retain their player IDs', async () => {
    const older = game({ player_id: original.player_id, session_id: original.session_id, seq: 2 })
    const next = game()
    const response = await upload([older, next], first.idToken)
    assert.deepEqual(response.body.result.acceptedEventIds, [older.event_id, next.event_id])
    assert.equal((await db.doc(`events/${older.session_id}_2`).get()).get('event.player_id'), original.player_id)
    assert.equal((await db.doc(`events/${next.session_id}_1`).get()).get('event.player_id'), next.player_id)
  })
  await t.test('duplicate IDs in one request reject the batch; formal data is not accepted by pilot API', async () => {
    assert.equal((await upload([original, original], first.idToken)).status, 400)
    const formal = game({ is_pilot: false, is_practice: false, mode: 'collect' })
    assert.equal((await upload([formal], first.idToken)).body.result.rejected[0].code, 'invalid-event')
    assert.equal((await upload(Array.from({ length: 101 }, () => game()), first.idToken)).status, 400)
  })
  await t.test('simultaneous first uploads resolve player ownership atomically', async () => {
    const player = crypto.randomUUID()
    const responses = await Promise.all([upload([game({ player_id: player })], first.idToken), upload([game({ player_id: player })], other.idToken)])
    assert.equal(responses.filter(response => response.body.result.acceptedEventIds.length === 1).length, 1)
    assert.equal(responses.filter(response => response.body.result.rejected[0]?.code === 'owner-mismatch').length, 1)
  })
  await t.test('web client cannot read, overwrite, delete, or create Firestore documents directly', async () => {
    const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents/events/${original.session_id}_1`
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const response = await fetch(url, { method, headers: { Authorization: `Bearer ${first.idToken}`, 'Content-Type': 'application/json' },
        ...(method === 'PATCH' ? { body: JSON.stringify({ fields: {} }) } : {}) })
      assert.equal(response.status, 403, `${method}: ${await response.text()}`)
    }
    const response = await fetch(url.replace(`/${original.session_id}_1`, '?documentId=forbidden'), {
      method: 'POST', headers: { Authorization: `Bearer ${first.idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: {} }),
    })
    assert.equal(response.status, 403)
  })
  await t.test('administrator JSONL export preserves raw events and refuses overwrite', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'hanoi-export-test-'))
    const file = join(directory, 'pilot.jsonl')
    try {
      const child = spawnSync(process.execPath, ['scripts/export-events.mjs', '--out', file], { encoding: 'utf8', timeout: 30_000 })
      assert.equal(child.status, 0, child.stderr)
      const exported = (await readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
      assert.deepEqual(exported.find(event => event.event_id === original.event_id), original)
      assert.ok(exported.every(event => event.is_pilot === true && !('owner_uid' in event)))
      const second = spawnSync(process.execPath, ['scripts/export-events.mjs', '--out', file], { encoding: 'utf8', timeout: 30_000 })
      assert.notEqual(second.status, 0)
      assert.match(second.stderr, /EEXIST/)
    } finally {
      await unlink(file)
      await rmdir(directory)
    }
  })
  await db.terminate()
})
