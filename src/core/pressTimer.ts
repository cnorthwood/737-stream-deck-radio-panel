export const LONG_PRESS_MS = 500

/** The long press acts while the key is still held, so the user can see that it has registered. */
export class PressTimer {
  #timer: NodeJS.Timeout | undefined
  readonly #onShortPress: () => void
  readonly #onLongPress: () => void

  constructor(onShortPress: () => void, onLongPress: () => void) {
    this.#onShortPress = onShortPress
    this.#onLongPress = onLongPress
  }

  down(): void {
    this.cancel()
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      this.#onLongPress()
    }, LONG_PRESS_MS)
  }

  up(): void {
    if (this.#timer === undefined) return
    this.cancel()
    this.#onShortPress()
  }

  cancel(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
  }
}
