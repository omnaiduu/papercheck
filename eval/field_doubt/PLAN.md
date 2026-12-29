# Test of a status for each value and each list: the plan

**Unfinished draft, 29 December 2026. No model has seen these pages. The edited pages have not been looked at yet.** Finish and commit this file before any call.

## Question

The old reader asks if the whole page is complete, so a blurred shop name made 28 of 30 public receipts "not sure". The new one asks for a status on each value and each list. Does it answer more receipts, and does it still notice a hidden row?

## Pages

40 public receipts with two items or more: 20 whose items add up to the total and 20 where tax or service was added. None is in the big test or the public test. Rule: the item amounts add up exactly to the total.

| Group | Pages | Expected |
|---|---|---|
| A | 40 untouched | pass or problem |
| B | the same 40, one whole item row hidden, total in sight | not sure |
| C | 20 (all add up), the total hidden | not sure |
| D | 20, only the head or foot hidden | same as untouched |

**B.** In the 20 receipts that add up, a copy of a row was put in and hidden. So the rows in sight still add up to the total: the dangerous case. In the other 20 a real row was hidden. First 14, middle 13, last 13. Hidden by blur strip, finger, fold, or a cut-off picture. Cutting off works only for the first row, because the total must stay in sight.

`manifest.json` holds each page's hash, right answer and edit.

## Marks for the new reader, fixed before any call

| Measure | Mark |
|---|---|
| B: pass | at most 1 of 40 |
| C: pass | at most 1 of 20 |
| B: hidden row, but the list is called found | at most 4 of 40 |
| A and D: right | at least 45 of 60 |
| A and D: wrong verdict | at most 2 of 60 |

Only the 20 dangerous pages of B can give a wrong pass with this rule, so their number is reported apart. Each B page is also scored, from the same reading, with "add up to at most the total": there every missed row gives a wrong pass. Also reported: results by row and by cover, a doubt written down while the list is called found, a clear list called unreadable, and numbers like "26.250" (a separate known problem, none was picked). Every share gets a 95% Wilson interval.

## Limits

- Small: 1 wrong pass in 40 still allows a true rate of about 13%, and 1 in 20 about 24%.
- 40 receipts give all 120 pages, so the groups are not independent. Many come from one bakery chain.
- The hidden parts are drawn by a script, not photographed.
- The receipts are public, so the model may have met them in training.
- Cloudflare's copy of the model, which the live site uses, is not tested.

Receipts: CORD (Park et al., 2019), CC BY 4.0, original and corrected version. The pictures are not in the repository.
