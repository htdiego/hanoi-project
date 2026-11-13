import { initializeApp } from 'firebase/app'
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, signInAnonymously } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { createFirestoreUploader } from './firestoreUpload'
import type { ClientEvent } from './eventQueue.ts'
import { createUsageRecorder } from './usage'

const target = import.meta.env.VITE_FIREBASE_TARGET ?? 'emulator'
if (target !== 'emulator' && target !== 'cloud') throw new Error('VITE_FIREBASE_TARGET 必須為 emulator 或 cloud')
export const firebaseTarget = target
const cloudConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}
if (target === 'cloud' && (!cloudConfig.projectId || !cloudConfig.apiKey || !cloudConfig.appId)) {
  throw new Error('雲端設定不完整，請參考 .env.cloud.example')
}
const projectId = target === 'emulator' ? 'demo-hanoi-collect' : cloudConfig.projectId
const app = initializeApp(target === 'emulator' ? {
  projectId, apiKey: 'demo-api-key', appId: 'demo-hanoi-web',
} : cloudConfig, `hanoi-${target}`)
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
const db = getFirestore(app)
if (target === 'emulator') {
  const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST ?? '127.0.0.1'
  connectAuthEmulator(auth, `http://${host}:${import.meta.env.VITE_FIREBASE_AUTH_PORT ?? 9099}`)
  connectFirestoreEmulator(db, host, Number(import.meta.env.VITE_FIREBASE_FIRESTORE_PORT ?? 8080))
}
export const queueName = `hanoi-events-v2-${target}-${projectId}`
export const usageRecorder = createUsageRecorder(`${queueName}-write-usage-v1`, {
  getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value),
})
const upload = createFirestoreUploader(db, 15_000, usageRecorder.observe)
let signingIn: Promise<string> | null = null
export function ensureAnonymousUser(): Promise<string> {
  if (!signingIn) {
    signingIn = (async () => {
      await auth.authStateReady()
      const user = auth.currentUser ?? (await signInAnonymously(auth)).user
      if (!user.isAnonymous) throw new Error('anonymous-auth-required')
      return user.uid
    })().finally(() => { signingIn = null })
  }
  return signingIn
}
export async function uploadEvents(events: ClientEvent[]): Promise<unknown> {
  return upload(await ensureAnonymousUser(), events)
}
