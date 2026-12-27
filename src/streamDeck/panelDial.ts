import {
  type DialAction,
  type DialDownEvent,
  type DialRotateEvent,
  SingletonAction,
  type WillAppearEvent,
  type WillDisappearEvent,
} from '@elgato/streamdeck'
import type { Panel, Refusal } from '../core/panel.ts'
import { drawStripSlot, toDataUrl } from './drawings.ts'
import { PLUGIN_ID } from './pluginId.ts'

/**
 * Stream Deck creates one instance per dial you drop this on, but they all report to this one object.
 * Each instance only controls its own 200 x 100 slice, and its column says which slice that is.
 */
export class PanelDial extends SingletonAction {
  override readonly manifestId = `${PLUGIN_ID}.dial`
  readonly #panel: Panel
  readonly #lastDrawn = new Map<string, string>()

  constructor(panel: Panel) {
    super()
    this.#panel = panel
    panel.onChange(() => {
      for (const visibleAction of this.actions) if (visibleAction.isDial()) void this.#draw(visibleAction)
    })
    panel.onRefused((refusal) => {
      for (const visibleAction of this.actions) {
        if (visibleAction.isDial() && this.#shows(visibleAction.coordinates.column, refusal)) void visibleAction.showAlert()
      }
    })
  }

  override onWillAppear({ action }: WillAppearEvent): Promise<void> | void {
    if (action.isDial()) return this.#draw(action)
  }

  override onWillDisappear({ action }: WillDisappearEvent): void {
    this.#lastDrawn.delete(action.id)
  }

  override onDialRotate({ action, payload }: DialRotateEvent): void {
    // One event can carry several clicks when the dial is turned quickly.
    this.#panel.turnDial(action.coordinates.column, payload.ticks)
  }

  override onDialDown({ action }: DialDownEvent): void {
    this.#panel.pressDial(action.coordinates.column)
  }

  #shows(column: number, refusal: Refusal): boolean {
    const slot = this.#panel.slot(column)
    if (slot?.role !== refusal.type) return false
    return !('radio' in refusal) || refusal.radio === this.#panel.selection
  }

  async #draw(dial: Pick<DialAction<{}>, 'id' | 'coordinates' | 'setFeedback'>): Promise<void> {
    const image = toDataUrl(drawStripSlot(this.#panel.slot(dial.coordinates.column)))
    // A click usually changes one slice, so do not resend the other three.
    if (this.#lastDrawn.get(dial.id) === image) return
    this.#lastDrawn.set(dial.id, image)
    await dial.setFeedback({ slice: image })
  }
}
