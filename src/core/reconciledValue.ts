/** Longer than the slowest reply seen from the sim (70 ms), and than the gap between clicks of a steady turn. */
export const SETTLE_MS = 500

/**
 * A value that both the user and the sim can change.
 *
 * While the user is changing it, the sim's replies describe earlier clicks, so showing them would make
 * the display jump backwards. They are held back until the user stops, and then the sim has the last word.
 */
export class ReconciledValue<Value> {
  #shown: Value | undefined
  #reported: Value | undefined
  #settleTimer: NodeJS.Timeout | undefined
  readonly #onRefused: () => void

  /** `onRefused` is called when the user has stopped, but the sim still has a different value. */
  constructor(onRefused: () => void) {
    this.#onRefused = onRefused
  }

  get shown(): Value | undefined {
    return this.#shown
  }

  setByUser(value: Value): void {
    this.#shown = value
    clearTimeout(this.#settleTimer)
    this.#settleTimer = setTimeout(() => {
      this.#settleTimer = undefined
      if (this.#shown === this.#reported) return
      this.#shown = this.#reported
      this.#onRefused()
    }, SETTLE_MS)
  }

  clear(): void {
    clearTimeout(this.#settleTimer)
    this.#settleTimer = undefined
    this.#shown = undefined
    this.#reported = undefined
  }

  /** Returns whether the shown value changed. */
  setBySim(value: Value): boolean {
    this.#reported = value
    if (this.#settleTimer !== undefined || this.#shown === value) return false
    this.#shown = value
    return true
  }
}
