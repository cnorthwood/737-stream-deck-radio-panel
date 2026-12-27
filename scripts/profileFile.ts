import { readFileSync } from 'node:fs'
import { TextReader, TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'

/** An exported profile is a zip file. Its top manifest names the exact Stream Deck that it came from. */
interface ProfileManifest {
  Device?: { Model: string; UUID: string }
}

export async function readDeviceIds(profilePath: string): Promise<string[]> {
  const deviceIds: string[] = []
  await copyProfile(profilePath, (manifest) => {
    if (manifest.Device) deviceIds.push(manifest.Device.UUID)
  })
  return deviceIds
}

export function withoutDeviceIds(profilePath: string): Promise<Uint8Array> {
  return copyProfile(profilePath, (manifest) => {
    if (manifest.Device) manifest.Device.UUID = ''
  })
}

async function copyProfile(profilePath: string, visitManifest: (manifest: ProfileManifest) => void): Promise<Uint8Array> {
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(readFileSync(profilePath))))
  const writer = new ZipWriter(new Uint8ArrayWriter())
  for (const entry of await reader.getEntries()) {
    if (entry.directory) {
      await writer.add(entry.filename, undefined, { directory: true })
    } else if (entry.filename.endsWith('manifest.json')) {
      const manifest = JSON.parse(await entry.getData(new TextWriter())) as ProfileManifest
      visitManifest(manifest)
      await writer.add(entry.filename, new TextReader(JSON.stringify(manifest)))
    } else {
      await writer.add(entry.filename, new Uint8ArrayReader(await entry.getData(new Uint8ArrayWriter())))
    }
  }
  await reader.close()
  return writer.close()
}
