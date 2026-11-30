// Asks a local Ollama vision model about each evaluated slot each screenshot shows and appends
// the answers to out/answers-<model>@<variant>[+yesno].jsonl (re-running resumes).
//   --mode choice (default): one multiple-choice question per slot (A, B, C...).
//   --mode yesno: one yes/no question per option except the first (the plain default);
//     no "yes" means the default, several mean the first in option order (counted as ambiguous).
// Runs on the CPU by default (--gpu-layers 0): older GPUs make Ollama fail with CUDA errors.
// Usage: node tools/reference-eval/evaluate.mjs --model qwen2.5vl:3b [--variant page|hero] [--mode choice|yesno] [--limit 10] [--gpu-layers 99]
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EVAL_SLOTS } from '../../frontend/src/eval/cases.ts'

const LETTERS = 'ABCDEFGH'
const INTRO = 'This image shows the design of a mobile wedding invitation.'

export function prompt(slot) {
  const values = Object.keys(slot.options)
  return [INTRO, 'Question: ' + slot.question,
    ...values.map((v, i) => `${LETTERS[i]}) ${slot.options[v]}`),
    'Answer with only the letter of the best option.'].join('\n')
}

/** The option a reply names: the first standalone option letter, else an option quoted word for word. */
export function parseAnswer(slot, reply) {
  const values = Object.keys(slot.options)
  const letter = reply.toUpperCase().match(new RegExp('\\b([' + LETTERS.slice(0, values.length) + '])\\b'))
  if (letter) return values[LETTERS.indexOf(letter[1])]
  return values.find(v => reply.toLowerCase().includes(slot.options[v].toLowerCase())) ?? null
}

export function yesNoPrompt(slot, value) {
  return [INTRO, `Does the design show this: ${slot.options[value]}?`, 'Answer with only yes or no.'].join('\n')
}

/** true for yes, false for no, null when the reply says neither first. */
export function parseYesNo(reply) {
  const word = reply.trim().toLowerCase().match(/\b(yes|no)\b/)
  return word ? word[1] === 'yes' : null
}

/** The slot's answer from its yes/no probes, in option order (the first option is the default). */
export function combineYesNo(slot, probes) {
  const values = Object.keys(slot.options)
  const yes = probes.filter(p => p.yes).map(p => p.value)
  return { answer: yes.length ? values.find(v => yes.includes(v)) : values[0], ambiguous: yes.length > 1 }
}

async function main() {
  const here = dirname(fileURLToPath(import.meta.url))
  const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
  const model = arg('model'), limit = Number(arg('limit', Infinity)), gpuLayers = Number(arg('gpu-layers', 0))
  const ollama = arg('ollama', 'http://localhost:11434'), variant = arg('variant', 'page'), mode = arg('mode', 'choice')
  if (!model) throw new Error('--model is required, e.g. --model qwen2.5vl:3b')
  if (!['choice', 'yesno'].includes(mode)) throw new Error('--mode must be choice or yesno')

  const out = join(here, 'out')
  const { cases, set } = JSON.parse(readFileSync(join(out, 'cases.json'), 'utf8'))
  const file = join(out, 'answers-' + model.replace(/[^\w.-]/g, '_') + '@' + variant + (mode === 'yesno' ? '+yesno' : '') + '.jsonl')
  const earlier = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  // Case ids repeat between sets (case-001...), so resuming over another set would skip the new screenshots.
  const other = earlier.find(a => a.set !== set)
  if (other) throw new Error(`${file} holds answers for case set ${other.set ?? '(unknown)'}, but cases.json is ${set}. Move or delete it first.`)
  const done = new Set(earlier.map(a => a.case + '/' + a.slot))
  // shoot.mjs writes this after the last screenshot, so a matching set means the shots are from this case set.
  const visibilityFile = join(out, 'visibility-' + variant + '.json')
  const visibility = existsSync(visibilityFile) ? JSON.parse(readFileSync(visibilityFile, 'utf8')) : null
  if (visibility?.set !== set) throw new Error(`out/shots-${variant} is not from case set ${set}; run shoot.mjs --variant ${variant} with the same --seed and --count first.`)
  // Slots off that screen are left out of the report, so they are not asked either.
  for (const [id, slots] of Object.entries(visibility.hidden)) for (const slot of slots) done.add(id + '/' + slot)

  async function ask(text, image) {
    const res = await fetch(ollama + '/api/generate', { method: 'POST', body: JSON.stringify({
      model, prompt: text, images: [image], stream: false, keep_alive: '15m',
      options: { temperature: 0, num_predict: 16, num_gpu: gpuLayers },
    }) })
    if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`)
    return ((await res.json()).response ?? '').trim()
  }

  for (const c of cases.slice(0, limit)) {
    const image = readFileSync(join(out, 'shots-' + variant, c.id + '.png')).toString('base64')
    for (const slot of EVAL_SLOTS) {
      if (done.has(c.id + '/' + slot.id)) continue
      const started = Date.now()
      let record
      if (mode === 'choice') {
        const reply = await ask(prompt(slot), image)
        record = { answer: parseAnswer(slot, reply), reply }
      } else {
        const probes = []
        for (const value of Object.keys(slot.options).slice(1)) {
          const reply = await ask(yesNoPrompt(slot, value), image)
          probes.push({ value, reply, yes: parseYesNo(reply), truth: c.truth[slot.id] === value })
        }
        record = { ...combineYesNo(slot, probes), probes }
      }
      appendFileSync(file, JSON.stringify({ set, case: c.id, slot: slot.id, truth: c.truth[slot.id], ...record, ms: Date.now() - started }) + '\n')
      process.stdout.write(record.answer === c.truth[slot.id] ? '+' : '-')
    }
    process.stdout.write(` ${c.id}\n`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
