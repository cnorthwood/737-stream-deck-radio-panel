import { startPlugin } from '../src/startPlugin.ts'
import { FakeSim } from './fakeSim.ts'

startPlugin({
  createSim: (callbacks) => new FakeSim(callbacks),
  openLicence: async () => {},
})
