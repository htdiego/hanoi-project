import { config } from './config.ts'
export function canDecide(moves: number, now: number, lastMove: number | null, lastTime: number | null): boolean {
  return moves >= config.min_moves_before_first &&
    (lastMove === null || moves - lastMove >= config.cooldown_moves) &&
    (lastTime === null || now - lastTime >= config.cooldown_seconds * 1000)
}
// No cooldown, but a pause must not fire repeatedly. Within the same legal-move count, only a renewed long_pause
// (one full pause threshold after the previous decision) may trigger another decision, so an idle child always gets a hint eventually.
export function allowedAutoReasons(reasons: string[], moves: number, lastMove: number | null, now: number, lastAt: number | null): string[] {
  if (lastMove !== moves) return reasons
  if (lastAt !== null && now - lastAt >= config.pause_threshold_s * 1000 && reasons.includes('long_pause')) return ['long_pause']
  return []
}
export function automaticReasons(moves: number, pause: number, noProgress: number): string[] {
  const reasons: string[] = []
  if (pause >= config.pause_threshold_s * 1000) reasons.push('long_pause')
  if (config.no_progress_k > 0 && noProgress >= config.no_progress_k) reasons.push('no_progress')
  if (config.periodic_every > 0 && moves > 0 && moves % config.periodic_every === 0) reasons.push('periodic')
  return reasons
}
export function drawAutomaticHint(draw: number) {
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('亂數超出範圍')
  return (['none', 'review', 'subgoal', 'planning'] as const)[Math.floor(draw * 4)]
}
