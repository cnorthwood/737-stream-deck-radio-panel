import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePmdgHeader, parseStructLayout, readIntegerField } from '../src/sim/pmdgHeader.ts'
import { FAKE_HEADER } from './fakeHeader.ts'

test('reads names, IDs, flags and events defined relative to another value', () => {
  const header = parsePmdgHeader(FAKE_HEADER)
  assert.equal(header.data.name, 'Fake_Data')
  assert.equal(header.control.definitionId, 0x13)
  assert.equal(header.events.transponderMode, 69637)
  assert.equal(header.mouse.wheelDown, 0x2000)
})

test('places fields using C alignment', () => {
  const { layout } = parsePmdgHeader(FAKE_HEADER).data
  const offsets = Object.fromEntries([...layout.fields].map(([name, field]) => [name, field.offset]))
  assert.deepEqual(offsets, {
    FirstFlag: 0,
    Counters: 4,
    Pair: 16,
    Single: 18,
    XPDR_ModeSel: 19,
    AircraftModel: 20,
    Name: 22,
    Signed: 32,
  })
  assert.equal(layout.size, 36)
})

test('reads signed and unsigned integers from the raw bytes', () => {
  const { layout } = parsePmdgHeader(FAKE_HEADER).data
  const bytes = Buffer.alloc(layout.size)
  bytes.writeUInt16LE(65000, 20)
  bytes.writeInt16LE(-5, 32)
  assert.equal(readIntegerField(layout, bytes, 'AircraftModel'), 65000)
  assert.equal(readIntegerField(layout, bytes, 'Signed'), -5)
})

test('refuses an unknown type instead of guessing its size', () => {
  assert.throws(() => parseStructLayout('struct Example { bool first; Mystery second; };', 'Example'), /Mystery second/)
})

test('says which definition is missing', () => {
  assert.throws(() => parsePmdgHeader(FAKE_HEADER.replace('EVT_TCAS_MODE', 'EVT_RENAMED')), /EVT_TCAS_MODE/)
})
