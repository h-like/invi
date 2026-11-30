// Renders evaluation cases with invi's own renderer and screenshots them with headless Edge/Chrome.
// Needs the frontend dev server: npm --prefix frontend run dev -- --host localhost
// Usage: node tools/reference-eval/shoot.mjs [--count 40] [--seed 1] [--variant page|hero]
//   page: the whole top of the page, 390x1500 at 1x (thin rules end up a pixel or less once a model scales it down)
//   hero: only the first screen, 390x844 at 2x, so details reach the model larger
// Besides the screenshots it writes out/visibility-<variant>.json: per case, the slots whose
// place starts below that screen, which report.mjs leaves out of that variant's scores.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { caseSet, generateCases } from '../../frontend/src/eval/cases.ts'

const here = dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const count = Number(arg('count', 40)), seed = Number(arg('seed', 1))
const origin = arg('origin', 'http://localhost:5173')
const VARIANTS = { page: { size: '390,1500', scale: 1 }, hero: { size: '390,844', scale: 2 } }
const variant = arg('variant', 'page')
if (!VARIANTS[variant]) throw new Error('--variant must be one of ' + Object.keys(VARIANTS).join(', '))
const browser = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync)
if (!browser) throw new Error('Edge or Chrome is needed for screenshots.')

// Headless Edge screenshots an error page and exits 0 when the server is down, so check first.
const probe = await fetch(origin + '/eval.html').catch(() => null)
if (!probe?.ok || !(await probe.text()).includes('EvalPage')) throw new Error(`The frontend dev server does not serve ${origin}/eval.html. Start it first.`)

const out = join(here, 'out'), shots = join(out, 'shots-' + variant)
mkdirSync(shots, { recursive: true })
const cases = generateCases(count, seed)
writeFileSync(join(out, 'cases.json'), JSON.stringify({ seed, set: caseSet(seed, count), cases }, null, 2))
const flags = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=' + VARIANTS[variant].size, '--virtual-time-budget=8000']
const hidden = {}
for (const c of cases) {
  const url = origin + '/eval.html?case=' + encodeURIComponent(JSON.stringify(c.suggestion))
  // The page marks itself ready (fonts and images in) and lists the slots it cannot show.
  const dom = execFileSync(browser, [...flags, '--dump-dom', url], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })
  const body = dom.match(/<body[^>]*>/)?.[0] ?? ''
  if (!body.includes('data-ready="1"')) throw new Error(`${c.id} did not finish rendering; check the dev server and ${url}`)
  hidden[c.id] = (body.match(/data-hidden="([^"]*)"/)?.[1] ?? '').split(' ').filter(Boolean)
  execFileSync(browser, [...flags, '--force-device-scale-factor=' + VARIANTS[variant].scale, '--screenshot=' + join(shots, c.id + '.png'), url], { stdio: 'ignore' })
  process.stdout.write('.')
}
writeFileSync(join(out, 'visibility-' + variant + '.json'), JSON.stringify({ set: caseSet(seed, count), hidden }, null, 2))
const left = Object.values(hidden).flat().length
console.log(`\n${cases.length} screenshots in ${shots}; ${left} slot answers fall outside the screen and are left out`)
