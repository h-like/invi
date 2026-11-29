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
node tools/reference-eval/shoot.mjs --count 40 --seed 1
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

`evaluate.mjs` resumes where it stopped (answers are appended to `out/answers-<model>@<variant>.jsonl`).
It runs on the CPU by default because older GPUs make Ollama fail with CUDA errors; pass
`--gpu-layers 99` on a supported GPU.

`out/` (screenshots, raw answers) and `references/` (any real reference images you try
locally) are git-ignored. Real invitations from other services must never be committed.

## Limits

- Screenshots are clean renders, not photos of printed cards or collages of several cards.
  Real references are harder, so these numbers are an upper bound.
- Option descriptions are in English and were checked against the rendered CSS; a vague
  description lowers a slot's score without the model being at fault.
