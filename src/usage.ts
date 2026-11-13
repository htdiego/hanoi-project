import type { QueuedEvent } from './eventQueue.ts'

export type WriteObservation = {
  playerId: string
  phase: 'registration' | 'event'
  outcome: 'attempted' | 'confirmed' | 'failed'
  documentWrites: number
}
type PlayerWrites = {
  attemptedDocumentWrites: number
  confirmedDocumentWrites: number
  failedDocumentWrites: number
  confirmedRegistrationWrites: number
  confirmedEventAndMarkerWrites: number
}
type Ledger = { schema: 1; startedAt: string; players: Record<string, PlayerWrites>; warning?: string }
const emptyWrites = (): PlayerWrites => ({ attemptedDocumentWrites: 0, confirmedDocumentWrites: 0, failedDocumentWrites: 0,
  confirmedRegistrationWrites: 0, confirmedEventAndMarkerWrites: 0 })

export function createUsageRecorder(key: string, storage: Pick<Storage, 'getItem' | 'setItem'>) {
  let ledger: Ledger = { schema: 1, startedAt: new Date().toISOString(), players: {} }
  try {
    const saved = storage.getItem(key)
    if (saved) {
      const parsed = JSON.parse(saved) as Ledger
      if (parsed.schema !== 1 || typeof parsed.startedAt !== 'string' || !parsed.players || typeof parsed.players !== 'object' || Array.isArray(parsed.players) ||
        Object.values(parsed.players).some(row => !row || Object.keys(emptyWrites()).some(k =>
          !Number.isSafeInteger(row[k as keyof PlayerWrites]) || row[k as keyof PlayerWrites] < 0))) throw new Error('invalid-ledger')
      ledger = parsed
    }
  } catch { ledger.warning = '舊用量紀錄無法讀取；本次量測重新開始。' }
  return {
    observe(observation: WriteObservation) {
      const row = ledger.players[observation.playerId] ??= emptyWrites()
      if (observation.outcome === 'attempted') row.attemptedDocumentWrites += observation.documentWrites
      if (observation.outcome === 'failed') row.failedDocumentWrites += observation.documentWrites
      if (observation.outcome === 'confirmed') {
        row.confirmedDocumentWrites += observation.documentWrites
        if (observation.phase === 'registration') row.confirmedRegistrationWrites += observation.documentWrites
        else row.confirmedEventAndMarkerWrites += observation.documentWrites
      }
      try { storage.setItem(key, JSON.stringify(ledger)) }
      catch { ledger.warning = '用量統計只暫存在記憶體，請在關閉前匯出。' }
    },
    snapshot(): Ledger { return structuredClone(ledger) },
  }
}

const utf8 = new TextEncoder()
function stringBytes(value: string) { return utf8.encode(value).length + 1 }
function mapBytes(value: Record<string, unknown>): number {
  return 32 + Object.entries(value).reduce((sum, [key, item]) => sum + stringBytes(key) + valueBytes(item), 0)
}
function valueBytes(value: unknown): number {
  if (value === null || typeof value === 'boolean') return 1
  if (typeof value === 'number') return 8
  if (typeof value === 'string') return stringBytes(value)
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + valueBytes(item), 0)
  if (value && typeof value === 'object') return mapBytes(value as Record<string, unknown>)
  throw new Error('unsupported-firestore-value')
}
// Firestore's published document sizing model; Spark records contain only these
// JSON value types. Indexes, wire bytes, browser storage and legacy metadata are excluded.
export function estimatedDocumentBytes(path: string, fields: Record<string, unknown>) {
  return path.split('/').reduce((sum, part) => sum + stringBytes(part), 16) + mapBytes(fields)
}

export function buildUsageReport(records: QueuedEvent[], ledger: Ledger) {
  const groups = new Map<string, QueuedEvent[]>()
  for (const row of records) {
    const group = groups.get(row.event.player_id) ?? []
    group.push(row)
    groups.set(row.event.player_id, group)
  }
  return {
    generatedAt: new Date().toISOString(),
    measurementStartedAt: ledger.startedAt,
    warning: ledger.warning ?? null,
    limits: [
      'confirmedDocumentWrites counts SDK commits observed by this browser, including same-content resends; it is not a Cloud Billing meter.',
      'Storage estimates assume new Spark documents from locally confirmed records; indexes, legacy server metadata and documents no longer on the server are not measured.',
      'Security Rules reads, Hosting bandwidth, Auth quotas and SDK-internal retries are not measured. Use Cloud Usage for authoritative cloud usage.',
      'For complete measurements, use a new player ID after installing this version, finish the scenario and wait for pending=0 before exporting.',
      'Use one game tab during measurement; concurrent tabs can overwrite the local measurement ledger.',
    ],
    players: [...groups].map(([playerId, rows]) => {
      const sent = rows.filter(row => row.state === 'sent')
      const sessions = new Map(sent.map(row => [row.event.session_id, row.ownerUid]))
      const types: Record<string, number> = {}
      for (const row of rows) types[String(row.event.type)] = (types[String(row.event.type)] ?? 0) + 1
      let bytes = 0
      for (const row of sent) {
        const id = `${row.event.session_id}_${row.event.seq}`
        bytes += estimatedDocumentBytes(`events/${id}`, { event: row.event, owner_uid: row.ownerUid })
        bytes += estimatedDocumentBytes(`eventIds/${row.eventId}`, { owner_uid: row.ownerUid, document_id: id })
      }
      if (sent.length) bytes += estimatedDocumentBytes(`players/${playerId}`, { owner_uid: sent[0].ownerUid })
      for (const [id, uid] of sessions) bytes += estimatedDocumentBytes(`sessions/${id}`, { owner_uid: uid, player_id: playerId })
      return {
        playerId,
        localEvents: rows.length,
        sentEvents: sent.length,
        pendingEvents: rows.filter(row => row.state === 'pending').length,
        rejectedEvents: rows.filter(row => row.state === 'rejected').length,
        eventTypes: types,
        games: new Set(rows.map(row => row.event.game_id).filter(Boolean)).size,
        sessions: new Set(rows.map(row => row.event.session_id)).size,
        minimumWritesRepresentedBySentData: sent.length * 2 + sessions.size + (sent.length ? 1 : 0),
        observedWrites: ledger.players[playerId] ?? null,
        rawEventJsonBytes: rows.reduce((sum, row) => sum + utf8.encode(JSON.stringify(row.event) + '\n').length, 0),
        estimatedStoredDocumentBytesExcludingIndexes: bytes,
        estimatedStoredDocumentKiBExcludingIndexes: Math.round(bytes / 1024 * 100) / 100,
      }
    }),
  }
}
