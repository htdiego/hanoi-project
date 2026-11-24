import hintTexts from './hints.json' with { type: 'json' }
export const APP_VERSION = '0.12.0-pilot'
export const config = Object.freeze({
  mode: 'prototype',
  game_time_limit_s: 600,
  min_moves_before_first: 2,
  cooldown_moves: 5,
  cooldown_seconds: 15,
  max_requests_per_game: 3,
  hint_display_s: 6,
  outcome_window_moves: 5,
  pause_threshold_s: 10,
  no_progress_k: 4,
  periodic_every: 8,
  max_dp_per_game: 8,
  arm_probs: Object.freeze({ none: 0.25, review: 0.25, subgoal: 0.25, planning: 0.25 }),
  hint_policy: 'random-auto-and-request-subgoal-v2',
  requested_arm_probs: Object.freeze({ none: 0, review: 1 / 3, subgoal: 1 / 3, planning: 1 / 3 }),
})

// Stable fingerprint for comparing configurations; not a security checksum.
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value)
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return `fnv1a32-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
// Hint wording changes the meaning of the data, so the texts are part of the config fingerprint.
export const CONFIG_HASH = fingerprint({ config, hint_texts: hintTexts })
if (config.cooldown_moves < config.outcome_window_moves) throw new Error('提示冷卻步數不可小於觀察窗口')
