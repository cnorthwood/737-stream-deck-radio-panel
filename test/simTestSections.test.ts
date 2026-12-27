import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  type CheckResult,
  RADIOS,
  restore,
  type SectionName,
  takeSnapshot,
  testIdent,
  testNav,
  testSquawk,
  testTransponderMode,
  testVhf,
  type TestContext,
} from '../scripts/simTestSections.ts'
import { parsePmdgHeader } from '../src/sim/pmdgHeader.ts'
import type { SimLink, SimVariable } from '../src/sim/simLink.ts'
import { FAKE_HEADER } from './fakeHeader.ts'

const header = parsePmdgHeader(FAKE_HEADER)
const ALL_SECTIONS = new Set<SectionName>(['transponder', 'vhf', 'nav'])
const REPLY_DELAY_MS = 8

type ModeMethodName = 'direct' | 'wheel' | 'control'

/** Replies late, like the sim, so code that reads straight after writing fails here too. */
class FakeSim implements SimLink {
  readonly header = header
  mode = 4
  controlAreaBusy = false
  workingModeMethods: ModeMethodName[]
  values: Record<SimVariable, number> = {
    vhf1Active: 121_350_000,
    vhf1Standby: 124_880_000,
    vhf2Active: 118_100_000,
    vhf2Standby: 118_100_000,
    nav1Active: 110_500_000,
    nav1Standby: 113_900_000,
    nav2Active: 109_900_000,
    nav2Standby: 117_950_000,
    squawkBco16: 0x1234,
    identActive: 0,
    onGround: 1,
    modeKnobAnimation: 0,
  }

  constructor(workingModeMethods: ModeMethodName[] = ['direct', 'wheel', 'control']) {
    this.workingModeMethods = workingModeMethods
  }

  read = (variable: SimVariable) => this.values[variable]
  aircraftPath = () => 'PMDG 737-800'
  refreshAircraftPath = () => {}
  readPmdg = (fieldName: string) => (fieldName === 'XPDR_ModeSel' ? this.mode : undefined)
  refreshPmdg = () => {}
  isControlAreaFree = () => !this.controlAreaBusy
  close = () => {}

  sendEvent(eventName: string, parameter = 0): void {
    this.later(() => this.handleEvent(eventName, parameter))
  }

  writeControlArea(_eventId: number, parameter: number): void {
    this.controlAreaBusy = true
    this.later(() => {
      this.controlAreaBusy = false
      if (this.workingModeMethods.includes('control')) this.mode = parameter
    })
  }

  private handleEvent(eventName: string, parameter: number): void {
    if (eventName === `#${header.events.transponderMode}`) return this.moveModeKnob(parameter)
    if (eventName === 'XPNDR_SET') this.values.squawkBco16 = parameter
    if (eventName === 'XPNDR_IDENT_ON') {
      this.values.identActive = 1
      setTimeout(() => (this.values.identActive = 0), 30)
    }
    for (const radio of [...RADIOS.vhf, ...RADIOS.nav]) {
      if (eventName === radio.setStandbyEvent) this.values[radio.standby] = parameter
      if (eventName === radio.swapEvent) {
        const previousActive = this.values[radio.active]
        this.values[radio.active] = this.values[radio.standby]
        this.values[radio.standby] = previousActive
      }
    }
  }

  private moveModeKnob(parameter: number): void {
    if (parameter < 8192) {
      if (this.workingModeMethods.includes('direct')) this.mode = parameter
    } else if (this.workingModeMethods.includes('wheel')) {
      // Backwards on purpose: the script must not assume that wheel up raises the position.
      const step = parameter === header.mouse.wheelUp ? -1 : 1
      this.mode = Math.min(4, Math.max(0, this.mode + step))
    }
  }

  private later(action: () => void): void {
    setTimeout(action, REPLY_DELAY_MS)
  }
}

function createContext(link: SimLink, signal = new AbortController().signal) {
  const results: CheckResult[] = []
  const context: TestContext = {
    link,
    header,
    signal,
    report: (result) => results.push(result),
    say: () => {},
    ask: async () => '',
    timeouts: { replyMs: 60, wheelClickMs: 60, settleMs: 5, identClearMs: 200 },
  }
  return { context, results }
}

const failures = (results: CheckResult[]) => results.filter((result) => result.status === 'fail').map((result) => result.check)

// Each test has its own fake sim, so they can wait at the same time.
describe('sim test sections', { concurrency: true }, () => {
  test('a full run passes and leaves every value as it was', async () => {
    const sim = new FakeSim()
    const { context, results } = createContext(sim)
    const originalValues = { ...sim.values }
    const snapshot = takeSnapshot(sim, ALL_SECTIONS)

    await testTransponderMode(context)
    await testSquawk(context)
    for (const radio of RADIOS.vhf) await testVhf(context, radio)
    for (const radio of RADIOS.nav) await testNav(context, radio)
    assert.deepEqual(failures(results), [])
    assert.notDeepEqual(sim.values, originalValues)

    assert.equal(await restore(context, snapshot), true)
    assert.deepEqual(sim.values, originalValues)
    assert.equal(sim.mode, 4)
  })

  for (const onlyWorkingMethod of ['wheel', 'control'] as const) {
    test(`reports the failures and still restores the mode when only ${onlyWorkingMethod} works`, async () => {
      const sim = new FakeSim([onlyWorkingMethod])
      const { context, results } = createContext(sim)
      const snapshot = takeSnapshot(sim, new Set(['transponder']))

      await testTransponderMode(context)
      assert.ok(failures(results).length > 0)
      assert.ok(results.some((result) => result.status === 'pass'))

      assert.equal(await restore(context, snapshot), true)
      assert.equal(sim.mode, 4)
    })
  }

  test('a sim that ignores mode commands is never reported as a pass', async () => {
    const sim = new FakeSim([])
    const { context, results } = createContext(sim)
    await testTransponderMode(context)
    assert.equal(results.filter((result) => result.status === 'pass').length, 0)
  })

  test('stopping between a swap and the swap back still restores the active frequency', async () => {
    const sim = new FakeSim()
    const originalValues = { ...sim.values }
    const snapshot = takeSnapshot(sim, ALL_SECTIONS)
    const abortController = new AbortController()
    const { context } = createContext(sim, abortController.signal)
    context.report = ({ check }) => {
      if (check === 'VHF 1 swap') abortController.abort(new Error('stopped'))
    }

    await assert.rejects(testVhf(context, RADIOS.vhf[0]!))
    assert.notEqual(sim.values.vhf1Active, originalValues.vhf1Active)

    assert.equal(await restore(createContext(sim).context, snapshot), true)
    assert.deepEqual(sim.values, originalValues)
  })

  test('leaves standby before testing IDENT', async () => {
    const sim = new FakeSim()
    sim.mode = 0
    const { context, results } = createContext(sim)
    await testIdent(context)
    assert.equal(sim.mode, 1)
    assert.equal(results[0]?.status, 'pass')
  })

  test('refuses to start when a radio cannot be read', () => {
    const sim = new FakeSim()
    sim.values.nav2Standby = 0
    assert.throws(() => takeSnapshot(sim, ALL_SECTIONS), /NAV 2/)
  })
})
