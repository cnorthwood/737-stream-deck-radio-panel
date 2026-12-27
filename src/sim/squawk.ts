/** SimConnect packs a squawk as BCO16: one hex digit per squawk digit, so 1234 is 0x1234. */
export function squawkToBco16(squawk: string): number {
  if (!/^[0-7]{4}$/.test(squawk)) throw new Error(`"${squawk}" is not a squawk code`)
  return Number.parseInt(squawk, 16)
}

export function bco16ToSquawk(value: number): string | undefined {
  const digits = value.toString(16).padStart(4, '0')
  return /^[0-7]{4}$/.test(digits) ? digits : undefined
}
