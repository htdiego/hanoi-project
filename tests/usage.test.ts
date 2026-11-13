import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildUsageReport, createUsageRecorder, estimatedDocumentBytes } from '../src/usage.ts'
import type { QueuedEvent } from '../src/eventQueue.ts'

test('document sizing matches the official 147-byte example and accounts for UTF-8 and nested maps', () => {
  assert.equal(estimatedDocumentBytes('users/jeff/tasks/my_task_id', {
    type: 'Personal', done: false, priority: 1, description: 'Learn Cloud Firestore',
  }), 147)
  assert.equal(estimatedDocumentBytes('a/b', { label: '盤' }) - estimatedDocumentBytes('a/b', { label: 'A' }), 2)
  assert.equal(estimatedDocumentBytes('a/b', { nested: { ok: true } }), 95)
})
test('write ledger survives reload and distinguishes attempts, confirmations and failures', () => {
  let saved: string | null = null
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value } }
  let recorder = createUsageRecorder('test', storage)
  recorder.observe({ playerId: 'p', phase: 'registration', outcome: 'attempted', documentWrites: 2 })
  recorder.observe({ playerId: 'p', phase: 'registration', outcome: 'confirmed', documentWrites: 2 })
  recorder.observe({ playerId: 'p', phase: 'event', outcome: 'attempted', documentWrites: 2 })
  recorder.observe({ playerId: 'p', phase: 'event', outcome: 'failed', documentWrites: 2 })
  recorder = createUsageRecorder('test', storage)
  assert.deepEqual(recorder.snapshot().players.p, { attemptedDocumentWrites: 4, confirmedDocumentWrites: 2,
    failedDocumentWrites: 2, confirmedRegistrationWrites: 2, confirmedEventAndMarkerWrites: 0 })
})
test('report separates sent storage, unsent data and same-content resends', () => {
  const event = { event_id: 'event-1', player_id: 'player-1', session_id: 'session-1', game_id: 'game-1', seq: 1, type: 'move' }
  const records: QueuedEvent[] = [
    { eventId: 'event-1', event, ownerUid: 'uid', state: 'sent' },
    { eventId: 'event-2', event: { ...event, event_id: 'event-2', seq: 2 }, ownerUid: 'uid', state: 'pending' },
  ]
  const recorder = createUsageRecorder('test', { getItem: () => null, setItem: () => {} })
  recorder.observe({ playerId: 'player-1', phase: 'registration', outcome: 'confirmed', documentWrites: 2 })
  recorder.observe({ playerId: 'player-1', phase: 'event', outcome: 'confirmed', documentWrites: 4 })
  const [row] = buildUsageReport(records, recorder.snapshot()).players
  assert.equal(row.minimumWritesRepresentedBySentData, 4)
  assert.equal(row.observedWrites?.confirmedDocumentWrites, 6)
  assert.equal(row.sentEvents, 1)
  assert.equal(row.pendingEvents, 1)
  const expected = estimatedDocumentBytes('events/session-1_1', { event, owner_uid: 'uid' }) +
    estimatedDocumentBytes('eventIds/event-1', { owner_uid: 'uid', document_id: 'session-1_1' }) +
    estimatedDocumentBytes('players/player-1', { owner_uid: 'uid' }) +
    estimatedDocumentBytes('sessions/session-1', { owner_uid: 'uid', player_id: 'player-1' })
  assert.equal(row.estimatedStoredDocumentBytesExcludingIndexes, expected)
  assert.equal(buildUsageReport(records, { schema: 1, startedAt: 'test', players: {} }).players[0].observedWrites, null)
})
test('blocked or corrupt local storage does not prevent collecting the current measurement', () => {
  const recorder = createUsageRecorder('test', { getItem: () => '{bad', setItem: () => { throw new Error('quota') } })
  recorder.observe({ playerId: 'p', phase: 'event', outcome: 'confirmed', documentWrites: 2 })
  assert.equal(recorder.snapshot().players.p.confirmedDocumentWrites, 2)
  assert.ok(recorder.snapshot().warning)
})
