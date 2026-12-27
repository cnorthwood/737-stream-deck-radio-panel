import streamDeck from '@elgato/streamdeck'
import { Panel } from './core/panel.ts'
import { type LicenceStore, LicensedSim } from './sim/licensedSim.ts'
import type { Sim, SimCallbacks } from './sim/sim.ts'
import { PanelDial } from './streamDeck/panelDial.ts'
import { IdentKey, ModeKey, RadioKey, SquawkKey } from './streamDeck/panelKeys.ts'

// Global settings belong to the plugin, not to a key, and Stream Deck keeps them between runs.
const licenceStore: LicenceStore = {
  isAccepted: async () => {
    const { licenceAcceptedAt } = await streamDeck.settings.getGlobalSettings<{ licenceAcceptedAt?: string }>()
    return licenceAcceptedAt !== undefined
  },
  accept: () => streamDeck.settings.setGlobalSettings({ licenceAcceptedAt: new Date().toISOString() }),
}

export interface PluginOptions {
  createSim: (callbacks: SimCallbacks) => Sim
  openLicence: () => Promise<void>
}

/** Takes the sim as a parameter so that tests cannot reach a real cockpit. */
export function startPlugin({ createSim, openLicence }: PluginOptions): void {
  const panel = new Panel((command) => sim.send(command))
  const onStatus: SimCallbacks['onStatus'] = (status) => panel.setSimStatus(status)
  const sim = new LicensedSim({
    sim: createSim({ onReading: (reading) => panel.receive(reading), onStatus }),
    store: licenceStore,
    openLicence,
    onStatus,
    log: (message) => streamDeck.logger.info(message),
  })

  // Actions must be registered before connecting, or the first "will appear" events are missed.
  const actions = [
    new RadioKey(panel, 'vhf1', ['VHF', '1']),
    new RadioKey(panel, 'vhf2', ['VHF', '2']),
    new RadioKey(panel, 'nav1', ['NAV', '1']),
    new RadioKey(panel, 'nav2', ['NAV', '2']),
    new SquawkKey(panel),
    new ModeKey(panel),
    new IdentKey(panel),
    new PanelDial(panel),
  ]
  for (const action of actions) streamDeck.actions.registerAction(action)

  sim.start()
  void streamDeck.connect()
}
