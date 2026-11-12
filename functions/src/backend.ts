import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { uploadBatch } from './upload.js'

const app = getApps().find(app => app.name === '[DEFAULT]') ?? initializeApp()
const db = getFirestore(app)

export function uploadWithFirebase(uid: string, input: unknown) {
  return uploadBatch(db, uid, input)
}
