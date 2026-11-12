import assert from 'node:assert/strict'
import { loadIdentity, replaceIdentity } from './src/identity.ts'
const id = '12345678-1234-4567-89ab-123456789abc'
let saved: string | null = null
const storage = {getItem: () => saved, setItem: (_key: string, value: string) => { saved = value }}
assert.deepEqual(loadIdentity(storage, () => id), {id, persistent:true})
assert.equal(loadIdentity(storage, () => { throw Error('should reuse identity') }).id, id)
saved = 'invalid'
assert.equal(loadIdentity(storage, () => id).id, id)
assert.deepEqual(loadIdentity({getItem: () => {throw Error()}, setItem: () => {throw Error()}}, () => id), {id,persistent:false})
console.log('Anonymous identity persistence and fallback passed')

const second = '87654321-1234-4567-89ab-123456789abc'
assert.deepEqual(replaceIdentity(storage, () => second), {id:second,persistent:true})
assert.equal(loadIdentity(storage, () => id).id, second)
assert.deepEqual(replaceIdentity({setItem: () => {throw Error()}}, () => second), {id:second,persistent:false})
console.log('Player replacement and persistence passed')
