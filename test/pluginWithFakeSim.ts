import { startPlugin } from '../src/startPlugin.ts'
import { FakeSim } from './fakeSim.ts'

startPlugin((callbacks) => new FakeSim(callbacks))
