const PLAYER_KEY = 'hanoi-anonymous-player-v1'
export type Identity = { id: string; persistent: boolean }
export function loadIdentity(storage: Pick<Storage, 'getItem' | 'setItem'>, newId: () => string): Identity {
  try {
    const saved = storage.getItem(PLAYER_KEY)
    if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) {
      return { id: saved, persistent: true }
    }
  } catch { /* A temporary identity still allows offline practice. */ }
  const id = newId()
  try { storage.setItem(PLAYER_KEY, id); return { id, persistent: true } }
  catch { return { id, persistent: false } }
}
export function browserIdentity(): Identity {
  try { return loadIdentity(localStorage, () => crypto.randomUUID()) }
  catch { return { id: crypto.randomUUID(), persistent: false } }
}
export function replaceIdentity(storage: Pick<Storage, 'setItem'>, newId: () => string): Identity {
  const id = newId()
  try { storage.setItem(PLAYER_KEY, id); return { id, persistent: true } }
  catch { return { id, persistent: false } }
}
export function newBrowserIdentity(): Identity {
  try { return replaceIdentity(localStorage, () => crypto.randomUUID()) }
  catch { return { id: crypto.randomUUID(), persistent: false } }
}
