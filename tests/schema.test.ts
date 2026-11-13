import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentId, eventSchema } from '../src/eventSchema.ts'
import { allTypes } from './fixtures.ts'

const base = () => ({
  event_id: crypto.randomUUID(), player_id: crypto.randomUUID(), session_id: crypto.randomUUID(), game_id: crypto.randomUUID(),
  seq: 1, t_client: new Date().toISOString(), t_mono_ms: 100,
  app_version: '0.12.0-pilot', config_hash: 'test', is_pilot: true as const, is_practice: true as const,
})
test('only supported pilot events and whitelisted fields are accepted', () => {
  const event = { ...base(), type: 'game_start', n_disks: 3, attempt_no: 1, start_state: '0,0,0', mode: 'prototype', optimal_total: 7 }
  const parsed = eventSchema.parse(event)
  assert.equal(documentId(parsed), `${event.session_id}_1`)
  for (const bad of [{ ...event, email: 'test@example.com' }, { ...event, is_pilot: false }, { ...event, seq: 0 },
    { ...event, player_id: '../other' }, { ...event, start_state: '2,2,2' }, { ...event, optimal_total: 8 }]) {
    assert.equal(eventSchema.safeParse(bad).success, false)
  }
})
test('decision probabilities, requested exceptions, and random draw must agree', () => {
  const event = { ...base(), type: 'decision_point', dp_id: crypto.randomUUID(), move_idx: 2, trigger_reasons: ['long_pause'],
    state: '1,2,0', dist: 5, pause_ms: 10000, moves_since_progress: 0,
    probs: { none: .25, review: .25, subgoal: .25, planning: .25 }, arm: 'none', rng_draw: 0, is_demo: true }
  assert.equal(eventSchema.safeParse(event).success, true)
  assert.equal(eventSchema.safeParse({ ...event, arm: 'review' }).success, false)
  const requested = { ...event, trigger_reasons: ['requested'], arm: 'review', probs: { none: 0, review: 1 / 3, subgoal: 1 / 3, planning: 1 / 3 } }
  assert.equal(eventSchema.safeParse(requested).success, true)
  assert.equal(eventSchema.safeParse({ ...requested, trigger_reasons: ['requested', 'periodic'] }).success, false)
})
test('move validation detects impossible moves and inconsistent time fields', () => {
  const event = { ...base(), type: 'move', disk: 1, from_peg: 0, to_peg: 2, is_legal: true, move_idx: 1,
    state_before: '0,0,0', state_after: '2,0,0', dist_before: 7, dist_after: 6, is_optimal: true, is_reverse: false,
    visit_count_after: 1, hint_visible: false, t_pick_ms: 10, t_drop_ms: 40, pause_before_ms: 10, hidden_ms_in_pause: 0,
    operation_duration_ms: 30, active_operation_ms: 25, hidden_ms_in_operation: 5 }
  assert.equal(eventSchema.safeParse(event).success, true)
  for (const bad of [{ ...event, disk: 3 }, { ...event, state_after: '2,2,2' }, { ...event, move_idx: null },
    { ...event, operation_duration_ms: 100 }, { ...event, active_operation_ms: 100 }]) assert.equal(eventSchema.safeParse(bad).success, false)
})

test('collect requires consent and game order; subgoal stack params are supported', () => {
  const events = allTypes()
  events.forEach(event => eventSchema.parse(event))
  for (const event of [{ ...events[0], consent: false }, { ...events[0], consent_version: undefined },
    { ...events[0], is_practice: true }, { ...events[1], game_order_index: undefined }]) {
    assert.equal(eventSchema.safeParse(event).success, false)
  }
  eventSchema.parse({ ...events[5], arm: 'subgoal', params: { k: 2, peg: 1 } })
})
