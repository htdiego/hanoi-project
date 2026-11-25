import assert from 'node:assert/strict'
import {canDecide, allowedAutoReasons, automaticReasons, drawAutomaticHint} from './src/decisions.ts'
assert.equal(canDecide(0, 0, null, null), true)
assert.equal(canDecide(1, 0, 0, 0), true)
assert.equal(canDecide(3, 0, 2, 0), true)
assert.deepEqual(allowedAutoReasons(['periodic'], 3, null, 0, null), ['periodic'])
assert.deepEqual(allowedAutoReasons(['periodic','long_pause'], 10, 10, 4999, 0), [])
assert.deepEqual(allowedAutoReasons(['periodic','long_pause'], 10, 10, 5000, 0), ['long_pause'])
assert.deepEqual(allowedAutoReasons(['periodic'], 10, 10, 9000, 0), [])
assert.deepEqual(automaticReasons(2,4999,2), [])
assert.deepEqual(automaticReasons(2,5000,0), ['long_pause'])
assert.deepEqual(automaticReasons(4,0,3), ['no_progress'])
assert.deepEqual(automaticReasons(5,0,0), ['periodic'])
assert.deepEqual(automaticReasons(10,5000,3), ['long_pause','no_progress','periodic'])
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
