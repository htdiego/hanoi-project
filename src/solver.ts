import data from './solver-table.json' with { type: 'json' }

export type SolverMove = { disk: number; from: number; to: number }
type Entry = { dist: number; optimal_moves: SolverMove[] }
const tables = data.tables as Record<string, Record<string, Entry>>
export function solverEntry(state: string): Entry {
  const entry = tables[String(state.split(',').length)]?.[state]
  if (!entry) throw new Error('盤面不在共用距離表內')
  return entry
}
export function distanceFromState(state: string): number { return solverEntry(state).dist }
export function isOptimalMove(state: string, move: SolverMove): boolean {
  return solverEntry(state).optimal_moves.some(candidate => candidate.disk === move.disk && candidate.from === move.from && candidate.to === move.to)
}
