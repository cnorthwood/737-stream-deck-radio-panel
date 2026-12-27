import streamDeck from '@elgato/streamdeck'
import { loadPmdgHeader } from './sim/pmdgHeader.ts'
import { connectToSim } from './sim/simConnectLink.ts'
import { SimSession } from './sim/simSession.ts'
import { startPlugin } from './startPlugin.ts'

startPlugin(
  (callbacks) =>
    new SimSession({
      ...callbacks,
      connect: async (linkCallbacks) =>
        connectToSim({ applicationName: '737 Radio Panel', header: loadPmdgHeader(), ...linkCallbacks }),
      log: (message) => streamDeck.logger.info(message),
    }),
)
