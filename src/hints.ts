import { distance, moveDisk } from './hanoi.ts'
import type { Board } from './hanoi.ts'
export type HintArm = 'review' | 'subgoal' | 'planning'
export type HintMove = { disk: number; from: number; to: number }
export function drawRequestedHint(draw: number): HintArm {
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('亂數需介於 0（含）到 1（不含）')
  return (['review', 'subgoal', 'planning'] as const)[Math.floor(draw * 3)]
}
// Prototype subgoal: one BFS-verified step, pending the team's full subgoal templates.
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
