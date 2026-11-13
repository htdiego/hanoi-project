
import { z } from 'zod'

const uuid = z.uuid()
const ms = z.number().finite().nonnegative()
const count = z.int().nonnegative().max(1_000_000)
const peg = z.int().min(0).max(2)
const state = z.string().regex(/^[012](,[012]){2,4}$/)
const dist = z.int().min(0).max(31)
const probs = z.object({ none: z.number(), review: z.number(), subgoal: z.number(), planning: z.number() }).strict()
const moveParams = z.union([z.object({ disk: z.int().min(1).max(5), from: peg, to: peg }).strict(), z.object({ k: z.int().min(1).max(4), peg }).strict()]).nullable()
const base = z.object({
  event_id: uuid, player_id: uuid, session_id: uuid, game_id: uuid.nullable(),
  seq: z.int().positive().max(1_000_000),
  t_client: z.iso.datetime(), t_mono_ms: ms,
  app_version: z.string().min(1).max(64), config_hash: z.string().min(1).max(128),
  // This release accepts pilot/practice data only. Formal collection needs its own reviewed schema.
  is_pilot: z.literal(true), is_practice: z.boolean(),
})
const legacyConfigSnapshot = z.object({
  mode: z.literal('prototype'), game_time_limit_s: count, min_moves_before_first: count,
  cooldown_moves: count, cooldown_seconds: count, max_requests_per_game: count,
  hint_display_s: count, outcome_window_moves: count, pause_threshold_s: count,
  no_progress_k: count, periodic_every: count, max_dp_per_game: count,
  arm_probs: probs, hint_policy: z.string().max(128), requested_arm_probs: probs,
}).strict()
const configSnapshot = z.union([legacyConfigSnapshot, legacyConfigSnapshot.extend({
  mode: z.literal('collect'), n_disks_per_game: z.array(z.int().min(3).max(5)).min(2).max(3),
  order_mode: z.literal('fixed'), label_penalty_a: z.number().nonnegative(), label_penalty_b: z.number().nonnegative(),
}).strict()])

export const eventSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('session_start'), game_id: z.null(), mode: z.enum(['prototype', 'collect']),
    config: configSnapshot, identity_source: z.literal('local_anonymous'), identity_persistent: z.boolean(),
    consent: z.boolean().optional(), consent_version: z.string().min(1).max(128).optional(), device_type: z.enum(['phone', 'tablet', 'desktop']).optional(),
    input_type: z.enum(['touch', 'mouse']).optional(),
  }).strict(),
  base.extend({ type: z.literal('game_start'), game_id: uuid, n_disks: z.int().min(3).max(5),
    attempt_no: z.int().positive(), game_order_index: z.int().positive().optional(),
    start_state: state, mode: z.enum(['prototype', 'collect']), optimal_total: dist,
  }).strict(),
  base.extend({ type: z.literal('move'), game_id: uuid, disk: z.int().min(1).max(5), from_peg: peg, to_peg: peg,
    is_legal: z.boolean(), move_idx: z.int().positive().nullable(), state_before: state, state_after: state,
    dist_before: dist, dist_after: dist, is_optimal: z.boolean(), is_reverse: z.boolean(),
    visit_count_after: count, hint_visible: z.boolean(), t_pick_ms: ms, t_drop_ms: ms,
    pause_before_ms: ms, hidden_ms_in_pause: ms, operation_duration_ms: ms,
    active_operation_ms: ms, hidden_ms_in_operation: ms,
  }).strict(),
  base.extend({ type: z.literal('decision_point'), game_id: uuid, dp_id: uuid, move_idx: count,
    trigger_reasons: z.array(z.enum(['long_pause', 'no_progress', 'periodic', 'requested'])).min(1).max(3),
    state, dist, pause_ms: ms, moves_since_progress: count, probs,
    arm: z.enum(['none', 'review', 'subgoal', 'planning']), rng_draw: z.number().min(0).lt(1), is_demo: z.literal(true).optional(),
  }).strict(),
  base.extend({ type: z.literal('hint_requested'), game_id: uuid, dp_id: uuid, is_demo: z.literal(true).optional() }).strict(),
  base.extend({ type: z.literal('hint_shown'), game_id: uuid, dp_id: uuid,
    arm: z.enum(['review', 'subgoal', 'planning']), text_id: z.string().min(1).max(128),
    text_rendered: z.string().min(1).max(2000), params: moveParams, is_demo: z.literal(true).optional(),
  }).strict(),
  base.extend({ type: z.literal('hint_dismissed'), game_id: uuid, dp_id: uuid,
    by: z.enum(['timeout', 'move', 'restart', 'game_end']), is_demo: z.literal(true).optional(),
  }).strict(),
  base.extend({ type: z.literal('visibility'), game_id: uuid, state: z.enum(['hidden', 'visible']) }).strict(),
  base.extend({ type: z.literal('game_end'), game_id: uuid, outcome: z.enum(['solved', 'abandoned', 'timeout']),
    n_legal_moves: count, n_illegal_attempts: count, n_requests: count, active_duration_ms: ms,
    reason: z.enum(['restart', 'player_requested', 'page_interrupted']).optional(), duration_is_estimated: z.literal(true).optional(),
  }).strict(),
  base.extend({ type: z.literal('session_end'), game_id: z.null(), reason: z.enum(['player_changed', 'completed', 'page_interrupted']) }).strict(),
]).superRefine((event, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message })
  if (event.type === 'session_start' && event.mode === 'collect' &&
    (event.consent !== true || !event.consent_version || !event.device_type || !event.input_type || event.is_practice || event.config.mode !== 'collect')) invalid('Collect session requires consent and metadata')
  if (event.type === 'game_start' && event.mode === 'collect' && (!event.game_order_index || event.is_practice)) invalid('Collect game requires order')
  if (event.type === 'game_start' && (event.start_state !== Array(event.n_disks).fill(0).join(',') || event.optimal_total !== 2 ** event.n_disks - 1)) invalid('Invalid initial board')
  if (event.type === 'move') {
    const before = event.state_before.split(',').map(Number)
    const after = event.state_after.split(',').map(Number)
    const diskIndex = event.disk - 1
    const movable = diskIndex < before.length && before[diskIndex] === event.from_peg &&
      event.from_peg !== event.to_peg && !before.slice(0, diskIndex).some(p => p === event.from_peg || p === event.to_peg)
    const expected = [...before]
    if (movable) expected[diskIndex] = event.to_peg
    if (event.is_legal !== movable || after.join(',') !== expected.join(',')) invalid('Inconsistent move')
    if (event.is_legal !== (event.move_idx !== null)) invalid('Invalid move index')
    if (event.is_optimal !== (event.is_legal && event.dist_after === event.dist_before - 1)) invalid('Invalid optimal flag')
    if (!event.is_legal && event.dist_before !== event.dist_after) invalid('Illegal move changes distance')
    if (event.t_drop_ms < event.t_pick_ms || event.t_mono_ms < event.t_drop_ms ||
      Math.abs(event.operation_duration_ms - (event.t_drop_ms - event.t_pick_ms)) > 1 ||
      Math.abs(event.active_operation_ms + event.hidden_ms_in_operation - event.operation_duration_ms) > 1) invalid('Inconsistent operation time')
  }
  if (event.type === 'decision_point') {
    const requested = event.trigger_reasons.includes('requested')
    if (new Set(event.trigger_reasons).size !== event.trigger_reasons.length || (requested && event.trigger_reasons.length !== 1)) invalid('Invalid trigger reasons')
    for (const arm of ['none', 'review', 'subgoal', 'planning'] as const) {
      const expected = requested ? (arm === 'none' ? 0 : 1 / 3) : 0.25
      if (Math.abs(event.probs[arm] - expected) > 1e-10) invalid('Invalid allocation probability')
    }
    const arms = requested ? ['review', 'subgoal', 'planning'] : ['none', 'review', 'subgoal', 'planning']
    if (event.arm !== arms[Math.floor(event.rng_draw * arms.length)]) invalid('Arm does not match random draw')
  }
})

export type EventRecord = z.infer<typeof eventSchema>
export type UploadResult = {
  acceptedEventIds: string[]
  rejected: { eventId: string; retryable: boolean; code: string }[]
}

export function documentId(event: { session_id: string; seq: number }) {
  return event.session_id + '_' + event.seq
}
