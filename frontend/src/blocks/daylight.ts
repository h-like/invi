// Pure parts of the daylight composition (DaylightPage.tsx): section colours and wording.
// Kept free of React so they run under node --test.
import { isHexColor, mixHex, readableColor, type ThemeTokens } from '../editor/model.ts'
import type { PageDesign } from '../api/types.ts'

export type DayStop = 'noon' | 'warm' | 'dusk' | 'sunset'
const STOPS: DayStop[] = ['noon', 'warm', 'dusk', 'dusk', 'dusk', 'sunset']

/**
 * The ground of the index-th of `count` sections after the hero. It follows the section's
 * place, not its type, so the light moves on in one direction however sections are ordered
 * or hidden.
 */
export function dayStop(index: number, count: number): DayStop {
  if (count <= 1) return STOPS[0]
  return STOPS[Math.round(index / (count - 1) * (STOPS.length - 1))]
}

/** A section ground: the mood's colour, or the page background on templates without one. */
export function dayGround(name: DayStop | 'card', design: PageDesign, tokens: ThemeTokens): string {
  const value = tokens[name]
  return isHexColor(value) ? value : design.backgroundColor
}

/** Custom properties for a section on `ground`; every text colour stays readable on it. */
export function dayVars(ground: string, design: PageDesign, tokens: ThemeTokens): Record<string, string> {
  const ink = readableColor(isHexColor(tokens.inkColor) ? tokens.inkColor : '#36302b', ground)
  return {
    '--invite-bg': ground,
    '--invite-ink': ink,
    '--invite-soft': readableColor(mixHex(ink, ground, .78), ground),
    '--invite-accent': readableColor(design.accentColor, ground),
  }
}

const LEAD_MAX = 50
const FIRST_LINE_MAX = 30

/**
 * The opening of the greeting set large, and the rest. The opening is the first sentence if
 * it ends within three short lines, else the first line; a long unbroken text has none.
 */
export function splitGreeting(text: string): { lead: string; rest: string } {
  const lines = text.trim().split(/\r?\n/)
  for (let n = 1; n <= Math.min(3, lines.length); n++) {
    const lead = lines.slice(0, n).map(l => l.trim()).join('\n')
    if (lead.length > LEAD_MAX) break
    if (/[.!?…。]["'”’]?$/.test(lead)) return { lead, rest: lines.slice(n).join('\n').trim() }
  }
  const first = lines[0].trim()
  if (first && first.length <= FIRST_LINE_MAX) return { lead: first, rest: lines.slice(1).join('\n').trim() }
  return { lead: '', rest: text.trim() }
}

/** Font size cap for a vertical name, in em of available height: longer names get smaller. */
export function nameUnits(name: string): number {
  return Math.max(3, [...name].length)
}

/** "그날의 오후에" for the hour the ceremony starts; plain "그날" without a time. */
export function closingWhen(time: string): string {
  const hour = /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.slice(0, 2)) : null
  if (hour === null) return '그날'
  return hour < 12 ? '그날의 오전에' : hour < 18 ? '그날의 오후에' : '그날의 저녁에'
}
