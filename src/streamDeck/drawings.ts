import type { StripSlot } from '../core/panel.ts'
import type { TransponderMode } from '../core/transponderMode.ts'

const FONT = 'font-family="Segoe UI, Arial, sans-serif" font-weight="600"'
const MESSAGE_SIZE = 56
const COLOURS = { standby: '#ffb84d', active: '#4dff88', squawk: '#ffffff' }
const DIGIT_SIZE = 88

export const MODE_LABELS: Record<TransponderMode, string[]> = {
  0: ['STBY'],
  1: ['ALT', 'OFF'],
  2: ['XPNDR'],
  3: ['TA', 'ONLY'],
  4: ['TA/RA'],
}

export interface KeyDrawing {
  /** Small heading above the value. */
  caption?: string
  lines: string[]
  isLit: boolean
}

export function drawStripSlot(slot: StripSlot | undefined): string {
  if (slot === undefined) return svg(200, 100, '')
  if (slot.role === 'message') {
    // Every slice draws the whole message, shifted so that only its own part is inside the picture.
    const middleOfStrip = 400 - slot.column * 200
    return svg(200, 100, drawText(slot.text, middleOfStrip, 70, MESSAGE_SIZE, '#c8c8c8', 'middle'))
  }
  if (slot.role === 'licence') {
    const middleOfChoice = slot.half === 'left' ? 200 : 0
    const title = drawText(slot.choice.title, middleOfChoice, 52, 46, '#ffffff', 'middle')
    return svg(200, 100, title + drawText(slot.choice.detail, middleOfChoice, 84, 23, '#c8c8c8', 'middle'))
  }
  const colour = COLOURS[slot.role]

  if (slot.role === 'squawk') {
    const label = slot.digitIndex === 0 ? drawLabel('SQUAWK', colour) : ''
    return svg(200, 100, label + drawText(slot.text ?? '-', 100, 93, DIGIT_SIZE, colour, 'middle'))
  }

  // The two halves meet at the edge between two slices, so that they read as one number.
  const isMhz = slot.part === 'mhz'
  const digits = isMhz
    ? drawText(slot.text ?? '---.', 199, 93, DIGIT_SIZE, colour, 'end')
    : drawText(slot.text ?? '---', 3, 93, DIGIT_SIZE, colour, 'start')
  const label = isMhz ? drawLabel(slot.role.toUpperCase(), colour) : ''
  const divider = slot.role === 'active' && isMhz ? '<rect x="0" y="0" width="2" height="100" fill="#555555"/>' : ''
  return svg(200, 100, divider + label + digits)
}

export function drawKey({ caption, lines, isLit }: KeyDrawing): string {
  const background = isLit ? '#e8e8e8' : '#1c1c1c'
  const colour = isLit ? '#000000' : '#c8c8c8'
  const rows = [
    ...(caption === undefined ? [] : [{ text: caption, size: fitText(caption, 24) }]),
    ...lines.map((text) => ({ text, size: fitText(text, 52) })),
  ]

  const BASELINE_IN_EMS = 0.82
  let top = (144 - rows.reduce((height, { size }) => height + size, 0)) / 2
  let content = `<rect x="6" y="6" width="132" height="132" rx="16" fill="${background}"/>`
  for (const { text, size } of rows) {
    content += drawText(text, 72, Math.round(top + size * BASELINE_IN_EMS), size, colour, 'middle')
    top += size
  }
  return svg(144, 144, content)
}

/** Stream Deck takes SVG as a data URL. */
export function toDataUrl(svgMarkup: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svgMarkup).toString('base64')}`
}

function fitText(text: string, largestSize: number): number {
  const KEY_TEXT_WIDTH = 120
  const AVERAGE_CHARACTER_IN_EMS = 0.64
  return Math.min(largestSize, Math.floor(KEY_TEXT_WIDTH / (text.length * AVERAGE_CHARACTER_IN_EMS)))
}

function drawLabel(text: string, colour: string): string {
  return drawText(text, 12, 20, 18, colour, 'start')
}

function drawText(text: string, x: number, y: number, size: number, colour: string, anchor: string): string {
  return `<text x="${x}" y="${y}" ${FONT} font-size="${size}" fill="${colour}" text-anchor="${anchor}">${text}</text>`
}

function svg(width: number, height: number, content: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="#000000"/>${content}</svg>`
  )
}
