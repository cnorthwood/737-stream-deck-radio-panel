import { type KeyAction, SingletonAction, type WillAppearEvent, type WillDisappearEvent } from '@elgato/streamdeck'
import type { Panel, Refusal, Selection } from '../core/panel.ts'
import { PressTimer } from '../core/pressTimer.ts'
import { drawKey, type KeyDrawing, MODE_LABELS, toDataUrl } from './drawings.ts'
import { PLUGIN_ID } from './pluginId.ts'

/** A key that redraws itself from the panel. Stream Deck reports every copy of the key to one object. */
abstract class PanelKey extends SingletonAction {
  override readonly manifestId: string
  protected readonly panel: Panel
  readonly #lastDrawn = new Map<string, string>()

  constructor(panel: Panel, name: string, warnsAbout?: Refusal['type']) {
    super()
    this.panel = panel
    this.manifestId = `${PLUGIN_ID}.${name}`
    panel.onChange(() => {
      for (const visibleAction of this.actions) if (visibleAction.isKey()) void this.#redraw(visibleAction)
    })
    panel.onRefused(({ type }) => {
      if (type !== warnsAbout) return
      for (const visibleAction of this.actions) if (visibleAction.isKey()) void visibleAction.showAlert()
    })
  }

  protected abstract drawing(): KeyDrawing

  override onWillAppear({ action }: WillAppearEvent): Promise<void> | void {
    if (action.isKey()) return this.#redraw(action)
  }

  override onWillDisappear({ action }: WillDisappearEvent): void {
    this.#lastDrawn.delete(action.id)
  }

  // The SDK does not export the type that KeyAction takes, and none of these keys has settings.
  async #redraw(key: Pick<KeyAction<{}>, 'id' | 'setImage'>): Promise<void> {
    const image = toDataUrl(drawKey(this.drawing()))
    if (this.#lastDrawn.get(key.id) === image) return
    this.#lastDrawn.set(key.id, image)
    await key.setImage(image)
  }
}

export class RadioKey extends PanelKey {
  readonly #selection: Selection
  readonly #lines: [string, string]

  constructor(panel: Panel, selection: Selection, lines: [string, string]) {
    super(panel, selection)
    this.#selection = selection
    this.#lines = lines
  }

  protected override drawing(): KeyDrawing {
    return { lines: this.#lines, isLit: this.panel.selection === this.#selection }
  }

  override onKeyDown(): void {
    this.panel.select(this.#selection)
  }
}

export class SquawkKey extends PanelKey {
  constructor(panel: Panel) {
    super(panel, 'squawk')
  }

  protected override drawing(): KeyDrawing {
    return { caption: 'SQUAWK', lines: [this.panel.squawk ?? '----'], isLit: this.panel.selection === 'squawk' }
  }

  override onKeyDown(): void {
    this.panel.select('squawk')
  }
}

export class ModeKey extends PanelKey {
  readonly #press: PressTimer

  constructor(panel: Panel) {
    super(panel, 'mode', 'mode')
    this.#press = new PressTimer(
      () => panel.shortPressMode(),
      () => panel.longPressMode(),
    )
  }

  protected override drawing(): KeyDrawing {
    const { mode, simStatus } = this.panel
    // The mode is the only value from PMDG's own data, which the user has to switch on.
    const missing = simStatus === 'ready' ? ['NO', 'DATA'] : ['----']
    return { caption: 'MODE', lines: mode === undefined ? missing : MODE_LABELS[mode], isLit: false }
  }

  override onKeyDown(): void {
    this.#press.down()
  }

  override onKeyUp(): void {
    this.#press.up()
  }

  override onWillDisappear(event: WillDisappearEvent): void {
    // Changing page while holding the key must not switch the transponder to standby.
    this.#press.cancel()
    super.onWillDisappear(event)
  }
}

export class IdentKey extends PanelKey {
  constructor(panel: Panel) {
    super(panel, 'ident', 'ident')
  }

  protected override drawing(): KeyDrawing {
    return { lines: this.panel.isIdentActive ? ['IDENT', 'ON'] : ['IDENT'], isLit: this.panel.isIdentActive }
  }

  override onKeyDown(): void {
    this.panel.pressIdent()
  }
}
