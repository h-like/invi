// Reference-image evaluation (stage B, dev only): which design choices can a local vision
// model read back from a picture of an invitation? Cases are rendered by invi's own
// renderer, so every screenshot has an exact answer key and no third-party artwork.
import type { HeroLayout, PageDesign } from '../api/types.ts'
import { DESIGN_PRESETS, PART_LABELS, PART_OPTIONS, type PartSlot } from '../editor/model.ts'
import { applySuggestion, type DesignSuggestion } from '../editor/referenceLook.ts'

/** A question the model answers about one screenshot; options are described visually, in English. */
export interface EvalSlot {
  id: string
  question: string
  options: Record<string, string>
}

const LAYOUT_SLOT: EvalSlot = {
  id: 'heroLayout',
  question: 'How is the top (first screen) of the invitation laid out?',
  options: {
    frame: 'names and date sit inside a paper card or decorative frame, with the photo smaller or absent',
    'photo-full': 'a large full-width photo fills the top, with names over or under it',
    typographic: 'big typography of the names dominates the top, no framed card and no large photo',
  },
}
const FONT_SLOT: EvalSlot = {
  id: 'fontFamily',
  question: 'What kind of typeface is used for the body text?',
  options: { serif: 'a serif typeface (letters with small strokes at the ends, like Myeongjo)', sans: 'a sans-serif typeface (plain strokes, like Gothic)' },
}
const PART_SLOTS: { slot: PartSlot; question: string; options: Record<string, string> }[] = [
  { slot: 'heroFrame', question: 'What decoration frames the names on the first screen?', options: {
    none: 'no frame or rule around the names', 'double-rule': 'a thin rectangular double-line border', arch: 'an arch shape with a rounded top',
    'top-bar': 'a thick bar along the top edge only', 'rounded-double': 'a double-line border with rounded corners',
    'pressed-rules': 'two thin horizontal rules above and below the names', letter: "a letter layout: 'WEDDING INVITATION' in small capitals on top and a large cursive script line above the names",
  } },
  { slot: 'heroMark', question: 'Is there a small emblem near the names?', options: { none: 'no emblem', leaf: 'a small leaf or floral mark ❦', stamp: 'a small square outlined stamp containing the character 囍' } },
  { slot: 'photoFrame', question: 'How is the main photo framed?', options: { none: 'a plain photo or no photo', print: 'a printed photo with a white border like a polaroid', arch: 'a photo cut into an arch shape' } },
  { slot: 'typeset', question: 'How are the names typeset?', options: { plain: 'names in regular weight with a plain "&" between them', formal: 'bold names with tiny role labels above each name, a cursive "&", and the date in an elegant serif display face' } },
  { slot: 'headingOrnament', question: 'What decorates the section headings?', options: { none: 'nothing', 'diamond-rule': 'a thin line with a small diamond in the middle' } },
  { slot: 'sheet', question: 'What is the edge of the paper like?', options: { plain: 'plain straight edges', letter: 'a wavy, scalloped stationery border' } },
  { slot: 'texture', question: 'Does the paper have a visible texture?', options: { none: 'smooth flat paper', fibre: 'paper with a faint speckled or dotted texture, like Korean hanji' } },
  { slot: 'envelope', question: 'Is there an envelope?', options: { none: 'no envelope', 'wax-seal': 'an envelope closed with a wax seal' } },
]

export const EVAL_SLOTS: EvalSlot[] = [LAYOUT_SLOT, FONT_SLOT, ...PART_SLOTS.map(s => ({ id: s.slot, question: s.question, options: s.options }))]

export interface EvalCase {
  id: string
  /** What the page is built from; also what the screenshot URL carries. */
  suggestion: DesignSuggestion
  /** The answer for each EvalSlot, as visible on the rendered page. */
  truth: Record<string, string>
}

/** Names a case set; answers and visibility files carry it so results from another set are never mixed in. */
export function caseSet(seed: number, count: number): string {
  return `seed${seed}-n${count}`
}

// Small deterministic PRNG so the same seed always yields the same cases.
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)]

/** Options of a part that show with the layout (a few only draw with one hero layout). */
export function visibleOptions(slot: PartSlot, layout: HeroLayout): string[] {
  const only = PART_LABELS[slot].layouts as Partial<Record<string, HeroLayout>> | undefined
  return (PART_OPTIONS[slot] as readonly string[]).filter(value => !only?.[value] || only[value] === layout)
}

// Templates with moods fix their own layout and parts, so drawn answers would not show.
const FREE_PRESETS = DESIGN_PRESETS.filter(p => !p.moods)

/**
 * Cases with every evaluated slot drawn uniformly from what can show, so each option is
 * about equally common (a model that always answers "none" cannot look good).
 */
export function generateCases(count: number, seed = 1): EvalCase[] {
  const random = rng(seed)
  return Array.from({ length: count }, (_, i) => {
    const preset = pick(random, FREE_PRESETS)
    const heroLayout = pick(random, ['frame', 'photo-full', 'typographic'] as HeroLayout[])
    const fontFamily = pick(random, ['serif', 'sans'] as const)
    const parts: Partial<Record<PartSlot, string>> = {}
    for (const { slot } of PART_SLOTS) parts[slot] = pick(random, visibleOptions(slot, heroLayout))
    const suggestion: DesignSuggestion = { theme: preset.design.theme, heroLayout, fontFamily, parts }
    return { id: 'case-' + String(i + 1).padStart(3, '0'), suggestion, truth: { heroLayout, fontFamily, ...parts } as Record<string, string> }
  })
}

const BASE: PageDesign = { ...DESIGN_PRESETS[0].design }
/** The design a case renders with: the same path the editor uses to apply a suggestion. */
export function caseDesign(suggestion: DesignSuggestion): PageDesign {
  return applySuggestion(BASE, suggestion)
}
