import assert from 'node:assert/strict'
import { buildHint, computeSubgoal, drawRequestedHint, nextOptimalMove, renderHint, subgoalFirstMove } from './src/hints.ts'
import type { HintTemplates, SubgoalKind } from './src/hints.ts'
import { distance, moveDisk } from './src/hanoi.ts'
import templates from './src/hints.json' with { type: 'json' }
assert.equal(drawRequestedHint(0), 'review')
assert.equal(drawRequestedHint(1/3), 'subgoal')
assert.equal(drawRequestedHint(2/3), 'planning')
assert.equal(drawRequestedHint(.99999), 'planning')
assert.throws(() => drawRequestedHint(1))
assert.equal(renderHint('{disk} {from} {to}', {disk:2,from:0,to:2}), '2 A C')
assert.equal(renderHint('{upto} {peg}', {kind:'range',k:4,upto:3,peg:1}), '3 B')
const hintTemplates = templates as HintTemplates
const seen: Record<SubgoalKind, number> = { range: 0, single: 0, move: 0 }
let states = 0
for (const n of [3,4,5]) for(let code=0;code<3**n;code++) {
  let encoded=code
  const positions=Array.from({length:n},()=>{const p=encoded%3;encoded=Math.floor(encoded/3);return p})
  const board:number[][]=[[],[],[]]
  for(let d=n;d>=1;d--) board[positions[d-1]].push(d)
  const goal=computeSubgoal(board)
  if(distance(board)===0) { assert.equal(goal,null); assert.equal(nextOptimalMove(board),null); continue }
  assert.ok(goal)
  states++
  seen[goal.kind]++
  // The subgoal's first step must reduce dist by 1 (be an optimal move).
  const step=subgoalFirstMove(board,goal)
  assert.ok(step)
  const result=moveDisk(board,step.from,step.to)
  assert.ok(result.legal)
  assert.equal(distance(result.board),distance(board)-1)
  // Every rendered hint must have all placeholders filled.
  for (const arm of ['review','subgoal','planning'] as const) {
    const hint=buildHint(hintTemplates,arm,board,{disk:1,from:0,to:1})
    assert.ok(hint.text.length>0)
    assert.ok(!/[{}]/.test(hint.text), `未填入的括號：${hint.text}`)
  }
}
for (const kind of ['range','single','move'] as const) assert.ok(seen[kind]>0, `沒有狀態使用 ${kind}`)
assert.equal(computeSubgoal([[3,2],[1],[]])?.kind,'range')
assert.equal(buildHint(hintTemplates,'subgoal',[[3,2],[1],[]],null).text,'先把 1 到 2 號盤都移到 B 柱。')
assert.equal(buildHint(hintTemplates,'subgoal',[[3],[2,1],[]],null).text,'把 3 號盤移到 C 柱。')
assert.equal(buildHint(hintTemplates,'review',[[3,2],[1],[]],{disk:1,from:0,to:1}).text,'你剛剛把 1 號盤從 A 柱移到 B 柱。這一步有更靠近目標嗎？')
console.log(`Requested hint boundaries and ${states} subgoal states passed`, seen)
