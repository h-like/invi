# Reference-image evaluation results

40 cases (seed1-n40), rendered by invi itself. Each cell is the share of screenshots where the model picked the right option;
✅ means at least 80% and at least 10% points above the baseline (always answering the most common option).
Slots whose place is outside a screenshot are left out of that run; such cells show how many cases remain and their own baseline.

| slot | baseline | gemma3_4b@hero | gemma3_4b@page | moondream@page | qwen2.5vl_3b@hero+yesno | qwen2.5vl_3b@hero | qwen2.5vl_3b@page+yesno | qwen2.5vl_3b@page |
|---|---|---|---|---|---|---|---|---|
| heroLayout | 40% | 40% | 35% | 40% | 45% | 30% | 83% ✅ | 40% |
| fontFamily | 55% | 71% (n=14, base 57%) | 53% | 55% | 43% (n=14, base 57%) | 64% (n=14, base 57%) | 45% | 57% |
| heroFrame | 65% | 17% (n=36, base 64%) | 8% | 5% | 8% (n=36, base 64%) | 17% (n=36, base 64%) | 5% | 10% |
| heroMark | 50% | 15% | 15% | 0% | 33% | 38% | 43% | 40% |
| photoFrame | 57% | 33% (n=36, base 53%) | 23% | 20% | 56% (n=36, base 53%) | 39% (n=36, base 53%) | 57% | 30% |
| typeset | 50% | 56% (n=36, base 53%) | 70% | 50% | 58% (n=36, base 53%) | 89% ✅ (n=36, base 53%) | 53% | 73% |
| headingOrnament | 57% | 21% (n=14, base 79%) | 43% | 43% | 50% (n=14, base 79%) | 21% (n=14, base 79%) | 60% | 43% |
| sheet | 55% | 73% | 75% | 55% | 85% ✅ | 57% | 95% ✅ | 55% |
| texture | 50% | 50% | 50% | 50% | 60% | 57% | 48% | 53% |
| envelope | 50% | 83% ✅ | 68% | 100% ✅ | 65% | 100% ✅ | 90% ✅ | 100% ✅ |

| run | slot answers | unparsed replies | avg seconds per slot | slots passing | yes share* | ambiguous* |
|---|---|---|---|---|---|---|
| gemma3_4b@hero | 336 | 0 | 6.9 | 1 | – | – |
| gemma3_4b@page | 400 | 0 | 6.9 | 0 | – | – |
| moondream@page | 400 | 40 | 0.4 | 1 | – | – |
| qwen2.5vl_3b@hero+yesno | 336 | 0 | 2.3 | 1 | 59% (true 26%) | 56 |
| qwen2.5vl_3b@hero | 336 | 0 | 2.2 | 2 | – | – |
| qwen2.5vl_3b@page+yesno | 400 | 0 | 1.3 | 3 | 60% (true 27%) | 63 |
| qwen2.5vl_3b@page | 400 | 0 | 1.2 | 1 | – | – |

\* yes/no runs only: the share of yes replies (in brackets, the share that should be yes) and slots where several options got a yes.
