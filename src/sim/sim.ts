import type { Command, Reading, SimStatus } from '../core/panel.ts'

export interface Sim {
  start(): void
  send(command: Command): void
}

export interface SimCallbacks {
  onReading: (reading: Reading) => void
  /** Earlier readings no longer apply once this is anything but "ready". */
  onStatus: (status: SimStatus) => void
}
