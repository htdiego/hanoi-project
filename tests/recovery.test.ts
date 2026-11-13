import assert from 'node:assert/strict'
import { test } from 'node:test'
import { interruptedSessionEvents } from '../src/recovery.ts'
import { eventSchema } from '../src/eventSchema.ts'
import { allTypes } from './fixtures.ts'

test('interrupted game closes with consecutive seq, correct ownership, and an estimated active duration', () => {
  const source = allTypes()
  const records = source.slice(0, 6).map((event, i) => ({ ...event, t_mono_ms: i * 1000 }))
  records.push({ ...source[7], seq: 7, t_mono_ms: 6000, state: 'hidden' })
  records.push({ ...source[7], event_id: crypto.randomUUID(), seq: 8, t_mono_ms: 36000, state: 'visible' })
  const player = records[0].player_id
  const recovery = interruptedSessionEvents(records, player)
  assert.deepEqual(recovery.map(event => event.type), ['hint_dismissed', 'game_end', 'session_end'])
  assert.deepEqual(recovery.map(event => event.seq), [9, 10, 11])
  assert.equal(recovery[1].active_duration_ms, 5000)
  assert.equal(recovery[1].duration_is_estimated, true)
  assert.equal(recovery[1].n_legal_moves, 1)
  assert.equal(recovery[1].n_requests, 1)
  for (const event of recovery) {
    assert.equal(event.player_id, player)
    assert.equal(event.session_id, records[0].session_id)
    eventSchema.parse(event)
  }
  assert.deepEqual(interruptedSessionEvents([...records, ...recovery], player), [])
  assert.deepEqual(interruptedSessionEvents(records, crypto.randomUUID()), [])
})

test('completed games are not ended twice; legacy sessions are not rewritten', () => {
  const records = allTypes().slice(0, 9)
  assert.deepEqual(interruptedSessionEvents(records, records[0].player_id).map(event => event.type), ['session_end'])
  records[0] = { ...records[0], mode: 'prototype' }
  assert.deepEqual(interruptedSessionEvents(records, records[0].player_id), [])
})
