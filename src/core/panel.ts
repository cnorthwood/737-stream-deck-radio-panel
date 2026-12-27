import { type Band, splitFrequency, stepKilohertz, stepMegahertz, wrap } from './channels.ts'
import { ReconciledValue } from './reconciledValue.ts'
import { modeAfterShortPress, TransponderMode } from './transponderMode.ts'
import { TurnSpeed } from './turnSpeed.ts'

export type RadioId = 'vhf1' | 'vhf2' | 'nav1' | 'nav2'
export type Selection = RadioId | 'squawk'

const RADIO_BANDS: Record<RadioId, Band> = { vhf1: 'vhf', vhf2: 'vhf', nav1: 'nav', nav2: 'nav' }

/** What the panel asks the sim to do. */
export type Command =
  | { type: 'setStandby'; radio: RadioId; frequencyKhz: number }
  | { type: 'swap'; radio: RadioId }
  | { type: 'setSquawk'; squawk: string }
  | { type: 'setMode'; mode: TransponderMode }
  | { type: 'ident' }
  | { type: 'openLicence' }
  | { type: 'acceptLicence' }

/** What the sim tells the panel. */
export type Reading =
  | { type: 'standby' | 'active'; radio: RadioId; frequencyKhz: number }
  | { type: 'squawk'; squawk: string }
  | { type: 'mode'; mode: TransponderMode }
  | { type: 'ident'; isActive: boolean }

/** PMDG's licence has to be opened and accepted once, before anything else happens. */
export type LicenceStatus = 'licenceUnread' | 'licenceMissing' | 'licenceOpened'
export type SimStatus = LicenceStatus | 'noSim' | 'otherAircraft' | 'ready'

/** Something the user asked for that did not happen in the aircraft. */
export type Refusal =
  | { type: 'standby' | 'active'; radio: RadioId }
  | { type: 'squawk' }
  | { type: 'mode' }
  | { type: 'ident' }

const STATUS_MESSAGES = { noSim: 'WAITING FOR MSFS', otherAircraft: 'LOAD THE PMDG 737' }
const READ_LICENCE = { title: 'READ LICENCE', detail: "PMDG's, at the end of the PDF" }
const LICENCE_CHOICES: Record<LicenceStatus, [left: LicenceChoice, right: LicenceChoice]> = {
  licenceUnread: [READ_LICENCE, { title: 'FIRST USE', detail: 'Press dial 1 to read it' }],
  licenceMissing: [READ_LICENCE, { title: 'NOT FOUND', detail: 'Is the PMDG 737 installed?' }],
  licenceOpened: [READ_LICENCE, { title: 'I ACCEPT', detail: 'Private, non-commercial use only' }],
}
const IDENT_REPLY_MS = 1000

export interface LicenceChoice {
  title: string
  detail: string
}

/** `text` is undefined until the sim has sent the value. */
export type StripSlot =
  | { role: 'message'; column: number; text: string }
  /** Each choice is spread over two dials. */
  | { role: 'licence'; half: 'left' | 'right'; choice: LicenceChoice }
  | { role: 'standby' | 'active'; part: 'mhz' | 'khz'; text: string | undefined }
  | { role: 'squawk'; digitIndex: number; text: string | undefined }

interface Radio {
  band: Band
  active: ReconciledValue<number>
  standby: ReconciledValue<number>
}

export class Panel {
  #selection: Selection = 'vhf1'
  #simStatus: SimStatus = 'noSim'
  #isIdentActive = false
  #identTimer: NodeJS.Timeout | undefined
  readonly #refusalListeners = new Set<(refusal: Refusal) => void>()
  readonly #changeListeners = new Set<() => void>()
  readonly #sendCommand: (command: Command) => void
  readonly #radios: Record<RadioId, Radio>
  readonly #squawk = this.#createValue<string>({ type: 'squawk' })
  readonly #mode = this.#createValue<TransponderMode>({ type: 'mode' })
  readonly #kilohertzSpeed = new TurnSpeed()

  constructor(sendCommand: (command: Command) => void) {
    this.#sendCommand = sendCommand
    const createRadio = (radio: RadioId): Radio => ({
      band: RADIO_BANDS[radio],
      active: this.#createValue({ type: 'active', radio }),
      standby: this.#createValue({ type: 'standby', radio }),
    })
    this.#radios = {
      vhf1: createRadio('vhf1'),
      vhf2: createRadio('vhf2'),
      nav1: createRadio('nav1'),
      nav2: createRadio('nav2'),
    }
  }

  get selection(): Selection {
    return this.#selection
  }

  get squawk(): string | undefined {
    return this.#squawk.shown
  }

  get mode(): TransponderMode | undefined {
    return this.#mode.shown
  }

  get simStatus(): SimStatus {
    return this.#simStatus
  }

  get isIdentActive(): boolean {
    return this.#isIdentActive
  }

  onChange(listener: () => void): void {
    this.#changeListeners.add(listener)
  }

  onRefused(listener: (refusal: Refusal) => void): void {
    this.#refusalListeners.add(listener)
  }

  // --- Input from the user ---

  select(selection: Selection): void {
    this.#selection = selection
    this.#notify()
  }

  turnDial(column: number, clicks: number): void {
    if (this.#selection === 'squawk') this.#turnSquawkDigit(column, clicks)
    else this.#turnStandby(this.#selection, column, clicks)
  }

  pressDial(column: number): void {
    if (isLicenceStatus(this.#simStatus)) return this.#pressLicenceChoice(column)
    if (this.#selection === 'squawk') return
    const { active, standby } = this.#radios[this.#selection]
    const previousActive = active.shown
    const previousStandby = standby.shown
    if (previousActive === undefined || previousStandby === undefined) return
    active.setByUser(previousStandby)
    standby.setByUser(previousActive)
    this.#sendCommand({ type: 'swap', radio: this.#selection })
    this.#notify()
  }

  #pressLicenceChoice(column: number): void {
    if (column < 2) this.#sendCommand({ type: 'openLicence' })
    else if (this.#simStatus === 'licenceOpened') this.#sendCommand({ type: 'acceptLicence' })
  }

  shortPressMode(): void {
    if (this.#mode.shown !== undefined) this.#setMode(modeAfterShortPress(this.#mode.shown))
  }

  longPressMode(): void {
    if (this.#mode.shown !== undefined) this.#setMode(TransponderMode.Standby)
  }

  pressIdent(): void {
    if (this.#simStatus !== 'ready') return
    this.#sendCommand({ type: 'ident' })
    clearTimeout(this.#identTimer)
    this.#identTimer = setTimeout(() => {
      if (!this.#isIdentActive) this.#refuse({ type: 'ident' })
    }, IDENT_REPLY_MS)
  }

  // --- Input from the sim ---

  receive(reading: Reading): void {
    if (this.#store(reading)) this.#notify()
  }

  setSimStatus(status: SimStatus): void {
    this.#simStatus = status
    if (status !== 'ready') this.#forgetValues()
    this.#notify()
  }

  #forgetValues(): void {
    for (const { active, standby } of Object.values(this.#radios)) {
      active.clear()
      standby.clear()
    }
    this.#squawk.clear()
    this.#mode.clear()
    this.#isIdentActive = false
    clearTimeout(this.#identTimer)
  }

  #store(reading: Reading): boolean {
    switch (reading.type) {
      case 'active':
      case 'standby':
        return this.#radios[reading.radio][reading.type].setBySim(reading.frequencyKhz)
      case 'squawk':
        return this.#squawk.setBySim(reading.squawk)
      case 'mode':
        return this.#mode.setBySim(reading.mode)
      case 'ident': {
        const hasChanged = this.#isIdentActive !== reading.isActive
        this.#isIdentActive = reading.isActive
        return hasChanged
      }
    }
  }

  // --- Output ---

  /** What to show above a dial, or undefined if there is nothing there. */
  slot(column: number): StripSlot | undefined {
    if (column < 0 || column > 3) return undefined
    if (isLicenceStatus(this.#simStatus)) {
      const [left, right] = LICENCE_CHOICES[this.#simStatus]
      const half = column % 2 === 0 ? 'left' : 'right'
      return { role: 'licence', half, choice: column < 2 ? left : right }
    }
    if (this.#simStatus !== 'ready') return { role: 'message', column, text: STATUS_MESSAGES[this.#simStatus] }
    if (this.#selection === 'squawk') {
      return { role: 'squawk', digitIndex: column, text: this.#squawk.shown?.[column] }
    }

    const { band, ...frequencies } = this.#radios[this.#selection]
    const role = column < 2 ? 'standby' : 'active'
    const part = column % 2 === 0 ? 'mhz' : 'khz'
    const frequencyKhz = frequencies[role].shown
    if (frequencyKhz === undefined) return { role, part, text: undefined }

    const { megahertz, kilohertz } = splitFrequency(frequencyKhz)
    if (part === 'mhz') return { role, part, text: `${megahertz}.` }
    const decimals = String(kilohertz).padStart(3, '0')
    // The NAV panel shows two decimals, because its channels never need the third.
    return { role, part, text: band === 'nav' ? decimals.slice(0, 2) : decimals }
  }

  #turnStandby(radio: RadioId, column: number, clicks: number): void {
    const { band, standby } = this.#radios[radio]
    if (standby.shown === undefined || column < 0 || column > 1) return
    const frequencyKhz =
      column === 0
        ? stepMegahertz(band, standby.shown, clicks)
        : stepKilohertz(band, standby.shown, clicks, this.#kilohertzSpeed.isFast(clicks))
    standby.setByUser(frequencyKhz)
    this.#sendCommand({ type: 'setStandby', radio, frequencyKhz })
    this.#notify()
  }

  #turnSquawkDigit(digitIndex: number, clicks: number): void {
    const digits = this.#squawk.shown?.split('')
    const digit = digits?.[digitIndex]
    if (digits === undefined || digit === undefined) return
    digits[digitIndex] = String(wrap(Number(digit) + clicks, 8))
    const squawk = digits.join('')
    this.#squawk.setByUser(squawk)
    this.#sendCommand({ type: 'setSquawk', squawk })
    this.#notify()
  }

  #setMode(mode: TransponderMode): void {
    this.#mode.setByUser(mode)
    this.#sendCommand({ type: 'setMode', mode })
    this.#notify()
  }

  #createValue<Value>(refusal: Refusal): ReconciledValue<Value> {
    return new ReconciledValue<Value>(() => {
      this.#notify()
      this.#refuse(refusal)
    })
  }

  #refuse(refusal: Refusal): void {
    for (const listener of this.#refusalListeners) listener(refusal)
  }

  #notify(): void {
    for (const listener of this.#changeListeners) listener()
  }
}

function isLicenceStatus(status: SimStatus): status is LicenceStatus {
  return status in LICENCE_CHOICES
}
