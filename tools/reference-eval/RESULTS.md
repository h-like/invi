# Reference-image evaluation results

40 cases (seed 1), rendered by invi itself. Each cell is the share of screenshots where the model picked the right option;
✅ means at least 80% and at least 10% points above the baseline (always answering the most common option).

| slot | baseline | moondream | qwen2.5vl_3b |
|---|---|---|---|
| heroLayout | 40% | 40% | 40% |
| fontFamily | 55% | 55% | 57% |
| heroFrame | 65% | 5% | 10% |
| heroMark | 50% | 0% | 40% |
| photoFrame | 57% | 20% | 30% |
| typeset | 50% | 50% | 73% |
| headingOrnament | 57% | 43% | 43% |
| sheet | 55% | 55% | 55% |
| texture | 50% | 50% | 53% |
| envelope | 50% | 100% ✅ | 100% ✅ |

| model | questions | unparsed replies | avg seconds per question | slots passing |
|---|---|---|---|---|
| moondream | 400 | 40 | 0.4 | 1 |
| qwen2.5vl_3b | 400 | 0 | 1.2 | 1 |
