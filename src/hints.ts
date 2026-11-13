import { distance, moveDisk, serializeBoard } from './hanoi.ts'
import type { Board } from './hanoi.ts'
import { isOptimalMove } from './solver.ts'
export type HintArm = 'review' | 'subgoal' | 'planning'
export type HintMove = { disk: number; from: number; to: number }
export function drawRequestedHint(draw: number): HintArm {
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('亂數需介於 0（含）到 1（不含）')
  return (['review', 'subgoal', 'planning'] as const)[Math.floor(draw * 3)]
}
// Kept as a solver helper; the displayed subgoal follows specification section 7.
export function nextOptimalMove(board: Board): HintMove | null {
  const d = distance(board)
  for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
    const result = moveDisk(board, from, to)
    if (result.legal && distance(result.board) === d - 1) return {disk: result.disk, from, to}
  }
  return null
}
export function renderHint(template: string, move: HintMove | null): string {
  if (!move) return template
  return template.replaceAll('{disk}', String(move.disk)).replaceAll('{from}', ['A','B','C'][move.from]).replaceAll('{to}', ['A','B','C'][move.to])
}

export type SubgoalParams = { k: number; peg: number } | HintMove
export function subgoalForBoard(board: Board): { params: SubgoalParams; firstMove: HintMove } | null {
  const positions = serializeBoard(board).split(',').map(Number)
  let k = positions.length
  while (k > 0 && positions[k - 1] === 2) k--
  if (k === 0) return null
  const from = positions[k - 1], spare = 3 - from - 2
  const ready = positions.slice(0, k - 1).every(peg => peg === spare)
  const params: SubgoalParams = ready ? { disk: k, from, to: 2 } : { k: k - 1, peg: spare }
  const limit = ready ? k : k - 1, target = ready ? 2 : spare
  // BFS to the specified stack target; larger disks stay fixed.
  const targetPositions = positions.map((peg, index) => index < limit ? target : peg)
  const targetBoard: Board = [[], [], []]
  for (let disk = positions.length; disk >= 1; disk--) targetBoard[targetPositions[disk - 1]].push(disk)
  const distances = new Map([[serializeBoard(targetBoard), 0]])
  const queue = [targetBoard]
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i]
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
      const result = moveDisk(current, from, to)
      if (!result.legal || result.disk > limit) continue
      const key = serializeBoard(result.board)
      if (!distances.has(key)) { distances.set(key, distances.get(serializeBoard(current))! + 1); queue.push(result.board) }
    }
  }
  const steps = distances.get(serializeBoard(board))
  for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
    const result = moveDisk(board, from, to)
    if (!result.legal || result.disk > limit || steps === undefined || distances.get(serializeBoard(result.board)) !== steps - 1) continue
    const firstMove = { disk: result.disk, from, to }
    if (!isOptimalMove(serializeBoard(board), firstMove)) throw new Error('規格子目標與 BFS 不一致；停止收集並回報團隊。')
    return { params, firstMove }
  }
  throw new Error('無法產生規格子目標；停止收集並回報團隊。')
}
export function renderSubgoal(template: { text: string; single_disk: string; disk_stack: string }, params: SubgoalParams): string {
  const disks = 'k' in params ? (params.k === 1 ? template.single_disk.replace('{disk}', '1') : template.disk_stack.replace('{k}', String(params.k))) : template.single_disk.replace('{disk}', String(params.disk))
  return template.text.replace('{disks}', disks).replace('{peg}', ['A', 'B', 'C']['peg' in params ? params.peg : params.to])
}
