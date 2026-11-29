# Reference-image evaluation results

40 cases (seed 1), rendered by invi itself. Each cell is the share of screenshots where the model picked the right option;
✅ means at least 80% and at least 10% points above the baseline (always answering the most common option).

| slot | baseline | gemma3_4b@hero | gemma3_4b@page | moondream@page | qwen2.5vl_3b@hero+yesno | qwen2.5vl_3b@hero | qwen2.5vl_3b@page+yesno | qwen2.5vl_3b@page |
|---|---|---|---|---|---|---|---|---|
| heroLayout | 40% | 40% | 35% | 40% | 45% | 30% | 83% ✅ | 40% |
| fontFamily | 55% | 68% | 53% | 55% | 43% | 50% | 45% | 57% |
| heroFrame | 65% | 18% | 8% | 5% | 8% | 18% | 5% | 10% |
| heroMark | 50% | 15% | 15% | 0% | 33% | 38% | 43% | 40% |
| photoFrame | 57% | 33% | 23% | 20% | 60% | 35% | 57% | 30% |
| typeset | 50% | 53% | 70% | 50% | 60% | 85% ✅ | 53% | 73% |
| headingOrnament | 57% | 43% | 43% | 43% | 50% | 43% | 60% | 43% |
| sheet | 55% | 73% | 75% | 55% | 85% ✅ | 57% | 95% ✅ | 55% |
| texture | 50% | 50% | 50% | 50% | 60% | 57% | 48% | 53% |
| envelope | 50% | 83% ✅ | 68% | 100% ✅ | 65% | 100% ✅ | 90% ✅ | 100% ✅ |

| model | slot answers | unparsed replies | avg seconds per slot | slots passing | yes share* | ambiguous* |
|---|---|---|---|---|---|---|
| gemma3_4b@hero | 400 | 0 | 6.8 | 1 | – | – |
| gemma3_4b@page | 400 | 0 | 6.9 | 0 | – | – |
| moondream@page | 400 | 40 | 0.4 | 1 | – | – |
| qwen2.5vl_3b@hero+yesno | 400 | 0 | 2.0 | 1 | 60% | 59 |
| qwen2.5vl_3b@hero | 400 | 0 | 1.9 | 2 | – | – |
| qwen2.5vl_3b@page+yesno | 400 | 0 | 1.3 | 3 | 60% | 63 |
| qwen2.5vl_3b@page | 400 | 0 | 1.2 | 1 | – | – |

* yes/no runs only: the share of yes replies (the true share is 27%) and slots where several options got a yes.
