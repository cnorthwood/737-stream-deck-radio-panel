import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stepKilohertz, stepMegahertz } from '../src/core/channels.ts'

test('VHF kHz visits every valid channel name once, then wraps within the same MHz', () => {
  const visited: number[] = []
  let frequencyKhz = 124_000
  do {
    visited.push(frequencyKhz)
    frequencyKhz = stepKilohertz('vhf', frequencyKhz, 1, false)
  } while (frequencyKhz !== 124_000)

  assert.equal(visited.length, 160)
  assert.deepEqual(visited.slice(0, 17).map((channel) => channel - 124_000), [
    0, 5, 10, 15, 25, 30, 35, 40, 50, 55, 60, 65, 75, 80, 85, 90, 100,
  ])
  assert.equal(visited.at(-1), 124_990)
})

test('turning back undoes turning forwards', () => {
  for (const start of [124_000, 124_015, 124_885, 124_990]) {
    for (const clicks of [1, 7, 159]) {
      assert.equal(stepKilohertz('vhf', stepKilohertz('vhf', start, clicks, false), -clicks, false), start)
    }
  }
})

test('fast VHF turns land on 25 kHz steps, starting from the nearest one ahead', () => {
  assert.equal(stepKilohertz('vhf', 124_885, 1, true), 124_900)
  assert.equal(stepKilohertz('vhf', 124_885, -1, true), 124_875)
  assert.equal(stepKilohertz('vhf', 124_975, 1, true), 124_000)
})

test('a frequency between channels moves to the next valid one in either direction', () => {
  assert.equal(stepKilohertz('vhf', 124_883, 1, false), 124_885)
  assert.equal(stepKilohertz('vhf', 124_883, -1, false), 124_880)
})

test('MHz wraps at the edges of each band and keeps the kHz', () => {
  assert.equal(stepMegahertz('vhf', 136_990, 1), 118_990)
  assert.equal(stepMegahertz('vhf', 118_005, -1), 136_005)
  assert.equal(stepMegahertz('nav', 117_950, 1), 108_950)
  assert.equal(stepMegahertz('nav', 108_000, -2), 116_000)
})

test('NAV kHz moves in 50 kHz steps at any speed', () => {
  assert.equal(stepKilohertz('nav', 117_900, 1, false), 117_950)
  assert.equal(stepKilohertz('nav', 117_950, 1, true), 117_000)
})
