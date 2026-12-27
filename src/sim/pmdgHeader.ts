import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const HEADER_FILE_NAME = 'PMDG_NG3_SDK.h'

const TYPE_SIZES: Record<string, number> = {
  bool: 1,
  char: 1,
  'unsigned char': 1,
  short: 2,
  'unsigned short': 2,
  int: 4,
  'unsigned int': 4,
  float: 4,
}

export interface StructField {
  type: string
  offset: number
  elementSize: number
  elementCount: number
}

export interface StructLayout {
  size: number
  fields: Map<string, StructField>
}

export interface PmdgHeader {
  data: { name: string; id: number; definitionId: number; layout: StructLayout }
  control: { name: string; id: number; definitionId: number }
  events: { transponderMode: number; ident: number }
  mouse: { leftSingle: number; leftRelease: number; wheelUp: number; wheelDown: number }
}

export function parsePmdgHeader(headerText: string): PmdgHeader {
  const source = headerText.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
  const definitions = new Map<string, string>()
  for (const [, name, value] of source.matchAll(/^[ \t]*#define[ \t]+(\w+)[ \t]+(.+?)[ \t]*$/gm)) {
    definitions.set(name!, value!)
  }

  return {
    data: {
      name: resolveString(definitions, 'PMDG_NG3_DATA_NAME'),
      id: resolveNumber(definitions, 'PMDG_NG3_DATA_ID'),
      definitionId: resolveNumber(definitions, 'PMDG_NG3_DATA_DEFINITION'),
      layout: parseStructLayout(source, 'PMDG_NG3_Data'),
    },
    control: {
      name: resolveString(definitions, 'PMDG_NG3_CONTROL_NAME'),
      id: resolveNumber(definitions, 'PMDG_NG3_CONTROL_ID'),
      definitionId: resolveNumber(definitions, 'PMDG_NG3_CONTROL_DEFINITION'),
    },
    events: {
      transponderMode: resolveNumber(definitions, 'EVT_TCAS_MODE'),
      ident: resolveNumber(definitions, 'EVT_TCAS_IDENT'),
    },
    mouse: {
      leftSingle: resolveNumber(definitions, 'MOUSE_FLAG_LEFTSINGLE'),
      leftRelease: resolveNumber(definitions, 'MOUSE_FLAG_LEFTRELEASE'),
      wheelUp: resolveNumber(definitions, 'MOUSE_FLAG_WHEEL_UP'),
      wheelDown: resolveNumber(definitions, 'MOUSE_FLAG_WHEEL_DOWN'),
    },
  }
}

/**
 * The sim hands over the struct as raw bytes, laid out as PMDG's C++ compiler placed them.
 * Each value starts at a multiple of its own size, and the total is rounded up to the largest one.
 */
export function parseStructLayout(source: string, structName: string): StructLayout {
  const body = new RegExp(`struct\\s+${structName}\\s*\\{([^}]*)\\}`).exec(source)?.[1]
  if (body === undefined) throw new Error(`struct ${structName} is not in the PMDG header`)

  const fields = new Map<string, StructField>()
  let nextOffset = 0
  let largestAlignment = 1

  for (const rawDeclaration of body.split(';')) {
    const declaration = rawDeclaration.trim().replace(/\s+/g, ' ')
    if (declaration === '') continue

    const [, type, names] = /^((?:unsigned )?\w+) (.+)$/.exec(declaration) ?? []
    const elementSize = type === undefined ? undefined : TYPE_SIZES[type]
    // Guessing past an unknown field would silently shift every offset after it.
    if (type === undefined || names === undefined || elementSize === undefined) {
      throw new Error(`Cannot work out the size of "${declaration}" in struct ${structName}`)
    }
    largestAlignment = Math.max(largestAlignment, elementSize)

    for (const nameWithDimensions of names.split(',')) {
      const [, name, dimensions] = /^(\w+)((?:\s*\[\s*\d+\s*\])*)$/.exec(nameWithDimensions.trim()) ?? []
      if (name === undefined || dimensions === undefined) {
        throw new Error(`Cannot parse "${declaration}" in struct ${structName}`)
      }
      const elementCount = [...dimensions.matchAll(/\d+/g)].reduce((total, [length]) => total * Number(length), 1)
      const offset = roundUp(nextOffset, elementSize)
      fields.set(name, { type, offset, elementSize, elementCount })
      nextOffset = offset + elementSize * elementCount
    }
  }

  return { size: roundUp(nextOffset, largestAlignment), fields }
}

export function readIntegerField(layout: StructLayout, bytes: Buffer, fieldName: string): number {
  const field = layout.fields.get(fieldName)
  if (field === undefined) throw new Error(`${fieldName} is not in the PMDG header`)
  if (field.type === 'float') throw new Error(`${fieldName} is not an integer`)
  return field.type === 'short' || field.type === 'int'
    ? bytes.readIntLE(field.offset, field.elementSize)
    : bytes.readUIntLE(field.offset, field.elementSize)
}

export function loadPmdgHeader(): PmdgHeader {
  return parsePmdgHeader(readFileSync(findPmdgHeader(), 'latin1'))
}

export function findPmdgHeader(): string {
  const override = process.env.PMDG_SDK_HEADER
  if (override) return override

  const searchedFolders: string[] = []
  for (const packagesFolder of installedPackagesFolders()) {
    for (const communityFolderName of ['Community', 'Community2024']) {
      const communityFolder = path.join(packagesFolder, communityFolderName)
      if (!existsSync(communityFolder)) continue
      searchedFolders.push(communityFolder)
      for (const packageName of readdirSync(communityFolder)) {
        const headerPath = path.join(communityFolder, packageName, 'Documentation', 'SDK', HEADER_FILE_NAME)
        if (packageName.startsWith('pmdg-aircraft-73') && existsSync(headerPath)) return headerPath
      }
    }
  }
  throw new Error(
    `Could not find ${HEADER_FILE_NAME}. Searched: ${searchedFolders.join(', ') || 'no MSFS 2024 folders found'}. ` +
      'Set PMDG_SDK_HEADER to its full path.',
  )
}

function installedPackagesFolders(): string[] {
  const roamingFolder = process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming')
  const localFolder = process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local')
  const steamConfig = path.join(roamingFolder, 'Microsoft Flight Simulator 2024', 'UserCfg.opt')
  const storeConfig = path.join(localFolder, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt')

  return [steamConfig, storeConfig]
    .filter((configPath) => existsSync(configPath))
    .map((configPath) => /^\s*InstalledPackagesPath\s+"([^"]+)"/m.exec(readFileSync(configPath, 'utf8'))?.[1])
    .filter((folder) => folder !== undefined)
}

function resolveString(definitions: Map<string, string>, name: string): string {
  const text = /^"(.*)"$/.exec(definitions.get(name) ?? '')?.[1]
  if (text === undefined) throw new Error(`${name} is not a string in the PMDG header`)
  return text
}

function resolveNumber(definitions: Map<string, string>, name: string): number {
  const expression = definitions.get(name)
  if (expression === undefined) throw new Error(`${name} is not in the PMDG header`)

  const terms = expression.replace(/[()]/g, '').split('+')
  return terms.reduce((total, rawTerm) => {
    const term = rawTerm.trim()
    if (/^(0x[\da-f]+|\d+)$/i.test(term)) return total + Number(term)
    if (/^[a-z_]\w*$/i.test(term)) return total + resolveNumber(definitions, term)
    throw new Error(`Cannot evaluate ${name} = ${expression}`)
  }, 0)
}

function roundUp(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple
}
