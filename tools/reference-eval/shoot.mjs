// Renders evaluation cases with invi's own renderer and screenshots them with headless Edge/Chrome.
// Needs the frontend dev server: npm --prefix frontend run dev -- --host localhost
// Usage: node tools/reference-eval/shoot.mjs [--count 40] [--seed 1]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateCases } from '../../frontend/src/eval/cases.ts'

const here = dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const count = Number(arg('count', 40)), seed = Number(arg('seed', 1))
const origin = arg('origin', 'http://localhost:5173')
const browser = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync)
if (!browser) throw new Error('Edge or Chrome is needed for screenshots.')

const out = join(here, 'out'), shots = join(out, 'shots')
mkdirSync(shots, { recursive: true })
const cases = generateCases(count, seed)
writeFileSync(join(out, 'cases.json'), JSON.stringify({ seed, cases }, null, 2))
for (const c of cases) {
  const url = origin + '/eval.html?case=' + encodeURIComponent(JSON.stringify(c.suggestion))
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=390,1500',
    '--virtual-time-budget=8000', '--screenshot=' + join(shots, c.id + '.png'), url], { stdio: 'ignore' })
  process.stdout.write('.')
}
console.log(`\n${cases.length} screenshots in ${shots}`)
