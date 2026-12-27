import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import type { Command, SimStatus } from '../src/core/panel.ts'
import { LicensedSim } from '../src/sim/licensedSim.ts'
import { findLicence } from '../src/sim/openLicence.ts'

function createWorld({ isAccepted = false, canOpen = true, canSave = true, canLoad = true } = {}) {
  const world = {
    canOpen,
    startCount: 0,
    openCount: 0,
    isSaved: false,
    commands: [] as Command[],
    statuses: [] as SimStatus[],
  }
  const licensedSim = new LicensedSim({
    sim: { start: () => world.startCount++, send: (command) => world.commands.push(command) },
    store: {
      isAccepted: async () => {
        if (!canLoad) throw new Error('no settings')
        return isAccepted
      },
      accept: async () => {
        if (!canSave) throw new Error('no settings')
        world.isSaved = true
      },
    },
    openLicence: async () => {
      if (!world.canOpen) throw new Error('no file')
      world.openCount++
    },
    onStatus: (status) => world.statuses.push(status),
    log: () => {},
  })
  const send = async (command: Command) => {
    licensedSim.send(command)
    await nextTurn()
  }
  const start = async () => {
    licensedSim.start()
    await nextTurn()
  }
  return { world, send, start }
}

test('nothing reaches the sim until the licence has been opened and then accepted', async () => {
  const { world, send, start } = createWorld()
  await start()
  await send({ type: 'ident' })
  await send({ type: 'acceptLicence' })
  assert.deepEqual([world.startCount, world.commands, world.statuses], [0, [], ['licenceUnread']])

  await send({ type: 'openLicence' })
  await send({ type: 'swap', radio: 'vhf1' })
  assert.deepEqual([world.startCount, world.commands, world.isSaved], [0, [], false])

  await send({ type: 'acceptLicence' })
  await send({ type: 'ident' })
  assert.deepEqual([world.startCount, world.commands, world.isSaved], [1, [{ type: 'ident' }], true])
  assert.deepEqual(world.statuses, ['licenceUnread', 'licenceOpened', 'noSim'])
})

test('does not ask again once accepted', async () => {
  const { world, start } = createWorld({ isAccepted: true })
  await start()
  assert.deepEqual([world.startCount, world.statuses], [1, []])
})

test('cannot be accepted while the licence is missing, and recovers once it is there', async () => {
  const { world, send, start } = createWorld({ canOpen: false })
  await start()
  await send({ type: 'openLicence' })
  await send({ type: 'acceptLicence' })
  assert.equal(world.startCount, 0)
  assert.equal(world.statuses.at(-1), 'licenceMissing')
  world.canOpen = true
  await send({ type: 'openLicence' })
  await send({ type: 'acceptLicence' })
  assert.equal(world.startCount, 1)
})

test('asks when the settings cannot be read, and still starts when they cannot be saved', async () => {
  const { world, send, start } = createWorld({ canLoad: false, canSave: false })
  await start()
  assert.deepEqual(world.statuses, ['licenceUnread'])
  await send({ type: 'openLicence' })
  await send({ type: 'acceptLicence' })
  assert.equal(world.startCount, 1)
})

test('finds the SDK manual next to the header', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'sdk-'))
  try {
    writeFileSync(path.join(folder, 'PMDG_NG3_SDK.h'), '')
    assert.throws(() => findLicence(folder), /No SDK manual/)
    writeFileSync(path.join(folder, 'PMDG_737_MSFS_SDK.pdf'), '')
    assert.equal(path.basename(findLicence(folder)), 'PMDG_737_MSFS_SDK.pdf')
  } finally {
    rmSync(folder, { recursive: true })
  }
})
