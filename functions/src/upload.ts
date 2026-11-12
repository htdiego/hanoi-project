import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { HttpsError } from 'firebase-functions/v2/https'
import { documentId, eventHash, eventSchema, type EventRecord, type UploadResult } from './events.js'

export async function uploadBatch(db: Firestore, uid: string, input: unknown): Promise<UploadResult> {
  if (!input || typeof input !== 'object' || !('events' in input) || !Array.isArray(input.events) || input.events.length < 1 || input.events.length > 100) {
    throw new HttpsError('invalid-argument', '每批必須包含 1 到 100 筆事件。')
  }
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > 256 * 1024) throw new HttpsError('invalid-argument', '批次過大。')
  const result: UploadResult = { acceptedEventIds: [], rejected: [] }
  const candidates: { event: EventRecord; hash: string; id: string }[] = []
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const raw of input.events) {
    const parsed = eventSchema.safeParse(raw)
    if (!parsed.success || Buffer.byteLength(JSON.stringify(raw), 'utf8') > 16 * 1024) {
      const eventId = typeof raw?.event_id === 'string' ? raw.event_id.slice(0, 128) : ''
      result.rejected.push({ eventId, retryable: false, code: 'invalid-event' })
      continue
    }
    const event = parsed.data
    const id = documentId(event)
    if (ids.has(event.event_id) || keys.has(id)) throw new HttpsError('invalid-argument', '同一批次不能重複事件識別碼。')
    ids.add(event.event_id)
    keys.add(id)
    candidates.push({ event, hash: eventHash(event), id })
  }
  if (!candidates.length) return result
  // Reject ambiguous session ownership before the transaction, regardless of input order.
  const sessionPlayers = new Map<string, Set<string>>()
  for (const { event } of candidates) {
    const owners = sessionPlayers.get(event.session_id) ?? new Set<string>()
    owners.add(event.player_id)
    sessionPlayers.set(event.session_id, owners)
  }
  return db.runTransaction(async tx => {
    const output: UploadResult = { acceptedEventIds: [], rejected: [...result.rejected] }
    const players = [...new Set(candidates.map(c => c.event.player_id))]
    const sessions = [...sessionPlayers.keys()]
    const playerRefs = players.map(id => db.collection('players').doc(id))
    const sessionRefs = sessions.map(id => db.collection('sessions').doc(id))
    const eventRefs = candidates.map(c => db.collection('events').doc(c.id))
    const markerRefs = candidates.map(c => db.collection('eventIds').doc(c.event.event_id))
    // Firestore requires all transaction reads before its first write.
    const snapshots = await tx.getAll(...playerRefs, ...sessionRefs, ...eventRefs, ...markerRefs)
    const byPath = new Map(snapshots.map(snapshot => [snapshot.ref.path, snapshot]))
    const createdPlayers = new Set<string>()
    const createdSessions = new Set<string>()
    for (let i = 0; i < candidates.length; i++) {
      const { event, hash, id } = candidates[i]
      const player = byPath.get(`players/${event.player_id}`)!
      const session = byPath.get(`sessions/${event.session_id}`)!
      const existing = byPath.get(eventRefs[i].path)!
      const marker = byPath.get(markerRefs[i].path)!
      let code = ''
      if ((player.exists && player.get('owner_uid') !== uid) ||
        (session.exists && (session.get('owner_uid') !== uid || session.get('player_id') !== event.player_id)) ||
        sessionPlayers.get(event.session_id)!.size !== 1) code = 'owner-mismatch'
      else if (existing.exists && (existing.get('owner_uid') !== uid || existing.get('payload_hash') !== hash)) code = 'event-conflict'
      else if (marker.exists && (marker.get('owner_uid') !== uid || marker.get('document_id') !== id)) code = 'event-id-conflict'
      if (code) { output.rejected.push({ eventId: event.event_id, retryable: false, code }); continue }
      if (!player.exists && !createdPlayers.has(event.player_id)) {
        tx.create(player.ref, { owner_uid: uid, created_at: FieldValue.serverTimestamp() })
        createdPlayers.add(event.player_id)
      }
      if (!session.exists && !createdSessions.has(event.session_id)) {
        tx.create(session.ref, { owner_uid: uid, player_id: event.player_id, created_at: FieldValue.serverTimestamp() })
        createdSessions.add(event.session_id)
      }
      if (!existing.exists) tx.create(eventRefs[i], { event, owner_uid: uid, payload_hash: hash, received_at: FieldValue.serverTimestamp() })
      if (!marker.exists) tx.create(markerRefs[i], { owner_uid: uid, document_id: id })
      output.acceptedEventIds.push(event.event_id)
    }
    return output
  })
}
