import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { findPmdgHeader } from './pmdgHeader.ts'

/** PMDG keeps its licence at the end of the SDK manual, next to the header. Theirs is opened, so we need no copy. */
export function findLicence(sdkFolder: string): string {
  const fileName = readdirSync(sdkFolder).find((name) => /SDK.*\.pdf$/i.test(name))
  if (fileName === undefined) throw new Error(`No SDK manual in ${sdkFolder}`)
  return path.join(sdkFolder, fileName)
}

export async function openLicence(): Promise<void> {
  const licencePath = findLicence(path.dirname(findPmdgHeader()))
  const explorer = spawn('explorer.exe', [licencePath], { detached: true, stdio: 'ignore' })
  explorer.unref()
  // Explorer's exit code is no use: it is 1 even when the file opens.
  await once(explorer, 'spawn')
}
