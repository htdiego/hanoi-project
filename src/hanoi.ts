import { distanceFromState } from './solver.ts'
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
export function distance(board: Board): number {
  return distanceFromState(serializeBoard(board))
}
