// Summarises out/answers-*.jsonl into RESULTS.md: per-slot accuracy for each run next to
// the majority-class baseline (what always giving the most common answer would score).
// Slots a variant's screenshot cannot show (out/visibility-<variant>.json) are left out of
// that run, and runs that did not answer everything are marked partial and never pass.
// Usage: node tools/reference-eval/report.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EVAL_SLOTS } from '../../frontend/src/eval/cases.ts'

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, 'out')
const PASS = 0.8, MARGIN = 0.1
const { set, cases } = JSON.parse(readFileSync(join(out, 'cases.json'), 'utf8'))
const truthOf = Object.fromEntries(cases.map(c => [c.id, c.truth]))

function hiddenFor(variant) {
  const file = join(out, 'visibility-' + variant + '.json')
  if (!existsSync(file)) throw new Error(`${file} is missing; run shoot.mjs --variant ${variant} for this case set.`)
  const visibility = JSON.parse(readFileSync(file, 'utf8'))
  if (visibility.set !== set) throw new Error(`${file} is for case set ${visibility.set}, but cases.json is ${set}; re-run shoot.mjs --variant ${variant}.`)
  return visibility.hidden
}

const runs = readdirSync(out).filter(f => /^answers-.*\.jsonl$/.test(f)).map(f => {
  const name = f.slice(8, -6), variant = name.split('@')[1].split('+')[0]
  const hidden = hiddenFor(variant)
  const all = readFileSync(join(out, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const answers = all.filter(a => a.set === set && truthOf[a.case] && !hidden[a.case]?.includes(a.slot))
  const expected = cases.length * EVAL_SLOTS.length - cases.reduce((n, c) => n + (hidden[c.id]?.length ?? 0), 0)
  return { name, answers, otherSet: all.filter(a => a.set !== set).length, partial: answers.length < expected, expected }
})

const pct = x => (x * 100).toFixed(0) + '%'
const probesOf = r => r.answers.flatMap(a => a.probes ?? [])
// "60% (true 26%)": yes replies, and probes whose option is really there, among this run's own probes.
const yesShare = r => { const p = probesOf(r); return p.length ? `${pct(p.filter(x => x.yes).length / p.length)} (true ${pct(p.filter(x => x.truth).length / p.length)})` : '–' }
/** Majority-class share among the given cases. */
function baseline(slot, ids) {
  const counts = {}
  for (const id of ids) counts[truthOf[id][slot]] = (counts[truthOf[id][slot]] ?? 0) + 1
  return ids.length ? Math.max(...Object.values(counts)) / ids.length : NaN
}

const rows = EVAL_SLOTS.map(slot => {
  const base = baseline(slot.id, cases.map(c => c.id))
  const cells = runs.map(r => {
    const mine = r.answers.filter(a => a.slot === slot.id)
    const acc = mine.length ? mine.filter(a => a.answer === a.truth).length / mine.length : NaN
    // The baseline over exactly the cases this run was scored on (fewer when some are off screen).
    const ownBase = baseline(slot.id, mine.map(a => a.case))
    return { acc, n: mine.length, ownBase, pass: !r.partial && acc >= PASS && acc >= ownBase + MARGIN }
  })
  return { slot: slot.id, base, cells }
})
const cell = c => Number.isNaN(c.acc) ? '–' : `${pct(c.acc)}${c.pass ? ' ✅' : ''}${c.n < cases.length ? ` (n=${c.n}, base ${pct(c.ownBase)})` : ''}`
const label = r => r.name + (r.partial ? ` (partial ${r.answers.length}/${r.expected})` : '')
const lines = [
  '# Reference-image evaluation results', '',
  `${cases.length} cases (${set}), rendered by invi itself. Each cell is the share of screenshots where the model picked the right option;`,
  `✅ means at least ${pct(PASS)} and at least ${pct(MARGIN)} points above the baseline (always answering the most common option).`,
  'Slots whose place is outside a screenshot are left out of that run; such cells show how many cases remain and their own baseline.', '',
  `| slot | baseline | ${runs.map(label).join(' | ')} |`,
  `|---|---|${runs.map(() => '---').join('|')}|`,
  ...rows.map(r => `| ${r.slot} | ${pct(r.base)} | ${r.cells.map(cell).join(' | ')} |`),
  '', '| run | slot answers | unparsed replies | avg seconds per slot | slots passing | yes share* | ambiguous* |', '|---|---|---|---|---|---|---|',
  ...runs.map((r, i) => `| ${label(r)} | ${r.answers.length} | ${r.answers.filter(a => a.answer === null).length} | ${(r.answers.reduce((s, a) => s + a.ms, 0) / Math.max(1, r.answers.length) / 1000).toFixed(1)} | ${rows.filter(row => row.cells[i].pass).length} | ${yesShare(r)} | ${r.answers.some(a => a.probes) ? r.answers.filter(a => a.ambiguous).length : '–'} |`),
  '', '\\* yes/no runs only: the share of yes replies (in brackets, the share that should be yes) and slots where several options got a yes.',
  ...runs.filter(r => r.otherSet).map(r => `\nIgnored ${r.otherSet} answers in ${r.name} from another case set.`),
]
writeFileSync(join(here, 'RESULTS.md'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
