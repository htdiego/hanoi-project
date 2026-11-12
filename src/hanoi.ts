export type Board = number[][]

export function createBoard(count: number): Board {
  if (!Number.isInteger(count) || count < 3 || count > 5) throw new RangeError('圓盤數需為 3 到 5')
  return [Array.from({ length: count }, (_, i) => count - i), [], []]
}

export function isSolved(board: Board, count: number): boolean {
  return board[0].length === 0 && board[1].length === 0 &&
    board[2].length === count && board[2].every((disk, i) => disk === count - i)
}

export function moveDisk(board: Board, from: number, to: number):
  { legal: true; board: Board; disk: number } | { legal: false; board: Board } {
  if (![from, to].every(p => Number.isInteger(p) && p >= 0 && p < 3) || from === to) return { legal: false, board }
  const disk = board[from].at(-1)
  const top = board[to].at(-1)
  if (disk === undefined || (top !== undefined && disk > top)) return { legal: false, board }
  const next = board.map(peg => [...peg])
  next[from].pop()
  next[to].push(disk)
  return { legal: true, board: next, disk }
}

// Disk 1 first, matching the shared dataset representation.
export function serializeBoard(board: Board): string {
  const positions: number[] = []
  board.forEach((peg, p) => peg.forEach(disk => { positions[disk - 1] = p }))
  return positions.join(',')
}
const distanceCache = new Map<number, Map<string, number>>()
export function distance(board: Board): number {
  const n = board.flat().length
  let table = distanceCache.get(n)
  if (!table) {
    const goal: Board = [[], [], Array.from({ length: n }, (_, i) => n - i)]
    table = new Map([[serializeBoard(goal), 0]])
    const queue = [goal]
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]
      const d = table.get(serializeBoard(current))!
      for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
        const result = moveDisk(current, from, to)
        if (!result.legal) continue
        const key = serializeBoard(result.board)
        if (!table.has(key)) { table.set(key, d + 1); queue.push(result.board) }
      }
    }
    distanceCache.set(n, table)
  }
  const value = table.get(serializeBoard(board))
  if (value === undefined) throw new Error('盤面不在距離表內')
  return value
}
