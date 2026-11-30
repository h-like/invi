import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PageDesign } from '../api/types.ts'
import { contrastRatio, DESIGN_PRESETS, getPageDesign, pageLook, sanitizeLook, themeLook } from './model.ts'
import { analyzePalette, applySuggestion, canUndoSuggestion, checkReferenceFile, extractPalette, hexToLab, readableAccent, suggestionFromColors, undoAfterApply } from './referenceLook.ts'

const preset = (theme: string) => DESIGN_PRESETS.find(p => p.design.theme === theme)!.design
const current: PageDesign = { ...preset('classic'), fontSize: 'larger', look: { parts: { motion: 'reveal' }, tokens: { ground: '#112233' } } }

test('a suggestion is applied like choosing its template: font size kept, old fine-tuning cleared', () => {
  const next = applySuggestion(current, { theme: 'garden' })
  assert.deepEqual(next, { ...preset('garden'), fontSize: 'larger' })
  assert.equal('look' in next, false)
})

test('colours, font and layout override the preset; invalid values are ignored', () => {
  const next = applySuggestion(current, { theme: 'minimal', backgroundColor: '#F0E0D0', accentColor: '#123456', fontFamily: 'serif', heroLayout: 'frame' })
  assert.equal(next.backgroundColor, '#f0e0d0')
  assert.equal(next.accentColor, '#123456')
  assert.equal(next.fontFamily, 'serif')
  assert.equal(next.heroLayout, 'frame')
  const bad = applySuggestion(current, { theme: 'minimal', backgroundColor: 'url(x)', accentColor: 'red', fontFamily: 'comic' as 'sans', heroLayout: 'grid' as 'frame' })
  assert.deepEqual(bad, { ...preset('minimal'), fontSize: 'larger' })
})

test('an unknown theme leaves the design unchanged', () => {
  assert.equal(applySuggestion(current, { theme: 'nope', backgroundColor: '#000000' }), current)
})

test('parts and tokens are stored only where they differ from the chosen preset', () => {
  const next = applySuggestion(current, { theme: 'garden', parts: { heroFrame: 'rounded-double', photoFrame: 'arch', texture: 'fibre' }, tokens: { ground: '#eeeeee', nameTracking: '.08em' } })
  assert.deepEqual(next.look, { parts: { photoFrame: 'arch', texture: 'fibre' }, tokens: { ground: '#eeeeee', nameTracking: '.08em' } })
  assert.deepEqual(sanitizeLook(next.look), next.look)
  assert.equal(pageLook(next).parts.heroFrame, themeLook('garden').parts.heroFrame)
})

test('parts that would not show with the final layout, and invalid parts or tokens, are dropped', () => {
  // photoFrame print only shows with photo-full; arch heroFrame only with frame.
  const next = applySuggestion(current, { theme: 'minimal', heroLayout: 'typographic', parts: { photoFrame: 'print', heroFrame: 'arch', closing: 'thank-you', sheet: 'scroll', motion: 'reveal' }, tokens: { line: 'url(https://x)', nameTracking: '9em' } })
  assert.deepEqual(next.look, { parts: { closing: 'thank-you', motion: 'reveal' } })
})

test('values that are not strings, as parsed model output may have, are skipped instead of throwing', () => {
  const raw = JSON.parse('{"theme":"classic","tokens":{"ground":123,"line":null,"paper2":"#fffaf0","unknown":"#000000"},"parts":{"motion":7}}')
  const next = applySuggestion(current, raw)
  assert.deepEqual(next.look, { tokens: { paper2: '#fffaf0' } })
})

test('envelope details only count with the envelope on', () => {
  const off = applySuggestion(current, { theme: 'classic', parts: { sealColor: 'navy' } })
  assert.equal(off.look, undefined)
  const on = applySuggestion(current, { theme: 'classic', parts: { envelope: 'wax-seal', sealColor: 'navy' } })
  assert.deepEqual(on.look?.parts, { envelope: 'wax-seal', sealColor: 'navy' })
})

test('the applied design survives the editor normalization unchanged', () => {
  const next = applySuggestion(current, { theme: 'seal', backgroundColor: '#f5efe6', accentColor: '#7a2030', parts: { envelopeLiner: 'dots' }, tokens: { paper2: '#fffaf0' } })
  assert.deepEqual(getPageDesign({ blocks: [], design: next }), next)
})

test('trying suggestions one after another still undoes to the design from before the first', () => {
  const first = applySuggestion(current, { theme: 'garden' })
  let undo = undoAfterApply(null, current, first)
  const second = applySuggestion(first, { theme: 'hanji' })
  undo = undoAfterApply(undo, first, second)
  assert.equal(undo.before, current)
  assert.equal(undo.applied, second)
  assert.equal(canUndoSuggestion(undo, second), true)
})

test('after the couple changes the design, undo is withdrawn and their version becomes the way back', () => {
  const first = applySuggestion(current, { theme: 'garden' })
  const undo = undoAfterApply(null, current, first)
  const edited = { ...first, accentColor: '#000000' }
  assert.equal(canUndoSuggestion(undo, edited), false)
  assert.equal(canUndoSuggestion(null, first), false)
  const next = undoAfterApply(undo, edited, applySuggestion(edited, { theme: 'hanji' }))
  assert.equal(next.before, edited)
})

test('reference files are checked like photos but never told they are uploaded', () => {
  assert.doesNotThrow(() => checkReferenceFile({ name: 'ref.heic', type: '', size: 1000 }))
  const message = (file: { name: string; type: string; size: number }) => {
    try { checkReferenceFile(file); return '' } catch (e) { return (e as Error).message }
  }
  const messages = [
    message({ name: 'ref.png', type: 'image/png', size: 0 }),
    message({ name: 'ref.png', type: 'image/png', size: 40 * 1024 * 1024 }),
    message({ name: 'ref.gif', type: 'image/gif', size: 1000 }),
  ]
  assert.match(messages[1], /30MB/)
  for (const text of messages) {
    assert.ok(text)
    assert.doesNotMatch(text, /올릴|업로드/)
  }
})

function pixels(...areas: [string, number][]): Uint8ClampedArray {
  const out: number[] = []
  for (const [hex, n] of areas) {
    const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map(c => parseInt(c, 16))
    for (let i = 0; i < n; i++) out.push(r, g, b, 255)
  }
  return new Uint8ClampedArray(out)
}
const near = (a: string, b: string, within = 3) => {
  const [p, q] = [hexToLab(a), hexToLab(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= within
}

test('the palette lists the main colours by area and ignores transparent and stray pixels', () => {
  const data = pixels(['#fbf6ea', 700], ['#22385c', 200], ['#a33e58', 98], ['#00ff00', 2])
  const withClear = new Uint8ClampedArray([...data, 255, 0, 0, 0, 255, 0, 0, 0])
  const palette = extractPalette(withClear)
  assert.equal(palette.length, 3)
  assert.ok(near(palette[0].hex, '#fbf6ea') && near(palette[1].hex, '#22385c') && near(palette[2].hex, '#a33e58'))
  assert.ok(Math.abs(palette[0].share - 0.7) < 0.01)
  assert.deepEqual(extractPalette(withClear), palette)
  assert.deepEqual(extractPalette(new Uint8ClampedArray([1, 2, 3, 0])), [])
})

test('an image where no colour reaches the area floor still gets a palette', () => {
  // 4096 distinct 4-bit bins, one pixel each: every bin holds under 0.4% of the image.
  const data: number[] = []
  for (let r = 0; r < 16; r++) for (let g = 0; g < 16; g++) for (let b = 0; b < 16; b++) data.push(r * 16 + 8, g * 16 + 8, b * 16 + 8, 255)
  const palette = extractPalette(new Uint8ClampedArray(data))
  assert.ok(palette.length >= 1)
  assert.ok(Math.abs(palette.reduce((sum, c) => sum + c.share, 0) - 1) < 1e-9)
  assert.ok(analyzePalette(palette))
})

test('the ground is the largest area and the accent the most colourful distinct colour', () => {
  const analysis = analyzePalette(extractPalette(pixels(['#fdf1f4', 700], ['#3a3a3a', 150], ['#a33e58', 150])))!
  assert.ok(near(analysis.backgroundColor, '#fdf1f4'))
  assert.ok(near(analysis.accentColor, '#a33e58', 6))
  assert.equal(analysis.ranking[0], 'romantic')
  assert.equal(analysis.ranking.length, DESIGN_PRESETS.length)
})

test('without a colourful colour the most contrasting one becomes the accent', () => {
  const analysis = analyzePalette(extractPalette(pixels(['#ffffff', 800], ['#333333', 200])))!
  assert.ok(near(analysis.accentColor, '#333333'))
  assert.equal(analysis.ranking[0], 'minimal')
})

test('a dark reference ranks dark presets first', () => {
  const analysis = analyzePalette(extractPalette(pixels(['#151515', 800], ['#7fd6ca', 200])))!
  assert.equal(analysis.ranking[0], 'modern')
})

test('a single-colour image still gets a readable accent', () => {
  for (const ground of ['#f6f0e1', '#101010']) {
    const analysis = analyzePalette(extractPalette(pixels([ground, 100])))!
    assert.ok(contrastRatio(analysis.accentColor, analysis.backgroundColor) >= 4.5)
  }
  assert.equal(analyzePalette([]), null)
})

test('a low-contrast accent is darkened or lightened just enough to read, keeping its hue', () => {
  const light = readableAccent('#e8b4c0', '#fdf1f4')
  assert.ok(contrastRatio(light, '#fdf1f4') >= 4.5)
  assert.ok(contrastRatio(light, '#fdf1f4') < 5.5)
  const [, a, b] = hexToLab(light), [, a0, b0] = hexToLab('#e8b4c0')
  assert.ok(Math.sign(a) === Math.sign(a0) && Math.sign(b) === Math.sign(b0))
  assert.ok(contrastRatio(readableAccent('#303030', '#141414'), '#141414') >= 4.5)
  assert.equal(readableAccent('#22385c', '#fbf6ea'), '#22385c')
})

test('a colour suggestion uses the closest preset unless another is chosen', () => {
  const analysis = analyzePalette(extractPalette(pixels(['#f2f4ec', 800], ['#4a6a4c', 200])))!
  assert.equal(suggestionFromColors(analysis).theme, 'garden')
  assert.equal(suggestionFromColors(analysis, 'hanji').theme, 'hanji')
  assert.equal(suggestionFromColors(analysis).backgroundColor, analysis.backgroundColor)
})

test('a template with moods takes its nearest mood instead of single colours and parts', () => {
  const next = applySuggestion(current, { theme: 'daylight', backgroundColor: '#1c1826', accentColor: '#00ff00', heroLayout: 'frame', fontFamily: 'sans', parts: { heroFrame: 'arch' } })
  const evening = DESIGN_PRESETS.find(p => p.code === 'daylight')!.moods!.find(m => m.id === 'evening')!
  assert.deepEqual(next, { ...preset('daylight'), ...evening.design, fontSize: 'larger', mood: 'evening' })
  assert.deepEqual(getPageDesign({ blocks: [], design: next }), next)
  assert.equal(JSON.stringify(getPageDesign({ blocks: [], design: next })), JSON.stringify(next))
  assert.deepEqual(applySuggestion(current, { theme: 'daylight', backgroundColor: '#e9edeb' }), { ...preset('daylight'), fontSize: 'larger' })
  // Leaving it drops the mood.
  assert.equal('mood' in applySuggestion(next, { theme: 'garden' }), false)
})
