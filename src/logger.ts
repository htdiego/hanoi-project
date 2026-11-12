import { browserIdentity, newBrowserIdentity } from './identity'
import { APP_VERSION, config, CONFIG_HASH } from './config'

const KEY = 'hanoi-pilot-events-v1'
type EventRecord = Record<string, unknown>
let events: EventRecord[] = []
let storageError = ''
try {
  const saved: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
  if (!Array.isArray(saved)) throw new Error('invalid log')
  events = saved
} catch { storageError = '無法讀取本機紀錄；新紀錄仍可匯出。' }
let sessionId = crypto.randomUUID()
let identity = browserIdentity()
let playerId = identity.id
let seq = 0
let gameId: string | null = null
let attempt = 0

export function logEvent(type: string, data: EventRecord = {}) {
  events.push({ ...data, event_id: crypto.randomUUID(), type, player_id: playerId,
    session_id: sessionId, game_id: gameId, seq: ++seq,
    t_client: new Date().toISOString(), t_mono_ms: performance.now(),
    app_version: APP_VERSION, config_hash: CONFIG_HASH, is_pilot: true, is_practice: true })
  try { localStorage.setItem(KEY, JSON.stringify(events)); storageError = '' }
  catch { storageError = '本機儲存失敗，請在關閉頁面前匯出紀錄。' }
}
export function startGame(n: number, state: string) {
  if (!attempt) logEvent('session_start', { mode: config.mode, config, identity_source: 'local_anonymous', identity_persistent: identity.persistent })
  gameId = crypto.randomUUID()
  logEvent('game_start', { n_disks: n, attempt_no: ++attempt, start_state: state, mode: config.mode, optimal_total: 2 ** n - 1 })
}
export function exportEvents() {
  const url = URL.createObjectURL(new Blob([events.map(e => JSON.stringify(e)).join('\n') + '\n'], { type: 'application/x-ndjson' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `hanoi-pilot-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function logStatus() { return { count: events.length, error: [storageError, identity.persistent ? '' : '匿名代碼無法保存，重新整理後可能更換。'].filter(Boolean).join(' '), playerId } }

export function switchPlayer() {
  if (attempt > 0) {
    gameId = null
    logEvent('session_end', { reason: 'player_changed' })
  }
  identity = newBrowserIdentity()
  playerId = identity.id
  sessionId = crypto.randomUUID()
  seq = 0
  gameId = null
  attempt = 0
}
