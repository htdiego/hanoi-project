export const APP_VERSION = '1.7.0-collect'
export const config = Object.freeze({
  mode: 'collect',
  n_disks_per_game: Object.freeze([5, 6, 7]),
  order_mode: 'fixed',
  label_penalty_a: 0.5,
  label_penalty_b: 0.5,
  game_time_limit_s: 600,
  min_moves_before_first: 0,
  cooldown_moves: 0,
  cooldown_seconds: 0,
  max_requests_per_game: 99,
  hint_display_s: 6, // no longer used: hints stay until the player's next legal move (kept for Rules snapshot compatibility)
  outcome_window_moves: 5,
  pause_threshold_s: 3,
  no_progress_k: 0, // 0 = disabled: only long_pause (and the request button) trigger hints
  periodic_every: 0, // 0 = disabled
  max_dp_per_game: 20,
  arm_probs: Object.freeze({ none: 0.25, review: 0.25, subgoal: 0.25, planning: 0.25 }),
  hint_policy: 'random-auto-and-request-collect-v1',
  requested_arm_probs: Object.freeze({ none: 0, review: 1 / 3, subgoal: 1 / 3, planning: 1 / 3 }),
})

// Stable fingerprint for comparing configurations; not a security checksum.
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value)
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return `fnv1a32-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
export const CONFIG_HASH = fingerprint(config)
// v1.3.0: hints may appear at any time (including before the first move) once cooldown_seconds has passed.
// Outcome windows of nearby decision points can therefore overlap; handle that in offline analysis.
