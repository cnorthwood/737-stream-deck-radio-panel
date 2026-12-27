import type { PmdgHeader } from './pmdgHeader.ts'

export const SIM_VARIABLES = {
  vhf1Active: { name: 'COM ACTIVE FREQUENCY:1', unit: 'Hz' },
  vhf1Standby: { name: 'COM STANDBY FREQUENCY:1', unit: 'Hz' },
  vhf2Active: { name: 'COM ACTIVE FREQUENCY:2', unit: 'Hz' },
  vhf2Standby: { name: 'COM STANDBY FREQUENCY:2', unit: 'Hz' },
  nav1Active: { name: 'NAV ACTIVE FREQUENCY:1', unit: 'Hz' },
  nav1Standby: { name: 'NAV STANDBY FREQUENCY:1', unit: 'Hz' },
  nav2Active: { name: 'NAV ACTIVE FREQUENCY:2', unit: 'Hz' },
  nav2Standby: { name: 'NAV STANDBY FREQUENCY:2', unit: 'Hz' },
  squawkBco16: { name: 'TRANSPONDER CODE:1', unit: 'Bco16' },
  identActive: { name: 'TRANSPONDER IDENT:1', unit: 'Bool' },
  onGround: { name: 'SIM ON GROUND', unit: 'Bool' },
  modeKnobAnimation: { name: 'L:switch_800_73X', unit: 'number' },
} as const

export type SimVariable = keyof typeof SIM_VARIABLES

export interface SimLink {
  /** The header this connection was set up with, for PMDG's event IDs. */
  readonly header: PmdgHeader
  /** Latest value the sim has sent, or undefined if it has not sent one. */
  read(variable: SimVariable): number | undefined
  /** Path of the loaded aircraft's file. Its title is only the variant name and does not mention PMDG. */
  aircraftPath(): string | undefined
  /** The sim only sends the path when asked. */
  refreshAircraftPath(): void
  /** Latest value from PMDG's data area, or undefined if PMDG has not sent it. */
  readPmdg(fieldName: string): number | undefined
  /** Asks for PMDG's data area once more, to tell a stale subscription from a stale area. */
  refreshPmdg(): void
  /** Sends a named sim event, or a PMDG event as `#<event id>`. Success is only visible by reading back. */
  sendEvent(eventName: string, parameter?: number): void
  /** PMDG handles one command at a time and zeroes the area when it is ready for the next. */
  isControlAreaFree(): boolean
  writeControlArea(eventId: number, parameter: number): void
  close(): void
}
