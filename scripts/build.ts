import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import { PLUGIN_ID } from '../src/streamDeck/pluginId.ts'

// Its LGPL licence lets users swap in their own version, so it must stay out of our bundle.
const SEPARATE_PACKAGE = 'node-simconnect'

const root = path.resolve(import.meta.dirname, '..')
const outputFolder = path.join(root, `${PLUGIN_ID}.sdPlugin`, 'bin')

rmSync(path.join(outputFolder, 'node_modules'), { recursive: true, force: true })
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/plugin.ts'],
  outfile: path.join(outputFolder, 'plugin.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  sourcemap: true,
  external: [SEPARATE_PACKAGE],
  logLevel: 'info',
  metafile: true,
})
copyPackage(SEPARATE_PACKAGE)
cpSync(path.join(root, 'LICENSE'), path.join(outputFolder, 'LICENSE'))
writeFileSync(path.join(outputFolder, 'THIRD-PARTY-LICENCES.txt'), bundledLicences(Object.keys(metafile.inputs)))

/** Their licences require the notices to travel with the code, and bundling strips them. */
function bundledLicences(inputFiles: string[]): string {
  const packageNames = new Set<string>()
  for (const inputFile of inputFiles) {
    const packageName = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(inputFile)?.[1]
    if (packageName !== undefined) packageNames.add(packageName)
  }
  return [...packageNames]
    .sort()
    .map((packageName) => {
      const folder = path.join(root, 'node_modules', packageName)
      const licenceFile = readdirSync(folder).find((fileName) => /^licen[cs]e/i.test(fileName))
      if (licenceFile === undefined) throw new Error(`${packageName} has no licence file`)
      return `=== ${packageName} ===\n\n${readFileSync(path.join(folder, licenceFile), 'utf8').trim()}\n`
    })
    .join('\n')
}

function copyPackage(packageName: string): void {
  const source = path.join(root, 'node_modules', packageName)
  const destination = path.join(outputFolder, 'node_modules', packageName)
  cpSync(source, destination, { recursive: true, filter: (file) => path.relative(source, file) !== 'samples' })
  const { dependencies = {} } = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  for (const dependencyName of Object.keys(dependencies)) copyPackage(dependencyName)
}
