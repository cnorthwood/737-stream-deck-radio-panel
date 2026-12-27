const WINDOW_MS = 250
const FAST_CLICKS_IN_WINDOW = 6

/** Tells a quick spin from careful clicks. The first few clicks of a spin always count as slow. */
export class TurnSpeed {
  #recentTurns: { at: number; clicks: number }[] = []

  isFast(clicks: number): boolean {
    const now = Date.now()
    const isSameDirection = (turn: { clicks: number }) => Math.sign(turn.clicks) === Math.sign(clicks)
    this.#recentTurns = this.#recentTurns.filter((turn) => now - turn.at < WINDOW_MS && isSameDirection(turn))
    this.#recentTurns.push({ at: now, clicks })
    return this.#recentTurns.reduce((total, turn) => total + Math.abs(turn.clicks), 0) >= FAST_CLICKS_IN_WINDOW
  }
}
