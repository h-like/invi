// Summarises out/answers-*.jsonl into RESULTS.md: per-slot accuracy for each model next to
// the majority-class baseline (what always giving the most common answer would score).
// Usage: node tools/reference-eval/report.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EVAL_SLOTS } from '../../frontend/src/eval/cases.ts'

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, 'out')
const PASS = 0.8, MARGIN = 0.1
const { seed, cases } = JSON.parse(readFileSync(join(out, 'cases.json'), 'utf8'))
const models = readdirSync(out).filter(f => /^answers-.*\.jsonl$/.test(f)).map(f => ({
  name: f.slice(8, -6), answers: readFileSync(join(out, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)),
}))

const pct = x => (x * 100).toFixed(0) + '%'
function baseline(slot) {
  const counts = {}
  for (const c of cases) counts[c.truth[slot]] = (counts[c.truth[slot]] ?? 0) + 1
  return Math.max(...Object.values(counts)) / cases.length
}
const rows = EVAL_SLOTS.map(slot => {
  const base = baseline(slot.id)
  const cells = models.map(m => {
    const mine = m.answers.filter(a => a.slot === slot.id)
    const acc = mine.length ? mine.filter(a => a.answer === a.truth).length / mine.length : NaN
    return { acc, n: mine.length, pass: acc >= PASS && acc >= base + MARGIN }
  })
  return { slot: slot.id, base, cells }
})
const lines = [
  '# Reference-image evaluation results', '',
  `${cases.length} cases (seed ${seed}), rendered by invi itself. Each cell is the share of screenshots where the model picked the right option;`,
  `✅ means at least ${pct(PASS)} and at least ${pct(MARGIN)} points above the baseline (always answering the most common option).`, '',
  `| slot | baseline | ${models.map(m => m.name).join(' | ')} |`,
  `|---|---|${models.map(() => '---').join('|')}|`,
  ...rows.map(r => `| ${r.slot} | ${pct(r.base)} | ${r.cells.map(c => Number.isNaN(c.acc) ? '–' : `${pct(c.acc)}${c.pass ? ' ✅' : ''}`).join(' | ')} |`),
  '', '| model | questions | unparsed replies | avg seconds per question | slots passing |', '|---|---|---|---|---|',
  ...models.map((m, i) => `| ${m.name} | ${m.answers.length} | ${m.answers.filter(a => a.answer === null).length} | ${(m.answers.reduce((s, a) => s + a.ms, 0) / Math.max(1, m.answers.length) / 1000).toFixed(1)} | ${rows.filter(r => r.cells[i].pass).length} |`),
]
writeFileSync(join(here, 'RESULTS.md'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
