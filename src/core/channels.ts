/** Frequencies are channel names in whole kHz: 124.885 is 124885. */

export type Band = 'vhf' | 'nav'

const KHZ_PER_MHZ = 1000
const VHF_ENDINGS = [0, 5, 10, 15, 25, 30, 35, 40, 50, 55, 60, 65, 75, 80, 85, 90]

const BANDS: Record<Band, { megahertz: number[]; kilohertz: number[]; fastKilohertz: number[] }> = {
  vhf: {
    megahertz: range(118, 136),
    kilohertz: range(0, 9).flatMap((hundreds) => VHF_ENDINGS.map((ending) => hundreds * 100 + ending)),
    fastKilohertz: range(0, 39).map((step) => step * 25),
  },
  nav: {
    megahertz: range(108, 117),
    kilohertz: range(0, 19).map((step) => step * 50),
    // Only 20 channels in each MHz, so there is nothing to speed up.
    fastKilohertz: range(0, 19).map((step) => step * 50),
  },
}

export function stepMegahertz(band: Band, frequencyKhz: number, clicks: number): number {
  const { megahertz, kilohertz } = splitFrequency(frequencyKhz)
  return stepThrough(BANDS[band].megahertz, megahertz, clicks) * KHZ_PER_MHZ + kilohertz
}

/** Wraps within the same MHz, because MHz has a dial of its own. */
export function stepKilohertz(band: Band, frequencyKhz: number, clicks: number, isFast: boolean): number {
  const { megahertz, kilohertz } = splitFrequency(frequencyKhz)
  const channels = isFast ? BANDS[band].fastKilohertz : BANDS[band].kilohertz
  return megahertz * KHZ_PER_MHZ + stepThrough(channels, kilohertz, clicks)
}

export function splitFrequency(frequencyKhz: number): { megahertz: number; kilohertz: number } {
  return { megahertz: Math.floor(frequencyKhz / KHZ_PER_MHZ), kilohertz: frequencyKhz % KHZ_PER_MHZ }
}

/** A value between two channels moves to the nearest one in the direction of the turn. */
function stepThrough(channels: number[], current: number, clicks: number): number {
  if (clicks === 0) return current
  const nextAbove = channels.findIndex((channel) => channel > current)
  const firstIndex =
    clicks > 0
      ? nextAbove === -1 ? channels.length : nextAbove
      : channels.findLastIndex((channel) => channel < current)
  const index = clicks > 0 ? firstIndex + clicks - 1 : firstIndex + clicks + 1
  return channels[wrap(index, channels.length)]!
}

export function wrap(value: number, count: number): number {
  return ((value % count) + count) % count
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
}
