import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { findPmdgHeader, parsePmdgHeader } from '../src/sim/pmdgHeader.ts'
import { connectToSim } from '../src/sim/simConnectLink.ts'
import type { SimLink } from '../src/sim/simLink.ts'
import {
  type CheckResult,
  DEFAULT_TIMEOUTS,
  describeSnapshot,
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
  waitFor,
} from './simTestSections.ts'

const LOG_FILE = 'sim-test.log'
const ALL_SECTIONS: SectionName[] = ['transponder', 'vhf', 'nav']
const STATUS_LABELS = { pass: 'PASS', fail: 'FAIL', info: 'INFO' }

const { values: options } = parseArgs({
  options: {
    only: { type: 'string', multiple: true },
    'read-only': { type: 'boolean', default: false },
    'no-questions': { type: 'boolean', default: false },
  },
})
const unknownSection = options.only?.find((name) => !ALL_SECTIONS.includes(name as SectionName))
if (unknownSection !== undefined) {
  console.error(`Unknown section "${unknownSection}". Use one of: ${ALL_SECTIONS.join(', ')}`)
  process.exit(1)
}
const sections = new Set((options.only ?? ALL_SECTIONS) as SectionName[])

const logLines: string[] = []
const say = (message: string) => {
  console.log(message)
  logLines.push(message)
}

const results: CheckResult[] = []
const report = (result: CheckResult) => {
  results.push(result)
  const latency = result.latencyMs === undefined ? '' : ` (${Math.round(result.latencyMs)} ms)`
  say(`  ${STATUS_LABELS[result.status]}  ${result.check}: expected ${result.expected}, got ${result.actual}${latency}`)
}

const abortController = new AbortController()
const stop = (reason: string) => {
  if (abortController.signal.aborted) {
    console.error('\nStopped before the restore finished. The original values are listed above.')
    process.exit(1)
  }
  abortController.abort(new Error(reason))
}
const terminal = createInterface({ input: process.stdin, output: process.stdout })
terminal.on('SIGINT', () => stop('Stopped with Ctrl+C'))
process.on('SIGINT', () => stop('Stopped with Ctrl+C'))

const askInTerminal = async (question: string) => {
  const answer = (await terminal.question(question, { signal: abortController.signal })).trim()
  logLines.push(`${question}${answer}`)
  return answer
}

try {
  await run()
} catch (error) {
  // An aborted wait throws its own error, so the reason we gave is the useful message.
  const reason = abortController.signal.aborted ? abortController.signal.reason : error
  say(`\nStopped: ${reason instanceof Error ? reason.message : String(reason)}`)
  process.exitCode = 1
} finally {
  terminal.close()
  writeFileSync(LOG_FILE, `${logLines.join('\n')}\n`)
  console.log(`\nSaved to ${LOG_FILE}`)
}

async function run(): Promise<void> {
  const headerPath = findPmdgHeader()
  const header = parsePmdgHeader(readFileSync(headerPath, 'latin1'))
  say(`PMDG header: ${headerPath}`)
  say(`XPDR_ModeSel is byte ${header.data.layout.fields.get('XPDR_ModeSel')?.offset} of ${header.data.layout.size}`)

  let isConnected = true
  const link = await connectToSim({
    header,
    applicationName: '737 Radio Panel test',
    onProblem: (message) => say(`  !  ${message}`),
    onDisconnect: () => {
      isConnected = false
      stop('The sim closed the connection')
    },
  }).catch((error: Error) => {
    throw new Error(`Could not connect to the sim. Is MSFS running with a flight loaded? (${error.message})`)
  })

  try {
    const context: TestContext = {
      link,
      header,
      signal: abortController.signal,
      report,
      say,
      ask: options['no-questions'] ? async () => '' : askInTerminal,
      timeouts: DEFAULT_TIMEOUTS,
    }

    await waitFor(context, () => link.aircraftPath() !== undefined && link.read('onGround') !== undefined, 5000)
    say(`Aircraft: ${link.aircraftPath() ?? 'unknown'}`)
    if (!/PMDG 737/i.test(link.aircraftPath() ?? '')) throw new Error('Load the PMDG 737 first')
    if (!options['read-only'] && !link.read('onGround')) throw new Error('Only run this parked on the ground')
    if (sections.has('transponder')) {
      const pmdgDataArrived = await waitFor(context, () => link.readPmdg('XPDR_ModeSel') !== undefined, 5000)
      if (pmdgDataArrived === undefined) {
        say('No data from PMDG. Check EnableDataBroadcast=1 in 737_Options.ini. "--only vhf --only nav" runs without it.')
      }
    }

    // Each variable arrives in its own message, so give the whole set time to turn up.
    await waitFor(context, () => canTakeSnapshot(link), 5000)
    const snapshot = takeSnapshot(link, sections)
    say('\nOriginal values')
    for (const line of describeSnapshot(snapshot)) say(`  ${line}`)

    if (options['read-only']) {
      say(`\nMode knob animation: ${link.read('modeKnobAnimation') ?? 'unknown'}`)
      say(`Control area free: ${link.isControlAreaFree() ? 'yes' : 'no'}`)
      say('Read-only, so nothing was changed.')
      return
    }

    say('\nThis changes the squawk, transponder mode and active frequencies, then puts them back.')
    if (!options['no-questions']) {
      await askInTerminal('Check that vPilot is disconnected and the panels are powered, then press Enter. Ctrl+C stops. ')
    }

    try {
      if (sections.has('transponder')) {
        await testTransponderMode(context)
        await testSquawk(context)
        await testIdent(context)
      }
      if (sections.has('vhf')) for (const radio of RADIOS.vhf) await testVhf(context, radio)
      if (sections.has('nav')) for (const radio of RADIOS.nav) await testNav(context, radio)
    } finally {
      if (isConnected) {
        // The restore must still run after Ctrl+C, so it gets a signal of its own.
        const allRestored = await restore({ ...context, signal: new AbortController().signal }, snapshot)
        if (!allRestored) say('\nNot everything went back. Set the values listed under "Original values" by hand.')
      } else {
        say('\nThe sim has gone, so nothing was restored.')
      }
    }

    const count = (status: CheckResult['status']) => results.filter((result) => result.status === status).length
    say(`\n${count('pass')} passed, ${count('fail')} failed, ${count('info')} for you to judge`)
    for (const result of results) if (result.status === 'fail') say(`  FAIL  ${result.check}: ${result.actual}`)
  } finally {
    link.close()
  }
}

function canTakeSnapshot(link: SimLink): boolean {
  try {
    takeSnapshot(link, sections)
    return true
  } catch {
    return false
  }
}
