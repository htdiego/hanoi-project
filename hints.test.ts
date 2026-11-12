import assert from 'node:assert/strict'
import { drawRequestedHint, nextOptimalMove, renderHint } from './src/hints.ts'
import { distance, moveDisk } from './src/hanoi.ts'
assert.equal(drawRequestedHint(0), 'review')
assert.equal(drawRequestedHint(1/3), 'subgoal')
assert.equal(drawRequestedHint(2/3), 'planning')
assert.equal(drawRequestedHint(.99999), 'planning')
assert.throws(() => drawRequestedHint(1))
assert.equal(renderHint('{disk} {from} {to}', {disk:2,from:0,to:2}), '2 A C')
for (const n of [3,4,5]) for(let code=0;code<3**n;code++) {
  let encoded=code
  const positions=Array.from({length:n},()=>{const p=encoded%3;encoded=Math.floor(encoded/3);return p})
  const board:number[][]=[[],[],[]]
  for(let d=n;d>=1;d--) board[positions[d-1]].push(d)
  const hint=nextOptimalMove(board)
  if(distance(board)===0) assert.equal(hint,null)
  else {
    assert.ok(hint)
    const result=moveDisk(board,hint.from,hint.to)
    assert.ok(result.legal)
    assert.equal(distance(result.board),distance(board)-1)
  }
}
console.log('Requested hint boundaries and all 351 subgoal states passed')
