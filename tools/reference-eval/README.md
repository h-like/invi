# Reference-image evaluation (stage B)

Can a small local vision model read invi's design choices back from a picture of an
invitation? This decides whether "start from a reference image" gets an in-browser AI step
(stage C) on top of the colour analysis that ships today (`frontend/src/editor/referenceLook.ts`).

It is a development tool only: nothing here runs in the service, and no image leaves this PC.

## How it works

1. **Cases with an exact answer key.** `frontend/src/eval/cases.ts` draws random designs
   (preset, hero layout, font, and one value per evaluated part, each uniformly among what can
   show with that layout). They are built with `applySuggestion`, the same path the editor uses.
2. **Screenshots by invi itself.** `frontend/eval.html` renders a case as a guest sees it (the
   envelope above the page when it is on). `shoot.mjs` captures each with headless Edge/Chrome,
   390×1500. There is no third-party artwork; the photo is a drawn stand-in (`src/eval/cover.svg`).
3. **Multiple choice per slot.** `evaluate.mjs` asks the model one question per slot with
   visually described options (A, B, C…) and records the letter it picks.
4. **Report.** `report.mjs` writes `RESULTS.md`: per-slot accuracy next to the majority-class
   baseline. A slot passes at ≥80% and ≥10 points above that baseline.

Stage C goes ahead only if a model of about 1 GB or less passes at least three slots.

## Run it

```powershell
npm --prefix frontend run dev -- --host localhost
```

```powershell
node tools/reference-eval/shoot.mjs --count 40 --seed 1 --variant page
```

```powershell
node tools/reference-eval/shoot.mjs --count 40 --seed 1 --variant hero
```

```powershell
ollama pull qwen2.5vl:3b
```

```powershell
node tools/reference-eval/evaluate.mjs --model qwen2.5vl:3b
```

```powershell
node tools/reference-eval/report.mjs
```

`shoot.mjs` also writes `out/visibility-<variant>.json` (slots whose place is below that
screen), which `evaluate.mjs` does not ask about and `report.mjs` leaves out. The eval page
pins the clock and waits for its fonts, so the same seed gives the same pages (only the wax
seal's shading can differ by a few pixels between runs).

`evaluate.mjs` refuses to run unless that visibility file is from the current `cases.json`
(so screenshots from another seed or count are never scored), and resumes where it stopped
(answers are appended to `out/answers-<model>@<variant>.jsonl`, tagged with the case set; it
refuses to resume over answers from another set). `report.mjs` marks runs that did not answer
everything as partial, and they never pass. `evaluate.mjs` runs on the CPU by default because older GPUs make Ollama fail with CUDA errors; pass
`--gpu-layers 99` on a supported GPU.

`out/` (screenshots, raw answers) and `references/` (any real reference images you try
locally) are git-ignored. Real invitations from other services must never be committed.

## Findings (2026-11-29, 40 cases, seed 1, CPU only)

Full table: [RESULTS.md](RESULTS.md). Models: moondream (1.7 GB), qwen2.5vl:3b (3.2 GB),
gemma3:4b (3.3 GB); variants `page` / `hero`, modes multiple choice / yes-no.

- **Only one combination passes three slots:** qwen2.5vl:3b, whole page, yes/no questions
  (hero layout 83%, paper edge 95%, envelope 90%). Every other run passes two or fewer.
- **The envelope is the most reliable read** (large, distinct object): it passes in five of the
  seven runs. Frame rules and emblems stay below the baseline everywhere; paper texture (best 60%
  against 50%), heading ornaments (60% against 57%) and photo frames (56% against 53%) get a
  few points above it at best, far from passing.
- **Models lean towards "there is a decoration".** In yes/no mode on the whole page qwen says
  yes to 60% of probes where 27% are true; in multiple choice it picks the same decorated
  option for most screenshots of a slot.
- **Cropping to the first screen at 2x does not fix that.** It newly passes the name typesetting
  for qwen multiple choice (73% to 89%) and the envelope for gemma3:4b (68% to 83%), but qwen
  yes/no drops from three passing slots to one. Crop scores count only slots whose place is on
  that screen (body font and heading ornaments start below it in 26 of 40 cases).
- gemma3:4b passes fewer slots than qwen and is about 5x slower on this CPU (it re-reads the
  image for every question). moondream produces degenerate text here.

**Decision for stage C:** not met. The rule was a model of about 1 GB or less passing three
slots; the best result needs a 3.2 GB model, and these are clean renders, so real references
would score lower. An in-browser model is not worth shipping for now. Worth keeping in mind:
yes/no probes for a few large features (envelope, hero layout, paper edge) could back the
"pick the elements you like" flow as pre-ticked suggestions if a smaller model reaches this level.

## Limits

- Screenshots are clean renders, not photos of printed cards or collages of several cards.
  Real references are harder, so these numbers are an upper bound.
- Option descriptions are in English and were checked against the rendered CSS; a vague
  description lowers a slot's score without the model being at fault.
