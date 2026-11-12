// Measures idle time on a monotonic clock, excluding hidden-tab intervals.
export class PauseClock {
  private anchor = 0
  private hiddenAt: number | null = null
  private hiddenTotal = 0
  reset(now: number, hidden = false) {
    this.anchor = now
    this.hiddenTotal = 0
    this.hiddenAt = hidden ? now : null
  }
  visibility(hidden: boolean, now: number) {
    if (hidden && this.hiddenAt === null) this.hiddenAt = now
    if (!hidden && this.hiddenAt !== null) {
      this.hiddenTotal += Math.max(0, now - this.hiddenAt)
      this.hiddenAt = null
    }
  }
  snapshot(now: number) {
    const elapsed = Math.max(0, now - this.anchor)
    const hidden = Math.min(elapsed, this.hiddenTotal + (this.hiddenAt === null ? 0 : Math.max(0, now - this.hiddenAt)))
    return { pause_before_ms: elapsed - hidden, hidden_ms_in_pause: hidden }
  }
}
