import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventQueue, type ClientEvent } from '../src/eventQueue.ts'

const event = (playerId = crypto.randomUUID()): ClientEvent => ({
  event_id: crypto.randomUUID(), session_id: crypto.randomUUID(), player_id: playerId, seq: 1,
})
test('queue survives reopen, preserves original IDs, and only confirms explicitly accepted records', async () => {
  const name = crypto.randomUUID()
  let queue = await EventQueue.open(name)
  const records = [event(), event(), event(), event()]
  for (const record of records) await queue.append(record)
  queue.close()
  queue = await EventQueue.open(name)
  await queue.bindOwner('device-a')
  const submitted = await queue.pending()
  assert.equal(submitted.length, 4)
  assert.ok(submitted.every(item => item.ownerUid === 'device-a'))
  await queue.acknowledge(submitted, {
    acceptedEventIds: [records[0].event_id],
    rejected: [
      { eventId: records[1].event_id, retryable: false, code: 'event-conflict' },
      { eventId: records[2].event_id, retryable: true, code: 'temporary' },
    ],
  })
  assert.deepEqual(await queue.counts(), { sent: 1, rejected: 1, pending: 2 })
  assert.deepEqual(new Set((await queue.pending()).map(item => item.eventId)), new Set([records[2].event_id, records[3].event_id]))
  assert.equal((await queue.all()).length, 4) // Confirmation never deletes the original archive.
  await assert.rejects(queue.bindOwner('different-device'), /owner-changed/)
  assert.ok((await queue.all()).every(item => item.ownerUid === 'device-a'))
  await queue.retryRejected()
  assert.deepEqual(await queue.counts(), { sent: 1, rejected: 0, pending: 3 })
  assert.ok((await queue.pending()).every(item => item.ownerUid === 'device-a'))
  queue.close()
})
test('switching participants offline keeps both players and assigns the same uploader UID', async () => {
  const queue = await EventQueue.open(crypto.randomUUID())
  const first = event(), next = event()
  await queue.append(first)
  await queue.append(next)
  await queue.bindOwner('same-browser')
  const records = await queue.pending()
  assert.deepEqual(new Set(records.map(record => record.event.player_id)), new Set([first.player_id, next.player_id]))
  const later = event()
  await queue.append(later)
  assert.ok((await queue.pending()).every(record => record.ownerUid === 'same-browser'))
  queue.close()
})
test('malformed, contradictory, and unrelated acknowledgments cannot mark events delivered', async () => {
  const queue = await EventQueue.open(crypto.randomUUID())
  const record = event()
  await queue.append(record)
  const submitted = await queue.pending()
  for (const response of [null, {}, { acceptedEventIds: [crypto.randomUUID()], rejected: [] },
    { acceptedEventIds: [record.event_id], rejected: [{ eventId: record.event_id, retryable: false, code: 'conflict' }] }]) {
    await assert.rejects(queue.acknowledge(submitted, response), /invalid-response/)
    assert.deepEqual(await queue.counts(), { sent: 0, pending: 1, rejected: 0 })
  }
  queue.close()
})
