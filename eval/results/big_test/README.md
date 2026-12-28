# The big test, 28 December 2026

Qwen3.8-27B FP8 on vLLM 0.35.0, thinking off, one H100. 1,657 requests.

| What | Where |
|---|---|
| Scores on the test papers | `report.md`, `report.json` |
| Scores on the practice papers | `report_practice.md` |
| Which prompt won, and why | `prompt_choice.json` |
| Every raw answer | `answers/` |
| Every prompt, and the right answers | `requests/` |

The big files are packed with `xz`; `xzcat file.xz` shows them. Page images are not included. The build scripts in each `eval/data*` folder make them again.

**To get the same scores again** from the top of the repository:

```bash
mkdir -p /tmp/rescore/r /tmp/rescore/out
D=eval/results/big_test
for f in $D/answers/*.xz; do xzcat $f > /tmp/rescore/r/$(basename $f .xz); done
rm /tmp/rescore/r/01-*
for f in $D/requests/*.xz; do xzcat $f > /tmp/rescore/out/$(basename $f .xz); done
python3 eval/evalkit/evalkit.py score --price-per-hour 3.756 --out /tmp/rescore/out /tmp/rescore/r/*.jsonl
```

What the results mean, including one mistake in our own test, is in the [engineering log](../../../docs/ENGINEERING_LOG.md).
