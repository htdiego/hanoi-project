import { onCall, HttpsError } from 'firebase-functions/v2/https'

export const uploadEvents = onCall({
  region: 'asia-east1', memory: '256MiB', timeoutSeconds: 60,
  minInstances: 0, maxInstances: 2, concurrency: 20,
}, async request => {
  if (!request.auth || request.auth.token.firebase?.sign_in_provider !== 'anonymous') {
    throw new HttpsError('unauthenticated', '請先匿名登入。')
  }
  // Discovery only needs the function definition. Load Firestore and the event
  // validators on the first authenticated call; ESM caches this module thereafter.
  const { uploadWithFirebase } = await import('./backend.js')
  return uploadWithFirebase(request.auth.uid, request.data)
})
