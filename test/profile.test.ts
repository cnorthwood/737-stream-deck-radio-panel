import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { readDeviceIds } from '../scripts/profileFile.ts'
import { PLUGIN_ID } from '../src/streamDeck/pluginId.ts'

const pluginFolder = path.resolve(import.meta.dirname, '..', `${PLUGIN_ID}.sdPlugin`)

test('bundled profiles do not identify the Stream Deck they were exported from', async () => {
  const { Profiles } = JSON.parse(readFileSync(path.join(pluginFolder, 'manifest.json'), 'utf8')) as {
    Profiles: { Name: string }[]
  }
  assert.ok(Profiles.length > 0)
  for (const { Name } of Profiles) {
    const deviceIds = await readDeviceIds(path.join(pluginFolder, `${Name}.streamDeckProfile`))
    assert.deepEqual(deviceIds, [''], 'Run "npm run clean-profile" after exporting a profile')
  }
})
