import assert from 'node:assert/strict'
import {canDecide, automaticReasons, drawAutomaticHint} from './src/decisions.ts'
assert.equal(canDecide(1, 99999, null, null), false)
assert.equal(canDecide(2, 0, null, null), true)
assert.equal(canDecide(6, 15000, 2, 0), false)
assert.equal(canDecide(7, 14999, 2, 0), false)
assert.equal(canDecide(7, 15000, 2, 0), true)
assert.deepEqual(automaticReasons(2,9999,3), [])
assert.deepEqual(automaticReasons(2,10000,0), ['long_pause'])
assert.deepEqual(automaticReasons(5,0,4), ['no_progress'])
assert.deepEqual(automaticReasons(8,0,0), ['periodic'])
assert.deepEqual(automaticReasons(8,10000,4), ['long_pause','no_progress','periodic'])
assert.deepEqual(automaticReasons(0,0,0), [])
assert.deepEqual([0,.25,.5,.75].map(drawAutomaticHint), ['none','review','subgoal','planning'])
assert.throws(()=>drawAutomaticHint(1))
const totals:Record<string,number>={none:0,review:0,subgoal:0,planning:0}
for(let i=0;i<10000;i++) {
 const draw=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296
 totals[drawAutomaticHint(draw)]++
}
// A broad sanity check; this is not a statistical claim of perfect uniformity.
for(const value of Object.values(totals)) assert.ok(value>2000 && value<3000)
console.log('Trigger thresholds, simultaneous reasons, cooldown boundaries passed; random draws:',totals)
