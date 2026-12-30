import { writeFileSync } from 'node:fs'
import { moveDisk, serializeBoard } from '../src/hanoi.ts'

// The same checked-in table is consumed by the web game and Python analysis.
const tables = {}
for (const n of [3, 4, 5, 6, 7]) {
  const goal = [[], [], Array.from({ length: n }, (_, i) => n - i)]
  const distances = new Map([[serializeBoard(goal), 0]])
  const queue = [goal]
  for (let i = 0; i < queue.length; i++) {
    const board = queue[i]
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
      const result = moveDisk(board, from, to)
      if (!result.legal) continue
      const state = serializeBoard(result.board)
      if (!distances.has(state)) {
        distances.set(state, distances.get(serializeBoard(board)) + 1)
        queue.push(result.board)
      }
    }
  }
  tables[n] = Object.fromEntries(queue.map(board => {
    const state = serializeBoard(board), dist = distances.get(state), optimal_moves = []
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
      const result = moveDisk(board, from, to)
      if (result.legal && distances.get(serializeBoard(result.board)) === dist - 1) {
        optimal_moves.push({ disk: result.disk, from, to })
      }
    }
    return [state, { dist, optimal_moves }]
  }).sort(([a], [b]) => a.localeCompare(b)))
}
writeFileSync(new URL('../src/solver-table.json', import.meta.url), JSON.stringify({ schema: 1, goal_peg: 2, tables }, null, 2) + '\n')
console.log('Generated shared BFS distances and optimal moves for all 3-7 disk states.')
