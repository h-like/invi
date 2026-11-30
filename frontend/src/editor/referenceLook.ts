import type { HeroLayout, PageDesign } from '../api/types.ts'
import { contrastRatio, DESIGN_PRESETS, type DesignPreset, HERO_LAYOUTS, isHexColor, moodPatch, PART_LABELS, PART_OPTIONS, TOKEN_KINDS, withPart, withToken, type PartSlot, type ThemeMood, type ThemeTokens, type TokenName } from './model.ts'
import { MAX_PHOTO_BYTES, validatePhoto } from './photoPolicy.ts'

// "Start from a reference image": the image is read in the browser and only ever turned
// into a choice among the editor's own presets, colours and parts. Nothing is uploaded,
// and nothing from the reference (artwork, text, layout) is copied into the page.

/**
 * What an analysis proposes. Colour analysis fills theme and colours; a later model may
 * also name parts and tokens. applySuggestion is the only way it reaches a page.
 */
export interface DesignSuggestion {
  theme: string
  backgroundColor?: string
  accentColor?: string
  fontFamily?: 'serif' | 'sans'
  heroLayout?: HeroLayout
  parts?: Partial<Record<PartSlot, string>>
  tokens?: ThemeTokens
}

/**
 * The page design for a suggestion, built like choosing a template: the preset first
 * (the couple's font size kept, earlier fine-tuning cleared), then colours and layout,
 * then parts and tokens stored as differences from that preset. Unknown or invalid
 * values are dropped, and a part that would not show with the final layout is skipped.
 */
export function applySuggestion(design: PageDesign, suggestion: DesignSuggestion): PageDesign {
  const preset = DESIGN_PRESETS.find(p => p.design.theme === suggestion.theme)
  if (!preset) return design
  let next: PageDesign = { ...preset.design, fontSize: design.fontSize }
  // A template with moods is coloured as a whole, so it takes the nearest mood rather than
  // single colours or parts that would not fit its section grounds.
  if (preset.moods?.length) {
    const mood = isHexColor(suggestion.backgroundColor) ? nearestMood(preset.moods, suggestion.backgroundColor) : preset.moods[0]
    return Object.fromEntries(Object.entries({ ...next, ...moodPatch(preset.design.theme, mood.id) }).filter(([, v]) => v !== undefined)) as unknown as PageDesign
  }
  if (isHexColor(suggestion.backgroundColor)) next.backgroundColor = suggestion.backgroundColor.toLowerCase()
  if (isHexColor(suggestion.accentColor)) next.accentColor = suggestion.accentColor.toLowerCase()
  if (suggestion.fontFamily === 'serif' || suggestion.fontFamily === 'sans') next.fontFamily = suggestion.fontFamily
  const layout = HERO_LAYOUTS.find(l => l.value === suggestion.heroLayout)?.value
  if (layout) next.heroLayout = layout
  // PART_OPTIONS order puts `envelope` before its details, so withPart sees it first.
  for (const slot of Object.keys(PART_OPTIONS) as PartSlot[]) {
    const value = suggestion.parts?.[slot]
    if (value === undefined || !(PART_OPTIONS[slot] as readonly string[]).includes(value)) continue
    const only = (PART_LABELS[slot].layouts as Partial<Record<string, HeroLayout>> | undefined)?.[value]
    if (only && only !== next.heroLayout) continue
    next = withLookKey(next, withPart(next, slot, value))
  }
  // Model output is parsed JSON, so a value may not even be a string; withToken expects one.
  for (const [name, value] of Object.entries(suggestion.tokens ?? {}) as [TokenName, unknown][]) {
    if (typeof value !== 'string' || !Object.hasOwn(TOKEN_KINDS, name)) continue
    next = withLookKey(next, withToken(next, name, value))
  }
  return next
}

/** The mood whose page background is closest to the colour. */
export function nearestMood(moods: ThemeMood[], background: string): ThemeMood {
  const lab = hexToLab(background)
  return moods.reduce((p, q) => distance(hexToLab(q.design.backgroundColor), lab) < distance(hexToLab(p.design.backgroundColor), lab) ? q : p)
}

/**
 * Accepts the same files as photo upload, but says so in terms of a reference image: it is only
 * read on this device, so upload wording ("올릴 수 있습니다") would contradict the panel.
 */
export function checkReferenceFile(file: { name: string; type: string; size: number }): void {
  try {
    validatePhoto(file)
  } catch {
    if (!Number.isFinite(file.size) || file.size <= 0) throw new Error('비어 있는 이미지예요. 다른 이미지를 골라 주세요.')
    if (file.size > MAX_PHOTO_BYTES) throw new Error('참고 이미지는 30MB 이하로 골라 주세요. 화면을 캡처한 이미지도 괜찮아요.')
    throw new Error('JPG·PNG·WebP·HEIC 이미지를 골라 주세요.')
  }
}

/** What [되돌리기] restores (`before`) while the design is still the one applied last (`applied`). */
export interface SuggestionUndo { before: PageDesign; applied: PageDesign }

export const sameDesign = (a: PageDesign, b: PageDesign) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The undo after applying `applied` over `current`. Trying one suggestion after another keeps
 * the couple's own design from before the first, so undo never lands on an earlier suggestion.
 * Once they change the design themselves, that becomes the design to return to.
 */
export function undoAfterApply(previous: SuggestionUndo | null, current: PageDesign, applied: PageDesign): SuggestionUndo {
  const before = previous && sameDesign(current, previous.applied) ? previous.before : current
  return { before, applied }
}

/** Undo is offered only while nothing else changed the design since; later edits are the couple's. */
export function canUndoSuggestion(undo: SuggestionUndo | null, design: PageDesign): undo is SuggestionUndo {
  return undo !== null && sameDesign(design, undo.applied)
}

function withLookKey(design: PageDesign, look: PageDesign['look']): PageDesign {
  const { look: _, ...rest } = design
  return look ? { ...rest, look } : rest
}

// --- Colour analysis -------------------------------------------------------------------

export interface PaletteColor { hex: string; share: number }
type Lab = [number, number, number]

function toLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
function fromLinear(v: number): number {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, c)) * 255)
}
const WHITE = [0.95047, 1, 1.08883]
const f = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116
const fInv = (t: number) => t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27)

export function rgbToLab(r: number, g: number, b: number): Lab {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)]
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / WHITE[0]
  const y = (lr * 0.2126 + lg * 0.7152 + lb * 0.0722) / WHITE[1]
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / WHITE[2]
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))]
}
function labToHex([l, a, b]: Lab): string {
  const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200
  const [x, y, z] = [fInv(fx) * WHITE[0], fInv(fy) * WHITE[1], fInv(fz) * WHITE[2]]
  const rgb = [
    x * 3.2406 + y * -1.5372 + z * -0.4986,
    x * -0.9689 + y * 1.8758 + z * 0.0415,
    x * 0.0557 + y * -0.204 + z * 1.057,
  ]
  return '#' + rgb.map(v => fromLinear(v).toString(16).padStart(2, '0')).join('')
}
export function hexToLab(hex: string): Lab {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map(c => parseInt(c, 16))
  return rgbToLab(r, g, b)
}
const distance = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
const chroma = (p: Lab) => Math.hypot(p[1], p[2])

/**
 * The image's main colours, largest area first. RGBA pixels are binned (4 bits per
 * channel), the busiest well-separated bins seed a weighted k-means in Lab, so the result
 * is deterministic and a few stray pixels never become a colour of their own.
 */
export function extractPalette(rgba: Uint8ClampedArray | Uint8Array, maxColors = 6): PaletteColor[] {
  const counts = new Map<number, [number, number, number, number]>()
  let total = 0
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    const key = (rgba[i] >> 4) << 8 | (rgba[i + 1] >> 4) << 4 | rgba[i + 2] >> 4
    const bin = counts.get(key)
    if (bin) { bin[0] += rgba[i]; bin[1] += rgba[i + 1]; bin[2] += rgba[i + 2]; bin[3]++ }
    else counts.set(key, [rgba[i], rgba[i + 1], rgba[i + 2], 1])
    total++
  }
  if (!total) return []
  const bins = [...counts.values()].map(([r, g, b, n]) => ({ lab: rgbToLab(r / n, g / n, b / n), n }))
    .sort((p, q) => q.n - p.n)
  // The busiest bin always seeds a colour, so an image with no dominant bin (a varied
  // photo) still gets a palette; the area floor only keeps strays from adding more.
  const centers: Lab[] = [bins[0].lab]
  for (const bin of bins.slice(1)) {
    if (centers.length >= maxColors) break
    if (bin.n / total >= 0.004 && centers.every(c => distance(c, bin.lab) >= 14)) centers.push(bin.lab)
  }
  let weights: number[] = []
  for (let round = 0; round < 12; round++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const bin of bins) {
      let best = 0
      for (let c = 1; c < centers.length; c++) if (distance(bin.lab, centers[c]) < distance(bin.lab, centers[best])) best = c
      const s = sums[best]
      s[0] += bin.lab[0] * bin.n; s[1] += bin.lab[1] * bin.n; s[2] += bin.lab[2] * bin.n; s[3] += bin.n
    }
    weights = sums.map(s => s[3])
    sums.forEach((s, c) => { if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]] })
  }
  return centers.map((lab, c) => ({ hex: labToHex(lab), share: weights[c] / total }))
    .filter(color => color.share > 0).sort((p, q) => q.share - p.share)
}

/** The colour darkened (on light grounds) or lightened until text in it reads on the ground. */
export function readableAccent(accent: string, ground: string): string {
  const [l, a, b] = hexToLab(accent)
  const darker = contrastRatio('#000000', ground) >= contrastRatio('#ffffff', ground)
  for (let step = 0; step <= 100; step += 2) {
    const candidate = labToHex([Math.min(100, Math.max(0, darker ? l - step : l + step)), a, b])
    if (contrastRatio(candidate, ground) >= 4.5) return candidate
  }
  return darker ? '#000000' : '#ffffff'
}

export interface ColorAnalysis {
  palette: PaletteColor[]
  backgroundColor: string
  accentColor: string
  /** Preset themes, closest first. */
  ranking: string[]
}

/**
 * Ground = the largest area. Accent = the most colourful remaining colour that stands
 * apart from the ground (weighted by area), else the most contrasting one (often the ink),
 * then made readable. Presets are ranked by how close their ground and accent are.
 */
export function analyzePalette(palette: PaletteColor[]): ColorAnalysis | null {
  if (!palette.length) return null
  const ground = palette[0]
  const groundLab = hexToLab(ground.hex)
  const others = palette.slice(1).filter(c => c.share >= 0.01 && distance(hexToLab(c.hex), groundLab) >= 15)
  const colourful = others.filter(c => chroma(hexToLab(c.hex)) >= 15)
  const pick = colourful.length
    ? colourful.reduce((p, q) => chroma(hexToLab(q.hex)) * Math.sqrt(q.share) > chroma(hexToLab(p.hex)) * Math.sqrt(p.share) ? q : p)
    : others.reduce<PaletteColor | undefined>((p, q) => !p || distance(hexToLab(q.hex), groundLab) > distance(hexToLab(p.hex), groundLab) ? q : p, undefined)
  const darkGround = contrastRatio('#ffffff', ground.hex) > contrastRatio('#000000', ground.hex)
  const rawAccent = pick?.hex ?? (darkGround ? '#e8e2d8' : '#5b4f45')
  const accentColor = readableAccent(rawAccent, ground.hex)
  const accentLab = hexToLab(accentColor)
  const score = (bg: string, accent: string) => {
    const presetDark = contrastRatio('#ffffff', bg) > contrastRatio('#000000', bg)
    return distance(hexToLab(bg), groundLab) + 0.6 * distance(hexToLab(accent), accentLab) + (presetDark === darkGround ? 0 : 60)
  }
  const best = (p: DesignPreset) => Math.min(...[p, ...(p.moods ?? [])].map(m => score(m.design.backgroundColor, m.design.accentColor)))
  const ranking = [...DESIGN_PRESETS].sort((p, q) => best(p) - best(q))
    .map(p => p.design.theme)
  return { palette, backgroundColor: ground.hex, accentColor, ranking }
}

export function suggestionFromColors(analysis: ColorAnalysis, theme = analysis.ranking[0]): DesignSuggestion {
  return { theme, backgroundColor: analysis.backgroundColor, accentColor: analysis.accentColor }
}

