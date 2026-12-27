import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { type Command, Panel, type Refusal } from '../src/core/panel.ts'
import { LONG_PRESS_MS, PressTimer } from '../src/core/pressTimer.ts'
import { SETTLE_MS } from '../src/core/reconciledValue.ts'
import { FakeSim, type FakeSimOptions } from './fakeSim.ts'

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
afterEach(() => mock.timers.reset())

function createPanel(options?: FakeSimOptions) {
  const commands: Command[] = []
  const refusals: Refusal[] = []
  const panel = new Panel((command) => {
    commands.push(command)
    sim.send(command)
  })
  const sim = new FakeSim(
    { onReading: (reading) => panel.receive(reading), onStatus: (status) => panel.setSimStatus(status) },
    options,
  )
  panel.onRefused((refusal) => refusals.push(refusal))
  sim.start()
  return { panel, commands, refusals }
}

const stripText = (panel: Panel) => [0, 1, 2, 3].map((column) => textAt(panel, column)).join(' ')

function textAt(panel: Panel, column: number): string | undefined {
  const slot = panel.slot(column)
  return slot !== undefined && 'text' in slot ? slot.text : undefined
}

test('starts on VHF 1, and does nothing until the sim sends values', () => {
  const panel = new Panel(() => assert.fail('nothing should be sent'))
  assert.equal(panel.selection, 'vhf1')
  assert.deepEqual(panel.slot(1), { role: 'message', column: 1, text: 'WAITING FOR MSFS' })
  panel.pressIdent()
  panel.setSimStatus('ready')
  assert.deepEqual(panel.slot(0), { role: 'standby', part: 'mhz', text: undefined })
  panel.turnDial(0, 1)
  panel.pressDial(0)
  panel.shortPressMode()
  panel.longPressMode()
})

test('each radio keeps its own frequencies', () => {
  const { panel } = createPanel()
  assert.equal(stripText(panel), '124. 880 121. 350')
  panel.turnDial(0, 1)
  panel.select('nav2')
  assert.equal(stripText(panel), '117. 95 109. 90')
  panel.select('vhf1')
  assert.equal(stripText(panel), '125. 880 121. 350')
})

test('sends each click to the sim and ignores the active dials', () => {
  const { panel, commands } = createPanel()
  panel.turnDial(1, 1)
  panel.turnDial(2, 1)
  panel.turnDial(3, 1)
  assert.deepEqual(commands, [{ type: 'setStandby', radio: 'vhf1', frequencyKhz: 124_885 }])
})

test('careful kHz clicks move one channel, and a quick spin moves in 25 kHz steps', () => {
  const { panel } = createPanel()
  for (let click = 0; click < 10; click++) {
    mock.timers.tick(150)
    panel.turnDial(1, 1)
  }
  assert.equal(textAt(panel, 1), '940', 'ten slow clicks')

  mock.timers.tick(1000)
  for (let click = 0; click < 10; click++) {
    mock.timers.tick(20)
    panel.turnDial(1, 1)
  }
  // Five clicks at normal speed to .975, then five quick ones from .000 to .100.
  assert.equal(textAt(panel, 1), '100', 'ten quick clicks')
})

test('late replies never pull the display back during a turn', () => {
  const { panel } = createPanel({ replyDelayMs: 200 })
  const shown: number[] = []
  panel.onChange(() => shown.push(Number(textAt(panel, 0))))
  for (let click = 0; click < 5; click++) {
    panel.turnDial(0, 1)
    mock.timers.tick(100)
  }
  mock.timers.tick(5000)
  assert.deepEqual(shown, [125, 126, 127, 128, 129])
})

test('goes back to the value in the sim if it ignored the turn', () => {
  const { panel, refusals } = createPanel({ ignoresCommands: true })
  panel.turnDial(0, 3)
  assert.equal(textAt(panel, 0), '127.')
  mock.timers.tick(SETTLE_MS)
  assert.equal(textAt(panel, 0), '124.')
  assert.deepEqual(refusals, [{ type: 'standby', radio: 'vhf1' }])
})

test('warns about every kind of change that the sim ignores', () => {
  const { panel, refusals } = createPanel({ ignoresCommands: true })
  panel.pressDial(0)
  panel.select('squawk')
  panel.turnDial(0, 1)
  panel.shortPressMode()
  panel.pressIdent()
  mock.timers.tick(5000)
  assert.deepEqual(refusals.map(({ type }) => type).sort(), ['active', 'ident', 'mode', 'squawk', 'standby'])
})

test('never warns when the sim does as it is asked', () => {
  const { panel, refusals } = createPanel()
  for (let click = 0; click < 20; click++) {
    panel.turnDial(click % 2, 1)
    mock.timers.tick(30)
  }
  panel.pressDial(0)
  panel.shortPressMode()
  panel.pressIdent()
  mock.timers.tick(10_000)
  assert.deepEqual(refusals, [])
})

test('blanks everything when the sim goes away, even just after a turn', () => {
  const { panel, commands, refusals } = createPanel({ ignoresCommands: true })
  panel.turnDial(0, 1)
  panel.receive({ type: 'ident', isActive: true })
  panel.setSimStatus('otherAircraft')
  mock.timers.tick(5000)
  panel.turnDial(0, 1)
  assert.equal(textAt(panel, 0), 'LOAD THE PMDG 737')
  assert.deepEqual(refusals, [])
  assert.equal(panel.squawk, undefined)
  assert.equal(panel.mode, undefined)
  assert.equal(panel.isIdentActive, false)
  assert.equal(commands.length, 1)
})

test('shows a change made in the cockpit', () => {
  const { panel } = createPanel()
  panel.receive({ type: 'standby', radio: 'vhf1', frequencyKhz: 132_005 })
  assert.equal(stripText(panel), '132. 005 121. 350')
})

test('swaps at once, and swapping again before the sim replies returns to the start', () => {
  const { panel, commands } = createPanel()
  panel.pressDial(0)
  assert.equal(stripText(panel), '121. 350 124. 880')
  panel.pressDial(0)
  mock.timers.tick(5000)
  assert.equal(stripText(panel), '124. 880 121. 350')
  assert.deepEqual(commands.map((command) => command.type), ['swap', 'swap'])
})

test('squawk dials change one digit each, stay within 0 to 7, and ignore presses', () => {
  const { panel, commands } = createPanel()
  panel.select('squawk')
  assert.equal(stripText(panel), '1 2 3 4')
  panel.turnDial(0, -2)
  panel.turnDial(3, 4)
  panel.pressDial(0)
  assert.equal(stripText(panel), '7 2 3 0')
  assert.deepEqual(commands, [
    { type: 'setSquawk', squawk: '7234' },
    { type: 'setSquawk', squawk: '7230' },
  ])
})

test('a short press of Mode follows the agreed order from every position', () => {
  const { panel } = createPanel()
  const nextMode = { 0: 1, 1: 4, 2: 4, 3: 4, 4: 1 } as const
  for (const position of [0, 1, 2, 3, 4] as const) {
    mock.timers.tick(5000)
    panel.receive({ type: 'mode', mode: position })
    panel.shortPressMode()
    assert.equal(panel.mode, nextMode[position], `from ${position}`)
  }
})

test('a long press acts while the key is held, and letting go adds no short press', () => {
  const presses: string[] = []
  const timer = new PressTimer(() => presses.push('short'), () => presses.push('long'))
  timer.down()
  mock.timers.tick(LONG_PRESS_MS)
  assert.deepEqual(presses, ['long'])
  timer.up()
  timer.down()
  mock.timers.tick(LONG_PRESS_MS - 1)
  timer.up()
  mock.timers.tick(5000)
  assert.deepEqual(presses, ['long', 'short'])
})

test('IDENT lights only while the sim says it is on', () => {
  const { panel, commands } = createPanel()
  panel.pressIdent()
  assert.equal(panel.isIdentActive, false)
  mock.timers.tick(100)
  assert.equal(panel.isIdentActive, true)
  mock.timers.tick(10_000)
  assert.equal(panel.isIdentActive, false)
  assert.deepEqual(commands, [{ type: 'ident' }])
})

test('offers acceptance only after the licence has been opened, and on different dials', () => {
  const { panel, commands } = createPanel({ ignoresCommands: true })
  commands.length = 0
  panel.setSimStatus('licenceUnread')
  panel.pressDial(3)
  panel.turnDial(0, 1)
  assert.deepEqual(commands, [])
  panel.pressDial(0)
  panel.setSimStatus('licenceOpened')
  panel.pressDial(1)
  panel.pressDial(2)
  assert.deepEqual(commands, [{ type: 'openLicence' }, { type: 'openLicence' }, { type: 'acceptLicence' }])
})
