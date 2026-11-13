import type { ClientEvent } from './eventQueue.ts'

// A browser may be killed without delivering pagehide. Close surviving sessions
// on the next visit, explicitly marking durations as estimates rather than
// inventing the time at which the tab actually closed.
export function interruptedSessionEvents(events: ClientEvent[], playerId: string): ClientEvent[] {
  const sessions = new Map<string, ClientEvent[]>()
  for (const event of events) {
    if (event.player_id !== playerId) continue
    const group = sessions.get(event.session_id) ?? []
    group.push(event)
    sessions.set(event.session_id, group)
  }
  const recovered: ClientEvent[] = []
  for (const group of sessions.values()) {
    group.sort((a, b) => a.seq - b.seq)
    const start = group.find(event => event.type === 'session_start')
    if (!start || start.mode !== 'collect' || group.some(event => event.type === 'session_end')) continue
    const last = group.at(-1)!
    let seq = last.seq
    const append = (type: string, gameId: string | null, fields: Record<string, unknown>) => {
      recovered.push({ event_id: crypto.randomUUID(), type, player_id: playerId, session_id: start.session_id,
        game_id: gameId, seq: ++seq, t_client: new Date().toISOString(), t_mono_ms: last.t_mono_ms,
        app_version: start.app_version, config_hash: start.config_hash, is_pilot: start.is_pilot,
        is_practice: start.is_practice, ...fields })
    }
    const game = group.filter(event => event.type === 'game_start').at(-1)
    if (game && !group.some(event => event.type === 'game_end' && event.game_id === game.game_id)) {
      const records = group.filter(event => event.game_id === game.game_id)
      const shown = records.filter(event => event.type === 'hint_shown').at(-1)
      if (shown && !records.some(event => event.type === 'hint_dismissed' && event.dp_id === shown.dp_id)) {
        append('hint_dismissed', String(game.game_id), { dp_id: shown.dp_id, by: 'game_end' })
      }
      let active = 0, previous = Number(game.t_mono_ms), hidden = false
      for (const event of records) {
        if (!hidden) active += Math.max(0, Number(event.t_mono_ms) - previous)
        previous = Number(event.t_mono_ms)
        if (event.type === 'visibility') hidden = event.state === 'hidden'
      }
      append('game_end', String(game.game_id), { outcome: 'abandoned', reason: 'page_interrupted', duration_is_estimated: true,
        n_legal_moves: records.filter(event => event.type === 'move' && event.is_legal).length,
        n_illegal_attempts: records.filter(event => event.type === 'move' && !event.is_legal).length,
        n_requests: records.filter(event => event.type === 'hint_requested').length, active_duration_ms: active })
    }
    append('session_end', null, { reason: 'page_interrupted' })
  }
  return recovered
}
