import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { PLUGIN_ID } from '../src/streamDeck/pluginId.ts'
import { withoutDeviceIds } from './profileFile.ts'

const profilePath = path.resolve(
  import.meta.dirname,
  '..',
  `${PLUGIN_ID}.sdPlugin`,
  'profiles',
  'PMDG 737 Radio Panel.streamDeckProfile',
)
writeFileSync(profilePath, await withoutDeviceIds(profilePath))
console.log(`Removed the Stream Deck's ID from ${profilePath}`)
