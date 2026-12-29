# Hidden-number test, 29 December 2026

Qwen3.8-27B FP8 on vLLM, thinking off, one L40S. 90 one-page requests, all answered. Goals were fixed before the run.

| Goal | Reader's own flags | Separate "can it be read?" question |
|---|---|---|
| 0 of 20 damaged pages let through | 0, met | 0, met |
| At least 23 of 25 readable pages with every number right | 20, **not met** | 20, **not met** |

- The model gave no value for any of the 64 hidden numbers. The scorer cannot line up 13 of them because the row count differed. We read those four answers by hand: none contained a number.
- Of the five readable pages that missed the goal: two had every number right but written with commas, which the prompt forbids; two had a see-through stain, where the model marked a legible number as unreadable; one is a real error.
- **The real error:** a delivery note with one row of 67 came back as two rows of 67. Neither method flagged it.

## Limits

20 damaged pages with none missed still allows a true rate of up to about 14%. The damage is simulated and mostly obvious. No page had a whole row removed while the rest looked normal. These papers had been used before. The GPU was not the one used in the big test.

`answers.jsonl` holds the raw answers. Rebuild the report with `python3 eval/visibility/score_both.py eval/results/visibility/answers.jsonl`.
