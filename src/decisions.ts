import { config } from './config.ts'
export function canDecide(moves: number, now: number, lastMove: number | null, lastTime: number | null): boolean {
  return moves >= config.min_moves_before_first &&
    (lastMove === null || moves - lastMove >= config.cooldown_moves) &&
    (lastTime === null || now - lastTime >= config.cooldown_seconds * 1000)
}
export function automaticReasons(moves: number, pause: number, noProgress: number): string[] {
  const reasons: string[] = []
  if (pause >= config.pause_threshold_s * 1000) reasons.push('long_pause')
  if (noProgress >= config.no_progress_k) reasons.push('no_progress')
  if (moves > 0 && moves % config.periodic_every === 0) reasons.push('periodic')
  return reasons
}
export function drawAutomaticHint(draw: number) {
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('亂數超出範圍')
  return (['none', 'review', 'subgoal', 'planning'] as const)[Math.floor(draw * 4)]
}
