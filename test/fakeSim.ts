import type { Command, RadioId, Reading } from '../src/core/panel.ts'
import type { Sim, SimCallbacks } from '../src/sim/sim.ts'

const IDENT_MS = 5000

export interface FakeSimOptions {
  replyDelayMs?: number
  /** Drops every command, like an aircraft whose panel has no power. */
  ignoresCommands?: boolean
}

/** Stands in for the sim in tests. It replies late, as the sim does. */
export class FakeSim implements Sim {
  readonly #onReading: (reading: Reading) => void
  readonly #onStatus: SimCallbacks['onStatus']
  readonly #replyDelayMs: number
  readonly #ignoresCommands: boolean
  readonly #radios: Record<RadioId, { active: number; standby: number }> = {
    vhf1: { active: 121_350, standby: 124_880 },
    vhf2: { active: 121_500, standby: 118_100 },
    nav1: { active: 110_500, standby: 113_900 },
    nav2: { active: 109_900, standby: 117_950 },
  }

  constructor(
    { onReading, onStatus }: SimCallbacks,
    { replyDelayMs = 70, ignoresCommands = false }: FakeSimOptions = {},
  ) {
    this.#onReading = onReading
    this.#onStatus = onStatus
    this.#replyDelayMs = replyDelayMs
    this.#ignoresCommands = ignoresCommands
  }

  start(): void {
    this.#onStatus('ready')
    for (const radio of Object.keys(this.#radios) as RadioId[]) this.#reportRadio(radio)
    this.#onReading({ type: 'squawk', squawk: '1234' })
    this.#onReading({ type: 'mode', mode: 0 })
  }

  send(command: Command): void {
    if (this.#ignoresCommands) return
    setTimeout(() => this.#handle(command), this.#replyDelayMs)
  }

  #handle(command: Command): void {
    switch (command.type) {
      case 'setStandby':
        this.#radios[command.radio].standby = command.frequencyKhz
        return this.#reportRadio(command.radio)
      case 'swap': {
        const { active, standby } = this.#radios[command.radio]
        this.#radios[command.radio] = { active: standby, standby: active }
        return this.#reportRadio(command.radio)
      }
      case 'setSquawk':
        return this.#onReading({ type: 'squawk', squawk: command.squawk })
      case 'setMode':
        return this.#onReading({ type: 'mode', mode: command.mode })
      case 'ident':
        this.#onReading({ type: 'ident', isActive: true })
        setTimeout(() => this.#onReading({ type: 'ident', isActive: false }), IDENT_MS)
    }
  }

  #reportRadio(radio: RadioId): void {
    const { active, standby } = this.#radios[radio]
    this.#onReading({ type: 'active', radio, frequencyKhz: active })
    this.#onReading({ type: 'standby', radio, frequencyKhz: standby })
  }
}
