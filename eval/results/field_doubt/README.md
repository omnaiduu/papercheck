# Doubt on each value and list: result of 29 December 2026

Plan and marks: `eval/field_doubt/PLAN.md`, pushed before the run (4f42d78). `report.md` is the scorer's output.

**The new reader is far more useful, but it missed three of five marks.** It must not be called proven.

| | Mark | New | Old |
|---|---|---|---|
| Clear receipts answered right | at least 45 of 60 | **44, missed** | 5, missed |
| Clear receipts answered wrong | at most 2 of 60 | 0 | 0 |
| Item row covered, answer "pass" | at most 1 of 40 | **3, missed** | 1 |
| Item row covered, list called found | at most 4 of 40 | 3 | 2 |
| Total covered, answer "pass" | at most 1 of 20 | **3, missed** | 1 |

## What we saw afterwards

- **Covered row, 3 wrong passes** (V19, R93, R184). A cut-off top, a fold and a finger. The model wrote no doubt at all. All three are from the 20 pages where we added a row and covered it, so that the rows in sight still equal the total. On an honest receipt the sum would not match.
- **Covered total, 3 wrong passes** (V42, V72, R98). The model took the same amount from the line "subtotal" or a similar one, although it was told not to. The number is right and printed, but it is not the total. The plan named this weakness before the run.
- **Clear receipts, 16 not answered.** In 14 the model suspected hidden rows: 8 times because of the dataset's own blur above the first item, 6 times because of a cover we had drawn elsewhere, twice even below the total. On the other 2 pages, both of receipt R190, an item name printed on two lines was read as two items, the second without a price. Each page is described in [`docs/blog/TEST_STORY.md`](../../../docs/blog/TEST_STORY.md).
- With the old reader 3 requests timed out, with the new one 1. These count as "not sure".

## A second look, without new model calls (29 December)

The saved answers were replayed through the app's current code: the same verdicts on all 120 pages.

- **Covered total: the cause is a printed subtotal.** Of the 20 pages, 6 print a subtotal. The model took a number from another line on **6 of 6**, and on 0 of the 14 without one, although the cash line of T46 and R69 shows the same amount.
- **3 of 20 is too kind.** Three of the six were stopped only by a doubt about the item list. Replayed with a rule about the total alone ("at most 1,000,000"), **6 of 20 pass**. This uses the same readings; the prompt for such a rule is shorter and was not tried.
- **The amount was right all six times only because subtotal and total were equal** on all six. No page had a covered total with tax added on top. There the same mistake would give a wrong number, and "items add up to the total" would pass because items add up to the subtotal.
- **Covered row: 0 of 20 missed where a real row was hidden, 3 of 20 where we added a row** so that the rest still added up. Too few to say that the difference is real.
- **"Trust the list if it adds up" is a bad fix.** It would clear 4 of the 16 needless "not sure" and turn 12 covered pages (10 rows, 2 totals) into wrong passes.

## Limits

3 against 1 is too few to say that the new reader misses more covered rows. 40 receipts make all 120 pages. The covers are drawn. This ran on a rented copy of the model, not on Cloudflare. These receipts are now seen and cannot prove a further change.

The first try on another provider's machine failed before any page was read ($0.19): its Docker could not pass the GPU on. The run itself cost $0.69. Both machines are confirmed deleted.

Receipts: CORD (Park et al., 2019), CC BY 4.0.
