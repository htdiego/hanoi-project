import { config, APP_VERSION, CONFIG_HASH } from '../src/config.ts'
export function game(overrides: Record<string, unknown> = {}) {
  return {
    event_id: crypto.randomUUID(), player_id: crypto.randomUUID(), session_id: crypto.randomUUID(), game_id: crypto.randomUUID(), seq: 1,
    t_client: new Date().toISOString(), t_mono_ms: 100, app_version: APP_VERSION, config_hash: CONFIG_HASH,
    is_pilot: true, is_practice: false, type: 'game_start', n_disks: 3, attempt_no: 1, game_order_index: 1,
    start_state: '0,0,0', mode: 'collect', optimal_total: 7, ...overrides,
  }
}
export function allTypes() {
  const common = game()
  const { n_disks: _n, attempt_no: _a, start_state: _s, mode: _m, optimal_total: _o, game_order_index: _g, ...base } = common
  void [_n, _a, _s, _m, _o, _g]
  const dp = crypto.randomUUID()
  const create = (type: string, extra: Record<string, unknown>) => ({ ...base, event_id: crypto.randomUUID(), type, ...extra })
  return [
    create('session_start', { game_id: null, mode: 'collect', config, consent: true, consent_version: 'pilot-consent-v1', identity_source: 'local_anonymous', identity_persistent: true, device_type: 'desktop', input_type: 'mouse' }),
    common,
    create('move', { disk: 1, from_peg: 0, to_peg: 2, is_legal: true, move_idx: 1, state_before: '0,0,0', state_after: '2,0,0',
      dist_before: 7, dist_after: 6, is_optimal: true, is_reverse: false, visit_count_after: 1, hint_visible: false,
      t_pick_ms: 10, t_drop_ms: 40, pause_before_ms: 10, hidden_ms_in_pause: 0, operation_duration_ms: 30, active_operation_ms: 30, hidden_ms_in_operation: 0 }),
    create('decision_point', { dp_id: dp, move_idx: 2, trigger_reasons: ['requested'], state: '2,0,0', dist: 6, pause_ms: 10000,
      moves_since_progress: 0, probs: { none: 0, review: 1/3, subgoal: 1/3, planning: 1/3 }, arm: 'planning', rng_draw: .9 }),
    create('hint_requested', { dp_id: dp }),
    create('hint_shown', { dp_id: dp, arm: 'planning', text_id: 'demo-planning-v1', text_rendered: '先想想接下來要走幾步，再動手。', params: null }),
    create('hint_dismissed', { dp_id: dp, by: 'timeout' }),
    create('visibility', { state: 'hidden' }),
    create('game_end', { outcome: 'abandoned', n_legal_moves: 1, n_illegal_attempts: 0, n_requests: 1, active_duration_ms: 10000 }),
    create('session_end', { game_id: null, reason: 'player_changed' }),
  ].map((event, index) => ({ ...event, seq: index+1 }))
}
