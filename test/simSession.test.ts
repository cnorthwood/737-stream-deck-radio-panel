import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { Reading, SimStatus } from '../src/core/panel.ts'
import { parsePmdgHeader } from '../src/sim/pmdgHeader.ts'
import type { SimLink, SimVariable } from '../src/sim/simLink.ts'
import { type LinkCallbacks, SimSession } from '../src/sim/simSession.ts'
import { FAKE_HEADER } from './fakeHeader.ts'

const POLL_MS = 10
const PMDG_PATH = 'SimObjects\\Airplanes\\PMDG 737-800\\config\\aircraft.CFG'
const OTHER_PATH = 'SimObjects\\Airplanes\\Cessna 172\\aircraft.CFG'

function createWorld() {
  const world = {
    isSimRunning: true,
    aircraftPath: PMDG_PATH as string | undefined,
    values: { vhf1Active: 121_350_000, vhf1Standby: 124_885_000 } as Partial<Record<SimVariable, number>>,
    pmdgMode: undefined as number | undefined,
    connectionCount: 0,
    callbacks: undefined as LinkCallbacks | undefined,
    sentEvents: [] as string[],
    /** Readings and changes of status, in the order they arrived. */
    received: [] as (Reading | SimStatus)[],
    logged: [] as string[],
  }
  const session = new SimSession({
    pollMs: POLL_MS,
    connect: async (callbacks) => {
      if (!world.isSimRunning) throw new Error('no sim')
      world.connectionCount++
      world.callbacks = callbacks
      const link: SimLink = {
        header: parsePmdgHeader(FAKE_HEADER),
        read: (variable) => world.values[variable],
        aircraftPath: () => world.aircraftPath,
        refreshAircraftPath: () => callbacks.onUpdate(),
        readPmdg: () => world.pmdgMode,
        refreshPmdg: () => {},
        sendEvent: (eventName, parameter) => world.sentEvents.push(`${eventName} ${parameter ?? ''}`.trim()),
        isControlAreaFree: () => true,
        writeControlArea: () => assert.fail('not used'),
        close: () => {},
      }
      return link
    },
    onReading: (reading) => world.received.push(reading),
    onStatus: (status) => world.received.push(status),
    log: (message) => world.logged.push(message),
  })
  return { world, session }
}

const settle = () => delay(POLL_MS * 6)
const VHF1_READINGS = [
  'ready',
  { type: 'active', radio: 'vhf1', frequencyKhz: 121_350 },
  { type: 'standby', radio: 'vhf1', frequencyKhz: 124_885 },
]

describe('sim session', { concurrency: true }, () => {
  test('keeps waiting for the sim, without filling the log', async () => {
    const { world, session } = createWorld()
    world.isSimRunning = false
    session.start()
    await settle()
    assert.deepEqual(world.received, [])
    assert.equal(world.logged.length, 1)
    world.isSimRunning = true
    await settle()
    assert.deepEqual(world.received, VHF1_READINGS)
    assert.equal(world.connectionCount, 1)
  })

  test('sends channel names in Hz, and swaps', async () => {
    const { world, session } = createWorld()
    session.start()
    await settle()
    session.send({ type: 'setStandby', radio: 'vhf1', frequencyKhz: 124_890 })
    session.send({ type: 'swap', radio: 'vhf1' })
    assert.deepEqual(world.sentEvents, ['COM_STBY_RADIO_SET_HZ 124890000', 'COM1_RADIO_SWAP'])
  })

  test('controls every radio and the transponder with the events that worked in the cockpit', async () => {
    const { world, session } = createWorld()
    session.start()
    await settle()
    for (const radio of ['vhf2', 'nav1', 'nav2'] as const) {
      session.send({ type: 'setStandby', radio, frequencyKhz: 113_900 })
      session.send({ type: 'swap', radio })
    }
    session.send({ type: 'setSquawk', squawk: '0417' })
    session.send({ type: 'setMode', mode: 4 })
    session.send({ type: 'ident' })
    assert.deepEqual(world.sentEvents, [
      'COM2_STBY_RADIO_SET_HZ 113900000',
      'COM2_RADIO_SWAP',
      'NAV1_STBY_SET_HZ 113900000',
      'NAV1_RADIO_SWAP',
      'NAV2_STBY_SET_HZ 113900000',
      'NAV2_RADIO_SWAP',
      `XPNDR_SET ${0x0417}`,
      '#69637 4',
      `#69638 ${0x20000000}`,
      `#69638 ${0x00020000}`,
    ])
  })

  test('reads the transponder, and skips values that make no sense', async () => {
    const { world, session } = createWorld()
    world.values = { squawkBco16: 0x0417, identActive: 1 }
    world.pmdgMode = 4
    session.start()
    await settle()
    assert.deepEqual(world.received, [
      'ready',
      { type: 'squawk', squawk: '0417' },
      { type: 'ident', isActive: true },
      { type: 'mode', mode: 4 },
    ])
    world.values = { squawkBco16: 0x9999, identActive: 0 }
    world.pmdgMode = 200
    world.callbacks?.onUpdate()
    assert.deepEqual(world.received.slice(4), [{ type: 'ident', isActive: false }])
  })

  test('logs a repeating problem once, and again after the aircraft changes', async () => {
    const { world, session } = createWorld()
    const countProblems = () => world.logged.filter((message) => message === 'rejected').length
    session.start()
    await settle()
    for (let repeat = 0; repeat < 3; repeat++) {
      world.callbacks?.onProblem('rejected')
      await delay(POLL_MS * 2)
    }
    assert.equal(countProblems(), 1)
    world.aircraftPath = OTHER_PATH
    await settle()
    world.callbacks?.onProblem('rejected')
    assert.equal(countProblems(), 2)
  })

  test('says why the mode is missing when PMDG sends no data', async () => {
    const { world, session } = createWorld()
    session.start()
    await settle()
    assert.equal(world.logged.filter((message) => message.includes('EnableDataBroadcast')).length, 1)
  })

  test('reports only values that changed, and ignores a radio that is not set up', async () => {
    const { world, session } = createWorld()
    world.values.vhf1Active = 0
    session.start()
    await settle()
    world.values.vhf1Standby = 124_883_333.3
    world.callbacks?.onUpdate()
    world.callbacks?.onUpdate()
    assert.deepEqual(world.received, ['ready', VHF1_READINGS[2], { type: 'standby', radio: 'vhf1', frequencyKhz: 124_883 }])
  })

  test('leaves other aircraft alone, and notices when the aircraft changes', async () => {
    const { world, session } = createWorld()
    world.aircraftPath = OTHER_PATH
    session.start()
    await settle()
    session.send({ type: 'swap', radio: 'vhf1' })
    assert.deepEqual([world.received, world.sentEvents], [['otherAircraft'], []])

    world.aircraftPath = PMDG_PATH
    await settle()
    assert.deepEqual(world.received, ['otherAircraft', ...VHF1_READINGS])

    world.aircraftPath = OTHER_PATH
    await settle()
    session.send({ type: 'swap', radio: 'vhf1' })
    assert.equal(world.received.at(-1), 'otherAircraft')
    assert.deepEqual(world.sentEvents, [])
  })

  test('sends nothing until it knows which aircraft is loaded', async () => {
    const { world, session } = createWorld()
    world.aircraftPath = undefined
    session.start()
    await settle()
    session.send({ type: 'swap', radio: 'vhf1' })
    assert.deepEqual(world.sentEvents, [])
  })

  test('recovers when the sim closes and starts again', async () => {
    const { world, session } = createWorld()
    session.start()
    await settle()
    world.isSimRunning = false
    world.callbacks?.onDisconnect()
    session.send({ type: 'swap', radio: 'vhf1' })
    await settle()
    assert.deepEqual(world.received, [...VHF1_READINGS, 'noSim'])
    assert.deepEqual(world.sentEvents, [])

    world.isSimRunning = true
    await settle()
    assert.deepEqual(world.received, [...VHF1_READINGS, 'noSim', ...VHF1_READINGS])
    assert.equal(world.connectionCount, 2)
  })
})
