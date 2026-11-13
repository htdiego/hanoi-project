import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const args = process.argv.slice(2)
const value = name => {
  const result = args[args.indexOf(name) + 1]
  if (!result || result.startsWith('--')) throw new Error(`${name} 缺少值`)
  return result
}
const cloud = args.includes('--cloud')
if (cloud && !args.includes('--confirm-cloud')) throw new Error('雲端匯出請指定 --cloud --confirm-cloud，並先設定管理者 ADC。')
if (!cloud) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
} else if (process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('雲端匯出前請移除 FIRESTORE_EMULATOR_HOST，避免混用環境。')
}
const projectId = args.includes('--project') ? value('--project') : cloud ? 'hanoi-collect' : 'demo-hanoi-collect'
if (!cloud && !projectId.startsWith('demo-')) throw new Error('本機匯出只接受 demo- 專案。')
const output = resolve(args.includes('--out') ? value('--out') : `exports/${projectId}-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`)
const filter = args.includes('--kind') ? value('--kind') : 'pilot'
if (!['pilot', 'formal', 'all'].includes(filter)) throw new Error('--kind 必須為 pilot、formal 或 all')
const app = initializeApp({ projectId, ...(cloud ? { credential: applicationDefault() } : {}) })
const db = getFirestore(app)
await mkdir(dirname(output), { recursive: true })
// Exclusive creation prevents accidentally overwriting an earlier export.
let count = 0
async function* lines() {
  let lastId
  while (true) {
    let query = db.collection('events').orderBy('__name__').limit(500)
    if (lastId) query = query.startAfter(lastId)
    const page = await query.get()
    if (page.empty) break
    for (const doc of page.docs) {
      const event = doc.get('event')
      if (!event || (filter === 'pilot' && !event.is_pilot) || (filter === 'formal' && (event.is_pilot !== false || event.is_practice !== false))) continue
      yield JSON.stringify(event) + '\n'
      count++
    }
    lastId = page.docs.at(-1).id
  }
}
try {
  await pipeline(lines(), createWriteStream(output, { flags: 'wx', encoding: 'utf8' }))
  console.log(`已匯出 ${count} 筆 ${filter} 事件：${output}`)
} finally {
  await db.terminate()
}
