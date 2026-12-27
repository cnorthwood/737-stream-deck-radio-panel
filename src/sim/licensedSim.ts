import type { Command } from '../core/panel.ts'
import type { Sim, SimCallbacks } from './sim.ts'

export interface LicenceStore {
  isAccepted(): Promise<boolean>
  accept(): Promise<void>
}

export interface LicensedSimOptions {
  sim: Sim
  store: LicenceStore
  openLicence: () => Promise<void>
  onStatus: SimCallbacks['onStatus']
  log: (message: string) => void
}

/** Keeps the real sim out of reach until the user has opened and accepted PMDG's licence, as PMDG's terms require. */
export class LicensedSim implements Sim {
  readonly #options: LicensedSimOptions
  #hasOpenedLicence = false
  #isAccepted = false

  constructor(options: LicensedSimOptions) {
    this.#options = options
  }

  start(): void {
    void this.#start()
  }

  send(command: Command): void {
    if (this.#isAccepted) this.#options.sim.send(command)
    else if (command.type === 'openLicence') void this.#openLicence()
    else if (command.type === 'acceptLicence' && this.#hasOpenedLicence) void this.#accept()
  }

  async #start(): Promise<void> {
    const { sim, store, onStatus, log } = this.#options
    try {
      this.#isAccepted = await store.isAccepted()
    } catch (error) {
      log(`Could not read whether the licence was accepted: ${error}`)
    }
    if (this.#isAccepted) sim.start()
    else onStatus('licenceUnread')
  }

  async #openLicence(): Promise<void> {
    const { openLicence, onStatus, log } = this.#options
    try {
      await openLicence()
      this.#hasOpenedLicence = true
      if (!this.#isAccepted) onStatus('licenceOpened')
    } catch (error) {
      log(`Could not open PMDG's licence: ${error}`)
      if (!this.#hasOpenedLicence) onStatus('licenceMissing')
    }
  }

  async #accept(): Promise<void> {
    const { sim, store, onStatus, log } = this.#options
    this.#isAccepted = true
    log("The user accepted PMDG's licence")
    onStatus('noSim')
    sim.start()
    try {
      await store.accept()
    } catch (error) {
      log(`Could not save that the licence was accepted, so it will be asked again: ${error}`)
    }
  }
}
