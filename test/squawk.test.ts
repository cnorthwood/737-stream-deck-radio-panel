import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bco16ToSquawk, squawkToBco16 } from '../src/sim/squawk.ts'

test('packs one squawk digit per hex digit', () => {
  assert.equal(squawkToBco16('1234'), 0x1234)
  assert.equal(squawkToBco16('0017'), 0x17)
})

test('keeps leading zeros when unpacking', () => {
  assert.equal(bco16ToSquawk(0x17), '0017')
})

test('rejects digits above 7', () => {
  assert.throws(() => squawkToBco16('1280'))
  assert.equal(bco16ToSquawk(0x1280), undefined)
})
