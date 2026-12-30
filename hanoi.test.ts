import assert from 'node:assert/strict'
import { createBoard, moveDisk, isSolved, serializeBoard, distance } from './src/hanoi.ts'
for (const n of [3, 4, 5, 6, 7]) {
  let board = createBoard(n)
  const original = serializeBoard(board)
  assert.equal(moveDisk(board, 1, 2).legal, false)
  assert.equal(moveDisk(board, 0, 0).legal, false)
  const first = moveDisk(board, 0, 2)
  assert.equal(first.legal, true)
  if (first.legal) assert.equal(moveDisk(first.board, 0, 2).legal, false)
  assert.equal(serializeBoard(board), original)
  let moves = 0
  function solve(k: number, from: number, to: number, spare: number) {
    if (!k) return
    solve(k - 1, from, spare, to)
    const result = moveDisk(board, from, to)
    assert.equal(result.legal, true)
    if (result.legal) board = result.board
    moves++
    solve(k - 1, spare, to, from)
  }
  solve(n, 0, 2, 1)
  assert.equal(isSolved(board, n), true)
  assert.equal(moves, 2 ** n - 1)
  assert.equal(serializeBoard(board), Array(n).fill(2).join(','))
}
console.log('3–5 disk rules and complete solutions passed')


for (const n of [3, 4, 5, 6, 7]) {
  assert.equal(distance(createBoard(n)), 2 ** n - 1)
  for (let encoded = 0; encoded < 3 ** n; encoded++) {
    const board: number[][] = [[], [], []]
    let code = encoded
    const positions = Array.from({length:n}, () => { const p = code % 3; code = Math.floor(code / 3); return p })
    for (let disk = n; disk >= 1; disk--) board[positions[disk - 1]].push(disk)
    const d = distance(board)
    let hasDescent = d === 0
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
      const result = moveDisk(board, from, to)
      if (result.legal) {
        assert.equal(Math.abs(distance(result.board) - d) <= 1, true)
        if (distance(result.board) === d - 1) hasDescent = true
      }
    }
    assert.equal(hasDescent, true)
  }
}
console.log('All 351 states passed distance checks')
