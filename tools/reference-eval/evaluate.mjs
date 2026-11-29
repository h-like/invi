// Asks a local Ollama vision model one multiple-choice question per evaluated slot and
// screenshot, and appends the answers to out/answers-<model>@<variant>.jsonl (re-running resumes).
// Runs on the CPU by default (--gpu-layers 0): older GPUs make Ollama fail with CUDA errors.
// Usage: node tools/reference-eval/evaluate.mjs --model qwen2.5vl:3b [--variant page|hero] [--limit 10] [--gpu-layers 99]
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EVAL_SLOTS } from '../../frontend/src/eval/cases.ts'

const LETTERS = 'ABCDEFGH'

export function prompt(slot) {
  const values = Object.keys(slot.options)
  return ['This image shows the design of a mobile wedding invitation.', 'Question: ' + slot.question,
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

async function main() {
  const here = dirname(fileURLToPath(import.meta.url))
  const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
  const model = arg('model'), limit = Number(arg('limit', Infinity)), gpuLayers = Number(arg('gpu-layers', 0))
  const ollama = arg('ollama', 'http://localhost:11434'), variant = arg('variant', 'page')
  if (!model) throw new Error('--model is required, e.g. --model qwen2.5vl:3b')

  const out = join(here, 'out')
  const { cases } = JSON.parse(readFileSync(join(out, 'cases.json'), 'utf8'))
  const file = join(out, 'answers-' + model.replace(/[^\w.-]/g, '_') + '@' + variant + '.jsonl')
  const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => { const a = JSON.parse(line); return a.case + '/' + a.slot }) : [])

  for (const c of cases.slice(0, limit)) {
    const image = readFileSync(join(out, 'shots-' + variant, c.id + '.png')).toString('base64')
    for (const slot of EVAL_SLOTS) {
      if (done.has(c.id + '/' + slot.id)) continue
      const started = Date.now()
      const res = await fetch(ollama + '/api/generate', { method: 'POST', body: JSON.stringify({
        model, prompt: prompt(slot), images: [image], stream: false, keep_alive: '15m',
        options: { temperature: 0, num_predict: 16, num_gpu: gpuLayers },
      }) })
      if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`)
      const reply = (await res.json()).response ?? ''
      const answer = parseAnswer(slot, reply)
      appendFileSync(file, JSON.stringify({ case: c.id, slot: slot.id, truth: c.truth[slot.id], answer, reply: reply.trim(), ms: Date.now() - started }) + '\n')
      process.stdout.write(answer === c.truth[slot.id] ? '+' : '-')
    }
    process.stdout.write(` ${c.id}\n`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
