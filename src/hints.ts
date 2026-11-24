import { distance, moveDisk } from './hanoi.ts'
import type { Board } from './hanoi.ts'
export type HintArm = 'review' | 'subgoal' | 'planning'
export type HintMove = { disk: number; from: number; to: number }
export type Template = { id: string; text: string }
export type HintTemplates = {
  review: Template
  planning: Template
  subgoal: { range: Template; single: Template; move: Template }
}
export type SubgoalKind = 'range' | 'single' | 'move'
// Subgoal per spec section 7: k = largest disk not yet on the goal peg (C), peg = where the subgoal sends disks.
export type Subgoal = { kind: SubgoalKind; k: number; peg: number; upto?: number; disk?: number }
export type HintParams = HintMove | Subgoal | null
export type BuiltHint = { id: string; text: string; params: HintParams }

const GOAL_PEG = 2
export function drawRequestedHint(draw: number): HintArm {
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('亂數需介於 0（含）到 1（不含）')
  return (['review', 'subgoal', 'planning'] as const)[Math.floor(draw * 3)]
}
function pegOf(board: Board, disk: number): number {
  return board.findIndex(peg => peg.includes(disk))
}
function allOnPeg(board: Board, upto: number, peg: number): boolean {
  for (let d = 1; d <= upto; d++) if (pegOf(board, d) !== peg) return false
  return true
}
// Spec section 7. Returns null when the puzzle is already solved.
export function computeSubgoal(board: Board): Subgoal | null {
  const n = board.flat().length
  let k = 0
  for (let d = n; d >= 1; d--) if (pegOf(board, d) !== GOAL_PEG) { k = d; break }
  if (k === 0) return null
  const s = 3 - pegOf(board, k) - GOAL_PEG // the third peg
  if (allOnPeg(board, k - 1, s)) return { kind: 'move', k, peg: GOAL_PEG, disk: k }
  if (k - 1 === 1) return { kind: 'single', k, peg: s }
  return { kind: 'range', k, peg: s, upto: k - 1 }
}
// First concrete move that works toward the subgoal; used to verify it against BFS optimal moves.
export function subgoalFirstMove(board: Board, subgoal: Subgoal): HintMove | null {
  if (subgoal.kind === 'move') return { disk: subgoal.k, from: pegOf(board, subgoal.k), to: GOAL_PEG }
  const first = (m: number, target: number): HintMove | null => {
    if (m < 1) return null
    const p = pegOf(board, m)
    if (p === target) return first(m - 1, target)
    const other = 3 - p - target
    if (allOnPeg(board, m - 1, other)) return { disk: m, from: p, to: target }
    return first(m - 1, other)
  }
  return first(subgoal.k - 1, subgoal.peg)
}
export function nextOptimalMove(board: Board): HintMove | null {
  const d = distance(board)
  for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) {
    const result = moveDisk(board, from, to)
    if (result.legal && distance(result.board) === d - 1) return {disk: result.disk, from, to}
  }
  return null
}
const PEG_NAMES = ['A', 'B', 'C']
const PEG_KEYS = new Set(['from', 'to', 'peg'])
export function renderHint(template: string, params: HintParams): string {
  if (!params) return template
  let text = template
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== 'number') continue
    text = text.replaceAll(`{${key}}`, PEG_KEYS.has(key) ? PEG_NAMES[value] : String(value))
  }
  return text
}
export function buildHint(templates: HintTemplates, arm: HintArm, board: Board, last: HintMove | null): BuiltHint {
  if (arm === 'review') return { id: templates.review.id, text: renderHint(templates.review.text, last), params: last }
  if (arm === 'subgoal') {
    const goal = computeSubgoal(board)
    if (!goal) throw new Error('已完成的盤面不應產生子目標')
    const template = templates.subgoal[goal.kind]
    return { id: template.id, text: renderHint(template.text, goal), params: goal }
  }
  return { id: templates.planning.id, text: templates.planning.text, params: null }
}
