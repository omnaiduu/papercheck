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

## Limits

3 against 1 is too few to say that the new reader misses more covered rows. 40 receipts make all 120 pages. The covers are drawn. This ran on a rented copy of the model, not on Cloudflare. These receipts are now seen and cannot prove a further change.

The first try on another provider's machine failed before any page was read ($0.19): its Docker could not pass the GPU on. The run itself cost $0.69. Both machines are confirmed deleted.

Receipts: CORD (Park et al., 2019), CC BY 4.0.
