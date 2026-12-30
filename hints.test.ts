import assert from 'node:assert/strict'
import { drawRequestedHint, nextOptimalMove, renderHint, subgoalForBoard, renderSubgoal } from './src/hints.ts'
import { distance, moveDisk } from './src/hanoi.ts'
import templates from './src/hints.json' with { type: 'json' }
assert.equal(drawRequestedHint(0), 'review')
assert.equal(drawRequestedHint(1/3), 'subgoal')
assert.equal(drawRequestedHint(2/3), 'planning')
assert.equal(drawRequestedHint(.99999), 'planning')
assert.throws(() => drawRequestedHint(1))
assert.equal(renderHint('{disk} {from} {to}', {disk:2,from:0,to:2}), '2 A C')
for (const n of [3,4,5,6,7]) for(let code=0;code<3**n;code++) {
  let encoded=code
  const positions=Array.from({length:n},()=>{const p=encoded%3;encoded=Math.floor(encoded/3);return p})
  const board:number[][]=[[],[],[]]
  for(let d=n;d>=1;d--) board[positions[d-1]].push(d)
  const hint=nextOptimalMove(board)
  const subgoal=subgoalForBoard(board)
  if(distance(board)===0) assert.equal(subgoal,null)
  else {
    assert.ok(subgoal)
    const result=moveDisk(board,subgoal.firstMove.from,subgoal.firstMove.to)
    assert.ok(result.legal)
    assert.equal(distance(result.board),distance(board)-1)
    assert.ok(!renderSubgoal(templates.subgoal,subgoal.params).includes('{'))
  }
  if(distance(board)===0) assert.equal(hint,null)
  else {
    assert.ok(hint)
    const result=moveDisk(board,hint.from,hint.to)
    assert.ok(result.legal)
    assert.equal(distance(result.board),distance(board)-1)
  }
}
console.log('Requested hint boundaries and all 351 subgoal states passed')
assert.equal(renderHint(templates.review.text,{disk:1,from:1,to:0}), '你剛剛把 1 號盤從 B 柱移到 A 柱。想一想，這一步幫你做到了什麼？')
assert.deepEqual(subgoalForBoard([[3,2,1],[],[]])?.params,{k:2,peg:1})
assert.deepEqual(subgoalForBoard([[3],[2,1],[]])?.params,{disk:3,from:0,to:2})
