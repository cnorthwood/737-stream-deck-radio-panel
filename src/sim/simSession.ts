import type { Command, RadioId, Reading, SimStatus } from '../core/panel.ts'
import { isTransponderMode } from '../core/transponderMode.ts'
import type { Sim, SimCallbacks } from './sim.ts'
import type { SimLink, SimVariable } from './simLink.ts'
import { bco16ToSquawk, squawkToBco16 } from './squawk.ts'

const HZ_PER_KHZ = 1000

const RADIO_EVENTS: Record<RadioId, { setStandby: string; swap: string }> = {
  // VHF 1's event really has no number in its name.
  vhf1: { setStandby: 'COM_STBY_RADIO_SET_HZ', swap: 'COM1_RADIO_SWAP' },
  vhf2: { setStandby: 'COM2_STBY_RADIO_SET_HZ', swap: 'COM2_RADIO_SWAP' },
  nav1: { setStandby: 'NAV1_STBY_SET_HZ', swap: 'NAV1_RADIO_SWAP' },
  nav2: { setStandby: 'NAV2_STBY_SET_HZ', swap: 'NAV2_RADIO_SWAP' },
}

const FREQUENCY_VARIABLES: { variable: SimVariable; type: 'active' | 'standby'; radio: RadioId }[] = [
  { variable: 'vhf1Active', type: 'active', radio: 'vhf1' },
  { variable: 'vhf1Standby', type: 'standby', radio: 'vhf1' },
  { variable: 'vhf2Active', type: 'active', radio: 'vhf2' },
  { variable: 'vhf2Standby', type: 'standby', radio: 'vhf2' },
  { variable: 'nav1Active', type: 'active', radio: 'nav1' },
  { variable: 'nav1Standby', type: 'standby', radio: 'nav1' },
  { variable: 'nav2Active', type: 'active', radio: 'nav2' },
  { variable: 'nav2Standby', type: 'standby', radio: 'nav2' },
]

export interface LinkCallbacks {
  onUpdate: () => void
  onProblem: (message: string) => void
  onDisconnect: () => void
}

export interface SimSessionOptions extends SimCallbacks {
  connect: (callbacks: LinkCallbacks) => Promise<SimLink>
  log: (message: string) => void
  /** How often to look for the sim, and then for a change of aircraft. */
  pollMs?: number
}

/** Keeps the panel connected for as long as the plugin runs, whatever order the programs start in. */
export class SimSession implements Sim {
  readonly #options: SimSessionOptions
  readonly #pollMs: number
  readonly #lastValues = new Map<string, number>()
  #link: SimLink | undefined
  #status: SimStatus = 'noSim'
  readonly #loggedMessages = new Set<string>()

  constructor(options: SimSessionOptions) {
    this.#options = options
    this.#pollMs = options.pollMs ?? 5000
  }

  start(): void {
    void this.#connect()
  }

  send(command: Command): void {
    const link = this.#link
    if (link === undefined || this.#status !== 'ready') return
    const { events, mouse } = link.header
    switch (command.type) {
      case 'setStandby':
        // The sim takes the channel name here, not the exact 8.33 kHz frequency.
        return link.sendEvent(RADIO_EVENTS[command.radio].setStandby, command.frequencyKhz * HZ_PER_KHZ)
      case 'swap':
        return link.sendEvent(RADIO_EVENTS[command.radio].swap)
      case 'setSquawk':
        return link.sendEvent('XPNDR_SET', squawkToBco16(command.squawk))
      case 'setMode':
        return link.sendEvent(`#${events.transponderMode}`, command.mode)
      case 'ident':
        // A press and a release, so that the button is ready to be pressed again.
        link.sendEvent(`#${events.ident}`, mouse.leftSingle)
        link.sendEvent(`#${events.ident}`, mouse.leftRelease)
    }
  }

  async #connect(): Promise<void> {
    let hasDisconnected = false
    try {
      const link = await this.#options.connect({
        onUpdate: () => this.#update(),
        onProblem: (message) => this.#log(message),
        onDisconnect: () => {
          hasDisconnected = true
          this.#link = undefined
          this.#loggedMessages.clear()
          this.#log('The sim closed the connection')
          this.#setStatus('noSim')
          this.#connectLater()
        },
      })
      if (hasDisconnected) return
      this.#link = link
      this.#loggedMessages.clear()
      this.#log('Connected to the sim')
      this.#update()
      this.#watchAircraft(link)
    } catch (error) {
      this.#log(`Waiting for the sim: ${describeError(error)}`)
      this.#connectLater()
    }
  }

  #connectLater(): void {
    setTimeout(() => void this.#connect(), this.#pollMs)
  }

  #watchAircraft(link: SimLink): void {
    const timer = setInterval(() => {
      if (this.#link !== link) return clearInterval(timer)
      link.refreshAircraftPath()
      // Subscriptions to PMDG's data have been reported to go stale, and asking again gets fresh data.
      link.refreshPmdg()
      if (this.#status === 'ready' && link.readPmdg('XPDR_ModeSel') === undefined) {
        this.#log('No transponder mode from PMDG. Normal until the flight has loaded. If it lasts, check EnableDataBroadcast=1 in 737_Options.ini')
      }
    }, this.#pollMs)
  }

  #update(): void {
    const link = this.#link
    if (link === undefined) return

    const aircraftPath = link.aircraftPath()
    if (aircraftPath === undefined) return
    const status = /PMDG 737/i.test(aircraftPath) ? 'ready' : 'otherAircraft'
    if (status !== this.#status) {
      this.#loggedMessages.clear()
      this.#log(status === 'ready' ? `Controlling ${aircraftPath}` : `Not a PMDG 737, so doing nothing: ${aircraftPath}`)
    }
    this.#setStatus(status)
    if (status !== 'ready') return

    for (const { variable, type, radio } of FREQUENCY_VARIABLES) {
      this.#readChanged(variable, link.read(variable), (frequencyHz) =>
        // Zero means that the sim has not set the radio up yet.
        frequencyHz === 0 ? undefined : { type, radio, frequencyKhz: Math.round(frequencyHz / HZ_PER_KHZ) },
      )
    }
    this.#readChanged('squawk', link.read('squawkBco16'), (value) => {
      const squawk = bco16ToSquawk(value)
      return squawk === undefined ? undefined : { type: 'squawk', squawk }
    })
    this.#readChanged('ident', link.read('identActive'), (value) => ({ type: 'ident', isActive: value !== 0 }))
    this.#readChanged('mode', link.readPmdg('XPDR_ModeSel'), (mode) =>
      isTransponderMode(mode) ? { type: 'mode', mode } : undefined,
    )
  }

  #readChanged(name: string, value: number | undefined, toReading: (value: number) => Reading | undefined): void {
    if (value === undefined || value === this.#lastValues.get(name)) return
    this.#lastValues.set(name, value)
    const reading = toReading(value)
    if (reading !== undefined) this.#options.onReading(reading)
  }

  #setStatus(status: SimStatus): void {
    if (status === this.#status) return
    this.#status = status
    this.#lastValues.clear()
    this.#options.onStatus(status)
  }

  /** Skips repeats, because the wait for the sim can last for days. */
  #log(message: string): void {
    if (this.#loggedMessages.has(message)) return
    this.#loggedMessages.add(message)
    this.#options.log(message)
  }
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  // Node leaves the message empty when it has tried several addresses, but sets the code.
  return error.message || ('code' in error ? String(error.code) : error.name)
}
