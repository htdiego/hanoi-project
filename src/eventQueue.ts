import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

export type ClientEvent = Record<string, unknown> & {
  event_id: string; player_id: string; session_id: string; seq: number
}
export type UploadResult = {
  acceptedEventIds: string[]
  rejected: { eventId: string; retryable: boolean; code: string }[]
}
export type QueuedEvent = {
  eventId: string; event: ClientEvent; ownerUid: string | null
  state: 'pending' | 'sent' | 'rejected'; code?: string
}
interface QueueSchema extends DBSchema {
  events: { key: string; value: QueuedEvent; indexes: { state: string } }
  metadata: { key: string; value: string }
}

export class EventQueue {
  private db: IDBPDatabase<QueueSchema>
  private constructor(db: IDBPDatabase<QueueSchema>) { this.db = db }
  static async open(name: string) {
    return new EventQueue(await openDB<QueueSchema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('events', { keyPath: 'eventId' }).createIndex('state', 'state')
        db.createObjectStore('metadata')
      },
    }))
  }
  close() { this.db.close() }
  async append(event: ClientEvent) {
    const tx = this.db.transaction(['events', 'metadata'], 'readwrite')
    const ownerUid = await tx.objectStore('metadata').get('ownerUid') ?? null
    await tx.objectStore('events').add({ eventId: event.event_id, event: structuredClone(event), ownerUid, state: 'pending' })
    await tx.done
  }
  async bindOwner(uid: string) {
    const tx = this.db.transaction(['events', 'metadata'], 'readwrite')
    const saved = await tx.objectStore('metadata').get('ownerUid')
    if (saved && saved !== uid) {
      await tx.done
      throw new Error('owner-changed')
    }
    if (saved === uid) { await tx.done; return }
    await tx.objectStore('metadata').put(uid, 'ownerUid')
    for (const record of await tx.objectStore('events').index('state').getAll('pending')) {
      if (record.ownerUid === null) await tx.objectStore('events').put({ ...record, ownerUid: uid })
    }
    await tx.done
  }
  async all() { return this.db.getAll('events') }
  async retryRejected() {
    const tx = this.db.transaction('events', 'readwrite')
    for (const item of await tx.store.index('state').getAll('rejected')) {
      await tx.store.put({ eventId: item.eventId, event: item.event, ownerUid: item.ownerUid, state: 'pending' })
    }
    await tx.done
  }
  async pending(limit = 100) {
    return this.db.getAllFromIndex('events', 'state', 'pending', limit)
  }
  async counts() {
    const tx = this.db.transaction('events')
    const [pending, sent, rejected] = await Promise.all(
      ['pending', 'sent', 'rejected'].map(state => tx.store.index('state').count(state)),
    )
    return { pending, sent, rejected }
  }
  async acknowledge(submitted: QueuedEvent[], response: unknown) {
    const result = validateUploadResult(submitted, response)
    const accepted = new Set(result.acceptedEventIds)
    const rejected = new Map(result.rejected.map(item => [item.eventId, item]))
    const tx = this.db.transaction('events', 'readwrite')
    for (const item of submitted) {
      const current = await tx.store.get(item.eventId)
      if (!current || current.state !== 'pending') continue
      const rejection = rejected.get(item.eventId)
      if (accepted.has(item.eventId)) await tx.store.put({ ...current, state: 'sent' })
      else if (rejection && !rejection.retryable) await tx.store.put({ ...current, state: 'rejected', code: rejection.code })
    }
    await tx.done
    return result.acceptedEventIds.length + result.rejected.filter(item => !item.retryable).length
  }
}

export function validateUploadResult(submitted: QueuedEvent[], response: unknown): UploadResult {
  if (!response || typeof response !== 'object') throw new Error('invalid-response')
  const result = response as UploadResult
  if (!Array.isArray(result.acceptedEventIds) || !Array.isArray(result.rejected)) throw new Error('invalid-response')
  const allowed = new Set(submitted.map(item => item.eventId))
  const seen = new Set<string>()
  const check = (id: unknown) => {
    if (typeof id !== 'string' || !allowed.has(id) || seen.has(id)) throw new Error('invalid-response')
    seen.add(id)
  }
  result.acceptedEventIds.forEach(check)
  for (const rejection of result.rejected) {
    if (!rejection || typeof rejection.retryable !== 'boolean' || typeof rejection.code !== 'string') throw new Error('invalid-response')
    check(rejection.eventId)
  }
  return result
}
