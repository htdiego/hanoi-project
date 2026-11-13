import { doc, writeBatch, type Firestore, type WriteBatch } from 'firebase/firestore'
import { documentId, eventSchema } from './eventSchema.ts'
import type { ClientEvent, UploadResult } from './eventQueue.ts'
import type { WriteObservation } from './usage.ts'

export const MAX_UPLOAD_EVENTS = 20
const PERMANENT_ERRORS = new Set(['permission-denied', 'invalid-argument'])

export function createFirestoreUploader(db: Firestore, timeoutMs = 15_000, onWrite?: (event: WriteObservation) => void) {
  const players = new Set<string>()
  const sessions = new Set<string>()
  const inFlight = new Map<string, Promise<void>>()
  async function measuredCommit(batch: WriteBatch, playerId: string, phase: WriteObservation['phase'], documentWrites: number) {
    const observe = (outcome: WriteObservation['outcome']) => {
      try { onWrite?.({ playerId, phase, outcome, documentWrites }) } catch { /* Measurement must never change upload behavior. */ }
    }
    observe('attempted')
    try { await batch.commit(); observe('confirmed') }
    catch (error) { observe('failed'); throw error }
  }

  return async (uid: string, events: ClientEvent[]): Promise<UploadResult> => {
    if (!events.length || events.length > MAX_UPLOAD_EVENTS) throw new Error('invalid-upload-size')
    const output: UploadResult = { acceptedEventIds: [], rejected: [] }
    for (const raw of events) {
      const parsed = eventSchema.safeParse(raw)
      if (!parsed.success || new TextEncoder().encode(JSON.stringify(raw)).length > 16 * 1024) {
        output.rejected.push({ eventId: raw.event_id, code: 'invalid-event', retryable: false })
        continue
      }
      const event = parsed.data
      const playerKey = `${uid}/${event.player_id}`
      const sessionKey = `${uid}/${event.session_id}`
      // Zod orders fields consistently; include the entire immutable payload so
      // another payload with the same event UUID never shares its acknowledgment.
      const key = `${uid}/${JSON.stringify(event)}`
      let commit = inFlight.get(key)
      if (!commit) {
        commit = (async () => {
          // Register separately so a 5-disk event plus metadata does not exhaust
          // the Rules expression budget. No event is sent before this confirms.
          if (!players.has(playerKey) || !sessions.has(sessionKey)) {
            const registration = writeBatch(db)
            if (!players.has(playerKey)) registration.set(doc(db, 'players', event.player_id), { owner_uid: uid }, { merge: true })
            if (!sessions.has(sessionKey)) registration.set(doc(db, 'sessions', event.session_id), { owner_uid: uid, player_id: event.player_id }, { merge: true })
            await measuredCommit(registration, event.player_id, 'registration', Number(!players.has(playerKey)) + Number(!sessions.has(sessionKey)))
            players.add(playerKey)
            sessions.add(sessionKey)
          }
          const batch = writeBatch(db)
          batch.set(doc(db, 'events', documentId(event)), { event, owner_uid: uid }, { mergeFields: ['event', 'owner_uid'] })
          batch.set(doc(db, 'eventIds', event.event_id), { owner_uid: uid, document_id: documentId(event) }, { merge: true })
          await measuredCommit(batch, event.player_id, 'event', 2)
        })()
        inFlight.set(key, commit)
        void commit.then(() => inFlight.delete(key), () => inFlight.delete(key))
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([commit, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject({ code: 'deadline-exceeded' }), timeoutMs)
        })])
        output.acceptedEventIds.push(event.event_id)
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code).replace(/^firestore\//, '') : 'unknown'
        const retryable = !PERMANENT_ERRORS.has(code)
        output.rejected.push({ eventId: event.event_id, code, retryable })
        // Offline SDK commits can settle later. Reuse the same promise on retry,
        // leave subsequent events pending, and never mark local-only writes sent.
        if (retryable) break
      } finally { clearTimeout(timer) }
    }
    return output
  }
}
