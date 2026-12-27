import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { type WebSocket, WebSocketServer } from 'ws'
import { LONG_PRESS_MS } from '../src/core/pressTimer.ts'
import { PLUGIN_ID } from '../src/streamDeck/pluginId.ts'

/** Runs the plugin as its own process and plays the part of the Stream Deck app, using its WebSocket messages. */

const root = path.resolve(import.meta.dirname, '..')
const pluginFolder = path.join(root, `${PLUGIN_ID}.sdPlugin`)
const manifest = JSON.parse(readFileSync(path.join(pluginFolder, 'manifest.json'), 'utf8')) as {
  Actions: { UUID: string; Controllers: string[] }[]
}

const drawings = new Map<string, string>()
let server: WebSocketServer
let plugin: ChildProcess
let socket: WebSocket
let savedSettings: { licenceAcceptedAt?: string } | undefined

before(async () => {
  server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await once(server, 'listening')
  const info = {
    application: { font: '', language: 'en', platform: 'windows', platformVersion: '11', version: '8.0.0' },
    colors: {},
    devicePixelRatio: 2,
    devices: [{ id: 'device', name: 'Stream Deck +', size: { columns: 4, rows: 2 }, type: 7 }],
    plugin: { uuid: PLUGIN_ID, version: '0.1.0.0' },
  }
  const { port } = server.address() as AddressInfo
  const pluginArguments = ['-port', String(port), '-pluginUUID', PLUGIN_ID, '-registerEvent', 'registerPlugin']
  plugin = spawn(process.execPath, [path.join(root, 'test/pluginWithFakeSim.ts'), ...pluginArguments, '-info', JSON.stringify(info)], {
    cwd: pluginFolder,
    stdio: 'inherit',
  })
  ;[socket] = (await once(server, 'connection')) as [WebSocket]
  socket.on('message', (rawMessage) => {
    const { event, context, payload, id } = JSON.parse(String(rawMessage))
    if (event === 'getGlobalSettings') {
      socket.send(JSON.stringify({ event: 'didReceiveGlobalSettings', id, payload: { settings: {} } }))
    }
    if (event === 'setGlobalSettings') savedSettings = payload
    const image: string | undefined = event === 'setFeedback' ? payload.slice : event === 'setImage' ? payload.image : undefined
    if (image !== undefined) drawings.set(context, Buffer.from(image.split(',')[1]!, 'base64').toString())
  })
  await once(socket, 'message')

  for (const { UUID, Controllers } of manifest.Actions) {
    if (Controllers.includes('Keypad')) sendEvent('willAppear', UUID)
    else for (const column of [0, 1, 2, 3]) sendEvent('willAppear', UUID, column)
  }
})

after(() => {
  plugin.kill()
  server.close()
})

function sendEvent(event: string, action: string, column = 0, payload: object = {}): void {
  const isDial = action.endsWith('.dial')
  const message = {
    event,
    action,
    context: isDial ? `dial${column}` : action.slice(PLUGIN_ID.length + 1),
    device: 'device',
    payload: {
      controller: isDial ? 'Encoder' : 'Keypad',
      coordinates: { column, row: 0 },
      settings: {},
      resources: {},
      isInMultiAction: false,
      ...payload,
    },
  }
  socket.send(JSON.stringify(message))
}

const keyDown = (name: string) => sendEvent('keyDown', `${PLUGIN_ID}.${name}`)
const keyUp = (name: string) => sendEvent('keyUp', `${PLUGIN_ID}.${name}`)
const turnDial = (column: number, ticks: number) => sendEvent('dialRotate', `${PLUGIN_ID}.dial`, column, { ticks, pressed: false })

const textOf = (context: string) => [...(drawings.get(context) ?? '').matchAll(/>([^<]+)<\/text>/g)].map(([, text]) => text)
const strip = () => [0, 1, 2, 3].map((column) => textOf(`dial${column}`).at(-1)).join(' ')

async function expectSoon(read: () => string, expected: string): Promise<void> {
  const deadline = Date.now() + 2000
  while (read() !== expected && Date.now() < deadline) await delay(10)
  assert.equal(read(), expected)
}

test('every action in the manifest draws itself when it appears', async () => {
  await expectSoon(() => String(drawings.size), String(manifest.Actions.length + 3))
})

test('the first run asks for PMDG\'s licence to be read and accepted', async () => {
  await expectSoon(() => textOf('dial3')[0] ?? '', 'FIRST USE')
  sendEvent('dialDown', `${PLUGIN_ID}.dial`, 0)
  await expectSoon(() => textOf('dial3')[0] ?? '', 'I ACCEPT')
  assert.equal(savedSettings, undefined)
  sendEvent('dialDown', `${PLUGIN_ID}.dial`, 3)
  await expectSoon(strip, '124. 880 121. 350')
  await expectSoon(() => typeof savedSettings?.licenceAcceptedAt, 'string')
})

test('selecting, tuning and swapping reach the strip', async () => {
  keyDown('nav1')
  await expectSoon(strip, '113. 90 110. 50')
  turnDial(0, 2)
  await expectSoon(strip, '115. 90 110. 50')
  sendEvent('dialDown', `${PLUGIN_ID}.dial`, 3)
  await expectSoon(strip, '110. 50 115. 90')
})

test('the squawk shows on the strip and on its key', async () => {
  keyDown('squawk')
  await expectSoon(strip, '1 2 3 4')
  turnDial(2, -4)
  await expectSoon(strip, '1 2 7 4')
  await expectSoon(() => textOf('squawk').join(' '), 'SQUAWK 1274')
})

test('Mode tells a short press from a long one', async () => {
  keyDown('mode')
  keyUp('mode')
  await expectSoon(() => textOf('mode').join(' '), 'MODE ALT OFF')
  keyDown('mode')
  await delay(LONG_PRESS_MS / 2)
  assert.equal(textOf('mode').join(' '), 'MODE ALT OFF')
  await expectSoon(() => textOf('mode').join(' '), 'MODE STBY')
  keyUp('mode')
})

test('IDENT lights up', async () => {
  keyDown('ident')
  await expectSoon(() => textOf('ident').join(' '), 'IDENT ON')
})
