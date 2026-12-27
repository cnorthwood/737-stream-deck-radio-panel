/** Positions of the cockpit knob, numbered as PMDG numbers them. */
export const TransponderMode = {
  Standby: 0,
  AltitudeReportingOff: 1,
  Transponder: 2,
  TrafficAdvisoryOnly: 3,
  TrafficAndResolutionAdvisory: 4,
} as const

export type TransponderMode = (typeof TransponderMode)[keyof typeof TransponderMode]

export function isTransponderMode(value: number): value is TransponderMode {
  return Object.values(TransponderMode).some((mode) => mode === value)
}

export function modeAfterShortPress(mode: TransponderMode): TransponderMode {
  return mode === TransponderMode.Standby || mode === TransponderMode.TrafficAndResolutionAdvisory
    ? TransponderMode.AltitudeReportingOff
    : TransponderMode.TrafficAndResolutionAdvisory
}
