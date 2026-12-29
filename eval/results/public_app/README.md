# Public papers: result of 29 December 2026

Plan and pass marks: `eval/public_app/PLAN.md`, committed before the run (577ee95). `report.md` is the scorer's own output. `*-results.jsonl` are the raw answers.

- **Orders: all 4 marks reached.** 47 of 50 right, 0 wrong passes, 0 false alarms, 3 "not sure" (item matching).
- **Receipts: 2 of 4 marks missed.** 0 wrong passes and 0 false alarms, but 28 of 30 "not sure" and 59% of values right (goal 90%). The model alone got 30 of 30.

## Why the receipts failed (looked at after the run)

| Receipts | What happened |
|---|---|
| 2 | right |
| 2 | the request timed out twice, counted as "not sure" |
| 5 | page called incomplete, and values or rows the rule needs were not read |
| 7 | page called incomplete, and amounts like "26.250" could mean two things |
| 14 | page called incomplete, nothing else in the way |

The dataset hides shop names and other details with blur. For 26 of the 28 pages that were read, the model answered `page_complete: no`, mostly naming the header or footer. The app then treats every table on that page as possibly missing rows. The prompt asks only about the values it needs, and the model did not keep to that.

If that flag and the number style were ignored, 21 more receipts would get the right answer and none a wrong one. **This is a guess made after seeing the answers, not a score.** A fix must be tested on other receipts, and must still stop pages where rows really are hidden.

All 28 "wrong" values are item names, mostly a quantity put in front ("1 Choco Melt"). No amount or total was read as a wrong number.

## Limits

The orders are computer-made and clean, and 14 delivery notes were edited by us (without them: 35 of 36). The receipts are real photos. The groups are small. This ran on a rented copy of the model, not on Cloudflare. Papers are public, so the model may have seen them.

Receipts: CORD (Park et al., 2019), corrected version cord-v2-line-items, CC BY 4.0. Orders: three-way-matching-dataset, MIT stated on its page.
