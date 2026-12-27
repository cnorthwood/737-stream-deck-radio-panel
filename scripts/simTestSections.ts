import { setTimeout as delay } from 'node:timers/promises'
import type { PmdgHeader } from '../src/sim/pmdgHeader.ts'
import type { SimLink, SimVariable } from '../src/sim/simLink.ts'
import { bco16ToSquawk, squawkToBco16 } from '../src/sim/squawk.ts'

export type SectionName = 'transponder' | 'vhf' | 'nav'

export interface CheckResult {
  check: string
  expected: string
  actual: string
  status: 'pass' | 'fail' | 'info'
  latencyMs?: number
}

export interface TestContext {
  link: SimLink
  header: PmdgHeader
  signal: AbortSignal
  report: (result: CheckResult) => void
  say: (message: string) => void
  /** Returns what the user typed, or an empty string if they skipped it. */
  ask: (question: string) => Promise<string>
  timeouts: Timeouts
}

export interface Timeouts {
  replyMs: number
  wheelClickMs: number
  settleMs: number
  identClearMs: number
}

export const DEFAULT_TIMEOUTS: Timeouts = { replyMs: 2000, wheelClickMs: 700, settleMs: 500, identClearMs: 30_000 }

export type RadioName = 'VHF 1' | 'VHF 2' | 'NAV 1' | 'NAV 2'

interface Radio {
  name: RadioName
  active: SimVariable
  standby: SimVariable
  setStandbyEvent: string
  swapEvent: string
}

export const RADIOS: Record<'vhf' | 'nav', Radio[]> = {
  vhf: [
    { name: 'VHF 1', active: 'vhf1Active', standby: 'vhf1Standby', setStandbyEvent: 'COM_STBY_RADIO_SET_HZ', swapEvent: 'COM1_RADIO_SWAP' },
    { name: 'VHF 2', active: 'vhf2Active', standby: 'vhf2Standby', setStandbyEvent: 'COM2_STBY_RADIO_SET_HZ', swapEvent: 'COM2_RADIO_SWAP' },
  ],
  nav: [
    { name: 'NAV 1', active: 'nav1Active', standby: 'nav1Standby', setStandbyEvent: 'NAV1_STBY_SET_HZ', swapEvent: 'NAV1_RADIO_SWAP' },
    { name: 'NAV 2', active: 'nav2Active', standby: 'nav2Standby', setStandbyEvent: 'NAV2_STBY_SET_HZ', swapEvent: 'NAV2_RADIO_SWAP' },
  ],
}

export interface Snapshot {
  mode?: number
  squawk?: string
  radios: { radio: Radio; active: number; standby: number }[]
}

const MODE_NAMES = ['STBY', 'ALT RPTG OFF', 'XPNDR', 'TA ONLY', 'TA/RA']

// Well under the 1,667 Hz between an 8.33 kHz channel's name and its exact frequency.
const FREQUENCY_TOLERANCE_HZ = 500

export function takeSnapshot(link: SimLink, sections: ReadonlySet<SectionName>): Snapshot {
  const missing: string[] = []
  const snapshot: Snapshot = { radios: [] }

  if (sections.has('transponder')) {
    const mode = link.readPmdg('XPDR_ModeSel')
    if (mode === undefined) missing.push('transponder mode (no data from PMDG)')
    else if (mode >= MODE_NAMES.length) missing.push(`transponder mode (read ${mode}, so the header may not match the aircraft)`)
    else snapshot.mode = mode

    const squawkValue = link.read('squawkBco16')
    const squawk = squawkValue === undefined ? undefined : bco16ToSquawk(squawkValue)
    if (squawk === undefined) missing.push(`squawk (read ${squawkValue ?? 'nothing'})`)
    else snapshot.squawk = squawk
  }

  for (const section of ['vhf', 'nav'] as const) {
    if (!sections.has(section)) continue
    for (const radio of RADIOS[section]) {
      const active = link.read(radio.active)
      const standby = link.read(radio.standby)
      if (active && standby) snapshot.radios.push({ radio, active, standby })
      else missing.push(`${radio.name} (active ${formatFrequency(active)}, standby ${formatFrequency(standby)})`)
    }
  }

  if (missing.length > 0) {
    throw new Error(`Cannot read these, so they could not be restored afterwards: ${missing.join('; ')}`)
  }
  return snapshot
}

export function describeSnapshot(snapshot: Snapshot): string[] {
  return [
    ...(snapshot.mode === undefined ? [] : [`Transponder mode: ${formatMode(snapshot.mode)}`]),
    ...(snapshot.squawk === undefined ? [] : [`Squawk: ${snapshot.squawk}`]),
    ...snapshot.radios.map(
      ({ radio, active, standby }) =>
        `${radio.name}: active ${formatFrequency(active)}, standby ${formatFrequency(standby)}`,
    ),
  ]
}

// --- Transponder mode ---

interface ModeMethod {
  name: string
  move: (context: TestContext, target: number) => Promise<void>
}

const MODE_METHODS: ModeMethod[] = [
  {
    name: 'direct position',
    move: async ({ link, header }, target) => link.sendEvent(`#${header.events.transponderMode}`, target),
  },
  { name: 'mouse wheel', move: turnModeKnobWithWheel },
  {
    name: 'control area',
    move: async (context, target) => {
      const { link, header, timeouts } = context
      if ((await waitFor(context, () => link.isControlAreaFree(), timeouts.replyMs)) === undefined) {
        context.say('  The control area is still holding an earlier command.')
        return
      }
      link.writeControlArea(header.events.transponderMode, target)
    },
  },
]

async function turnModeKnobWithWheel(context: TestContext, target: number): Promise<void> {
  const { link, header, timeouts } = context
  const readMode = () => link.readPmdg('XPDR_ModeSel')
  let direction = header.mouse.wheelUp
  let clicksWithoutMovement = 0

  for (let clickCount = 0; clickCount < 12 && clicksWithoutMovement < 2; clickCount++) {
    const before = readMode()
    if (before === undefined || before === target) return
    link.sendEvent(`#${header.events.transponderMode}`, direction)
    const moved = await waitFor(context, () => readMode() !== before, timeouts.wheelClickMs)
    const after = readMode()

    clicksWithoutMovement = moved === undefined ? clicksWithoutMovement + 1 : 0
    // Which way "up" turns this knob is not documented, so learn it from what happens.
    if (moved === undefined || after === undefined || Math.abs(after - target) > Math.abs(before - target)) {
      direction = direction === header.mouse.wheelUp ? header.mouse.wheelDown : header.mouse.wheelUp
    }
  }
}

export async function testTransponderMode(context: TestContext): Promise<void> {
  const { link, report, say, timeouts } = context
  const readMode = () => link.readPmdg('XPDR_ModeSel')

  for (const method of MODE_METHODS) {
    say(`\nTransponder mode by ${method.name}`)
    let failuresInARow = 0

    for (const target of [0, 1, 2, 3, 4, 1, 4, 0]) {
      const before = readMode()
      if (before === target) continue // Already there, so it would pass without proving anything.

      const knobBefore = link.read('modeKnobAnimation')
      const startedAt = performance.now()
      await method.move(context, target)
      const reached = await waitFor(context, () => readMode() === target, timeouts.replyMs)
      const latencyMs = performance.now() - startedAt
      const knobAfter = link.read('modeKnobAnimation')
      let actual = `${formatMode(readMode())}, knob ${knobBefore ?? '?'} to ${knobAfter ?? '?'}`

      if (reached === undefined) {
        link.refreshPmdg()
        const reachedAfterRefresh = await waitFor(context, () => readMode() === target, timeouts.replyMs)
        if (reachedAfterRefresh !== undefined) actual += '. Worked, but PMDG data only updated when asked again'
        else if (knobBefore !== knobAfter) actual += '. The knob moved, so PMDG data may be stale'
        else actual += '. Neither the knob nor PMDG data moved'
      }

      report({
        check: `Mode ${formatMode(before)} to ${formatMode(target)}, ${method.name}`,
        expected: formatMode(target),
        actual,
        status: reached === undefined ? 'fail' : 'pass',
        ...(reached === undefined ? {} : { latencyMs }),
      })
      failuresInARow = reached === undefined ? failuresInARow + 1 : 0
      if (failuresInARow === 2) {
        say('  Two failures in a row, so moving on to the next method.')
        break
      }
    }
  }
}

// --- Squawk and IDENT ---

export async function testSquawk(context: TestContext): Promise<void> {
  context.say('\nSquawk')
  for (const squawk of ['0417', '2345']) await setSquawk(context, squawk, `Squawk ${squawk}`)
  await askAboutPanel(context, 'Squawk on the transponder panel', '2345')
}

async function setSquawk(context: TestContext, squawk: string, check: string): Promise<boolean> {
  const { link, report, timeouts } = context
  link.sendEvent('XPNDR_SET', squawkToBco16(squawk))
  const readSquawk = () => bco16ToSquawk(link.read('squawkBco16') ?? Number.NaN)
  const latencyMs = await waitFor(context, () => readSquawk() === squawk, timeouts.replyMs)
  report({
    check,
    expected: squawk,
    actual: readSquawk() ?? `raw value ${link.read('squawkBco16')}`,
    ...outcome(latencyMs),
  })
  return latencyMs !== undefined
}

export async function testIdent(context: TestContext): Promise<void> {
  const { link, header, report, say, timeouts } = context
  say('\nIDENT')
  // The real transponder does not reply in standby, so IDENT may do nothing there.
  if (link.readPmdg('XPDR_ModeSel') === 0 && !(await moveModeByAnyMethod(context, 1))) {
    say('  Could not leave STBY, so an IDENT failure below may only mean that.')
  }

  const identEvent = `#${header.events.ident}`
  const attempts = [
    { name: 'XPNDR_IDENT_ON', send: () => link.sendEvent('XPNDR_IDENT_ON') },
    {
      name: 'EVT_TCAS_IDENT, mouse click',
      send: () => {
        link.sendEvent(identEvent, header.mouse.leftSingle)
        link.sendEvent(identEvent, header.mouse.leftRelease)
      },
    },
    { name: 'EVT_TCAS_IDENT, position 1', send: () => link.sendEvent(identEvent, 1) },
  ]

  for (const attempt of attempts) {
    if (link.read('identActive')) say('  Waiting for the previous IDENT to finish...')
    if ((await waitFor(context, () => !link.read('identActive'), timeouts.identClearMs)) === undefined) {
      report({ check: `IDENT by ${attempt.name}`, expected: 'on', actual: 'not tested, the previous IDENT never ended', status: 'info' })
      continue
    }
    attempt.send()
    const latencyMs = await waitFor(context, () => Boolean(link.read('identActive')), timeouts.replyMs)
    report({
      check: `IDENT by ${attempt.name}`,
      expected: 'on',
      actual: latencyMs === undefined ? 'TRANSPONDER IDENT stayed off' : 'on',
      ...outcome(latencyMs),
    })
  }
  link.sendEvent(identEvent, 0)
}

// --- Radios ---

export async function testVhf(context: TestContext, radio: Radio): Promise<void> {
  context.say(`\n${radio.name}`)
  await setStandby(context, radio, 123_450_000, `${radio.name} standby 123.450`)
  await compareChannelNameWithExactFrequency(context, radio)
  await testSwap(context, radio)
}

export async function testNav(context: TestContext, radio: Radio): Promise<void> {
  context.say(`\n${radio.name}`)
  for (const frequencyHz of [110_300_000, 113_550_000]) {
    await setStandby(context, radio, frequencyHz, `${radio.name} standby ${formatFrequency(frequencyHz)}`)
  }
  await askAboutPanel(context, `${radio.name} standby`, '113.55')
  await testSwap(context, radio)
}

async function compareChannelNameWithExactFrequency(context: TestContext, radio: Radio): Promise<void> {
  const { link, report, timeouts } = context
  // Not 124.880: that shares its exact frequency with 124.875, so it could not tell the two apart.
  const candidates = [
    { description: 'channel name', frequencyHz: 124_885_000 },
    { description: 'exact frequency', frequencyHz: 124_883_333 },
  ]
  for (const { description, frequencyHz } of candidates) {
    // Start from a different value each time, so a rejected write cannot look like a good one.
    await setStandby(context, radio, 123_450_000)
    link.sendEvent(radio.setStandbyEvent, frequencyHz)
    await waitFor(context, () => !isNear(link.read(radio.standby), 123_450_000), timeouts.replyMs)
    await pause(context, timeouts.settleMs)
    report({
      check: `${radio.name} channel 124.885, sent as ${description}`,
      expected: 'finding out',
      actual: `sent ${frequencyHz} Hz, sim returned ${link.read(radio.standby)} Hz`,
      status: 'info',
    })
    await askAboutPanel(context, `${radio.name} standby`, '124.885')
  }
}

async function testSwap(context: TestContext, radio: Radio): Promise<void> {
  const { link, report, timeouts } = context
  for (const direction of ['swap', 'swap back']) {
    const activeBefore = link.read(radio.active)
    const standbyBefore = link.read(radio.standby)
    link.sendEvent(radio.swapEvent)
    const latencyMs = await waitFor(
      context,
      () => isNear(link.read(radio.active), standbyBefore) && isNear(link.read(radio.standby), activeBefore),
      timeouts.replyMs,
    )
    report({
      check: `${radio.name} ${direction}`,
      expected: `${formatFrequency(standbyBefore)} / ${formatFrequency(activeBefore)}`,
      actual: `${formatFrequency(link.read(radio.active))} / ${formatFrequency(link.read(radio.standby))}`,
      ...outcome(latencyMs),
    })
  }
}

async function setStandby(context: TestContext, radio: Radio, frequencyHz: number, check?: string): Promise<boolean> {
  const { link, report, timeouts } = context
  link.sendEvent(radio.setStandbyEvent, Math.round(frequencyHz))
  const latencyMs = await waitFor(context, () => isNear(link.read(radio.standby), frequencyHz), timeouts.replyMs)
  if (check !== undefined) {
    report({
      check,
      expected: formatFrequency(frequencyHz),
      actual: formatFrequency(link.read(radio.standby)),
      ...outcome(latencyMs),
    })
  }
  return latencyMs !== undefined
}

// --- Restore ---

export async function restore(context: TestContext, snapshot: Snapshot): Promise<boolean> {
  const { link, report, say, timeouts } = context
  say('\nRestoring the original values')
  // A command sent just before Ctrl+C may not have taken effect yet.
  await pause(context, timeouts.settleMs)
  let allRestored = true

  for (const { radio, active, standby } of snapshot.radios) {
    if (!isNear(link.read(radio.active), active)) {
      // There is no agreed event for setting the active side, so load it into standby and swap.
      await setStandby(context, radio, active)
      link.sendEvent(radio.swapEvent)
      await waitFor(context, () => isNear(link.read(radio.active), active), timeouts.replyMs)
    }
    if (!isNear(link.read(radio.standby), standby)) await setStandby(context, radio, standby)

    const restored = isNear(link.read(radio.active), active) && isNear(link.read(radio.standby), standby)
    allRestored &&= restored
    report({
      check: `Restore ${radio.name}`,
      expected: `${formatFrequency(active)} / ${formatFrequency(standby)}`,
      actual: `${formatFrequency(link.read(radio.active))} / ${formatFrequency(link.read(radio.standby))}`,
      status: restored ? 'pass' : 'fail',
    })
  }

  if (snapshot.squawk !== undefined) {
    allRestored = (await setSquawk(context, snapshot.squawk, 'Restore squawk')) && allRestored
  }

  if (snapshot.mode !== undefined) {
    const restored = await moveModeByAnyMethod(context, snapshot.mode)
    allRestored &&= restored
    report({
      check: 'Restore transponder mode',
      expected: formatMode(snapshot.mode),
      actual: formatMode(link.readPmdg('XPDR_ModeSel')),
      status: restored ? 'pass' : 'fail',
    })
  }
  return allRestored
}

async function moveModeByAnyMethod(context: TestContext, target: number): Promise<boolean> {
  const { link, timeouts } = context
  const isAtTarget = () => link.readPmdg('XPDR_ModeSel') === target
  for (const method of MODE_METHODS) {
    if (isAtTarget()) return true
    await method.move(context, target)
    if ((await waitFor(context, isAtTarget, timeouts.replyMs)) !== undefined) return true
    link.refreshPmdg()
    if ((await waitFor(context, isAtTarget, timeouts.replyMs)) !== undefined) return true
  }
  return false
}

// --- Helpers ---

/** Returns how long the condition took to come true, or undefined if it never did. */
export async function waitFor(
  { signal }: Pick<TestContext, 'signal'>,
  condition: () => boolean,
  timeoutMs: number,
): Promise<number | undefined> {
  const startedAt = performance.now()
  while (true) {
    signal.throwIfAborted()
    const elapsedMs = performance.now() - startedAt
    if (condition()) return elapsedMs
    if (elapsedMs >= timeoutMs) return undefined
    await delay(5, undefined, { signal })
  }
}

async function pause({ signal }: TestContext, durationMs: number): Promise<void> {
  await delay(durationMs, undefined, { signal })
}

async function askAboutPanel({ ask, report }: TestContext, display: string, expected: string): Promise<void> {
  const answer = await ask(`  Look at the cockpit. What does ${display} show? (Enter to skip) `)
  if (answer !== '') report({ check: `${display}, as seen in the cockpit`, expected, actual: answer, status: 'info' })
}

function outcome(latencyMs: number | undefined): Pick<CheckResult, 'status' | 'latencyMs'> {
  return latencyMs === undefined ? { status: 'fail' } : { status: 'pass', latencyMs }
}

function isNear(actualHz: number | undefined, expectedHz: number | undefined): boolean {
  if (actualHz === undefined || expectedHz === undefined) return false
  return Math.abs(actualHz - expectedHz) < FREQUENCY_TOLERANCE_HZ
}

function formatFrequency(frequencyHz: number | undefined): string {
  return frequencyHz === undefined ? 'unknown' : (frequencyHz / 1_000_000).toFixed(4)
}

function formatMode(mode: number | undefined): string {
  return mode === undefined ? 'unknown' : `${mode} ${MODE_NAMES[mode] ?? '?'}`
}
