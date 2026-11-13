import { browserIdentity, newBrowserIdentity } from './identity'
import { APP_VERSION, config, CONFIG_HASH } from './config'
import { EventQueue, type ClientEvent } from './eventQueue.ts'
import { ensureAnonymousUser, firebaseTarget, queueName, uploadEvents } from './firebase'
import { MAX_UPLOAD_EVENTS } from './firestoreUpload'
import study from './study.json'
import { interruptedSessionEvents } from './recovery'

const LEGACY_KEY = 'hanoi-pilot-events-v1'
let events: Record<string, unknown>[] = []
let storageError = ''
let uploadError = ''
let legacyCount = 0
try {
  const saved: unknown = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]')
  if (!Array.isArray(saved)) throw new Error('invalid log')
  events = saved
  legacyCount = saved.length
} catch { storageError = '無法讀取舊版紀錄；新紀錄仍可匯出。' }
let sessionId = crypto.randomUUID()
let identity = browserIdentity()
let playerId = identity.id
let seq = 0
let gameId: string | null = null
let attempt = 0
let sessionEnded = false
let queue: EventQueue | null = null
let ready = false
let busy = false
let initialized: Promise<void> | null = null
let writes: Promise<unknown> = Promise.resolve()
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryDelay = 2000
let totals = { pending: 0, sent: 0, rejected: 0 }
const listeners = new Set<() => void>()
function currentStatus() {
  return { count: events.length, playerId, ready, busy, ...totals, legacyCount,
    target: firebaseTarget === 'emulator' ? '本機測試環境' : '雲端試玩環境',
    error: [storageError, uploadError, totals.rejected ? `${totals.rejected} 筆事件遭拒，請匯出紀錄交由管理者檢查。` : '',
      identity.persistent ? '' : '匿名代碼無法保存，重新整理後可能更換。'].filter(Boolean).join(' ') }
}
let status = currentStatus()
function notify() { status = currentStatus(); listeners.forEach(listener => listener()) }
export function logStatus() { return status }
export function subscribeLogStatus(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function initializeLogger() {
  if (!initialized) initialized = (async () => {
    try {
      queue = await EventQueue.open(queueName)
      const saved = await queue.all()
      const known = new Set(events.map(event => event.event_id))
      events.push(...saved.filter(item => !known.has(item.eventId)).map(item => item.event))
      for (const event of interruptedSessionEvents(saved.map(item => item.event), playerId)) {
        await queue.append(event)
        events.push(event)
      }
      totals = await queue.counts()
    } catch { storageError = '無法開啟本機資料庫；本次紀錄只暫存在記憶體，請在關閉前匯出。' }
    ready = true
    notify()
    window.addEventListener('online', retryUpload)
    window.addEventListener('focus', retryUpload)
    void flushEvents()
  })()
  return initialized
}

function scheduleRetry() {
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => { void flushEvents() }, retryDelay)
  retryDelay = Math.min(retryDelay * 2, 60_000)
}
export function retryUpload() {
  clearTimeout(retryTimer)
  retryDelay = 2000
  void flushEvents()
}
export async function flushEvents() {
  if (!queue || busy) return
  const activeQueue = queue
  busy = true
  notify()
  try {
    await writes
    if (!(await activeQueue.pending(1)).length) { uploadError = ''; return }
    if (!navigator.onLine) throw new Error('offline')
    const uid = await ensureAnonymousUser()
    await activeQueue.bindOwner(uid)
    const send = async () => {
      while (true) {
        const pending = await activeQueue.pending(MAX_UPLOAD_EVENTS)
        if (!pending.length) break
        if (pending.some(item => item.ownerUid !== uid)) throw new Error('owner-changed')
        const response = await uploadEvents(pending.map(item => item.event))
        const confirmed = await activeQueue.acknowledge(pending, response)
        const nextTotals = await activeQueue.counts()
        totals = nextTotals
        notify()
        if (!confirmed) throw new Error('incomplete-response')
      }
    }
    // One uploader across tabs; server idempotency also handles browsers without Web Locks.
    if (navigator.locks) await navigator.locks.request(`${queueName}-upload`, send)
    else await send()
    uploadError = ''
    retryDelay = 2000
  } catch (error) {
    uploadError = error instanceof Error && error.message === 'owner-changed'
      ? '登入身分已變更，舊資料保留在本機，請匯出交由管理者處理。'
      : firebaseTarget === 'emulator'
        ? '目前無法完成傳送，紀錄會保留並自動重試。請確認 Auth 與 Firestore 模擬器已啟動。'
        : '目前無法完成傳送，紀錄會保留並自動重試。請檢查網路、Firestore 規則與用量。'
    scheduleRetry()
  } finally {
    totals = await activeQueue.counts()
    busy = false
    notify()
    // A new event may have been saved while the last upload was finishing.
    if (totals.pending && !uploadError) {
      clearTimeout(retryTimer)
      retryTimer = setTimeout(() => { void flushEvents() }, 2000)
    }
  }
}

export async function retryRejectedEvents() {
  if (!queue || busy) return
  await queue.retryRejected()
  totals = await queue.counts()
  notify()
  retryUpload()
}

export function logEvent(type: string, data: Record<string, unknown> = {}) {
  // Drop undefined optional fields exactly as the JSONL logger did.
  const event: ClientEvent = JSON.parse(JSON.stringify({ ...data, event_id: crypto.randomUUID(), type, player_id: playerId,
    session_id: sessionId, game_id: gameId, seq: ++seq,
    t_client: new Date().toISOString(), t_mono_ms: performance.now(),
    app_version: APP_VERSION, config_hash: CONFIG_HASH, is_pilot: study.is_pilot, is_practice: false }))
  events.push(event)
  writes = writes.then(async () => {
    if (!queue) throw new Error('database-unavailable')
    await queue.append(event)
    totals = await queue.counts()
    notify()
    if (!busy) {
      clearTimeout(retryTimer)
      retryTimer = setTimeout(() => { void flushEvents() }, 2000)
    }
  }).catch(() => {
    storageError = '有事件無法保存至本機資料庫，請在關閉頁面前匯出紀錄。'
    notify()
  })
  notify()
}
export function startGame(n: number, state: string, order: number, consent: boolean) {
  if (!consent || sessionEnded) throw new Error('必須先確認同意並建立新的玩家流程。')
  if (!attempt) logEvent('session_start', { mode: config.mode, config, consent: true, consent_version: study.consent_version, identity_source: 'local_anonymous', identity_persistent: identity.persistent,
    device_type: matchMedia('(pointer: coarse)').matches ? (screen.width < 768 ? 'phone' : 'tablet') : 'desktop',
    input_type: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse',
  })
  gameId = crypto.randomUUID()
  logEvent('game_start', { n_disks: n, attempt_no: ++attempt, game_order_index: order, start_state: state, mode: config.mode, optimal_total: 2 ** n - 1 })
}
export function endSession(reason: 'completed' | 'player_changed') {
  if (!attempt || sessionEnded) return
  gameId = null
  logEvent('session_end', { reason })
  sessionEnded = true
}
export async function exportEvents() {
  await writes
  const archive = new Map(events.map((event, index) => [String(event.event_id ?? `legacy-${index}`), event]))
  if (queue) for (const item of await queue.all()) archive.set(item.eventId, item.event)
  const records = [...archive.values()].sort((a, b) => String(a.session_id).localeCompare(String(b.session_id)) || Number(a.seq) - Number(b.seq))
  const url = URL.createObjectURL(new Blob([records.map(event => JSON.stringify(event)).join('\n') + '\n'], { type: 'application/x-ndjson' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `hanoi-pilot-${firebaseTarget}-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function switchPlayer() {
  endSession('player_changed')
  // UID identifies this browser's uploader. Switching participant preserves old queue ownership.
  identity = newBrowserIdentity()
  playerId = identity.id
  sessionId = crypto.randomUUID()
  seq = 0
  gameId = null
  attempt = 0
  sessionEnded = false
  notify()
}
