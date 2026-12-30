# Better rules: result of 30 December 2026

Plan and marks: [`eval/better_rules/PLAN.md`](../../better_rules/PLAN.md), pushed before the run. `report.md` is the scorer's output. One rented machine, deleted and confirmed. 191 of 195 requests answered; 4 of the `elaborate` list timed out and count as "not sure".

**A stricter rule is not a better rule.** One checked rule helped clearly (a forgotten page). One made good receipts fail. The simple rule did best on receipts with tax.

| Weakness | Rule | Wrong pass before | Wrong pass after | Clear papers |
|---|---|---|---|---|
| Last page forgotten (6 bills) | Items add up to the printed total | 6 of 6 | **0 of 6** | 6 of 6 right |
| Total covered or cut off (30 photos) | Three sums must match | 0 of 30 | 0 of 30 | **only 5 of 15 pass** |
| Same | Whole receipt must be visible | 0 of 30 | 0 of 30 | **only 1 of 15 passes** |
| The 9 old failures | Whole receipt must be visible | 6 of 9 | 0 of 9 | 1 of 9 passes (without the rule 6) |

## The marks had a blind spot

All marks were reached, but that says little. On every clear receipt the total was over the limit, so "problem" was right, and a rule that always says "problem" gets full marks. This was noticed after the run. So the saved answers were judged again with a limit of twice the total, where a clear receipt must pass (free, same readings, **not planned before the run**):

| Rule | Clear receipts that pass | Covered or cut, "pass" |
|---|---|---|
| Simple: total at most the limit | **15 of 15** | 2 of 30 |
| Three sums must match | 5 of 15 | 2 of 30 |
| Whole receipt must be visible | 1 of 15 | 0 of 30 |

On these "pass" pages the total given was the real one. Three of the four took it from a card or payment line that prints it; H_V75 is explained below.

## Why

- **"Whole receipt visible?" is answered "no" on 14 of 15 clear receipts.** The dataset blurs the shop name, and the answers name exactly that. So it catches the old failures only because it says no to nearly everything. Not usable in this wording.
- **"Items add up to the subtotal" costs most.** Of the 10 clear receipts that did not pass, 6 had a doubt about the item list, 3 list things without a price, 1 timed out. "Subtotal plus tax equals the total" alone held on all 14 that were answered.
- **With tax on the receipt, the model did not take the subtotal for the total** when asked for the total only: 0 of 30. The mistake we feared did not appear. On 29 December it happened on 6 of 6 pages where subtotal and total were equal. The covers were also darker this time and the prompt was different, so we cannot say which of these made the difference.
- **Asking for more values gave the model more to go wrong with.** Asked for items, subtotal, tax and total together, it gave a covered total on 6 of 15 pages. On 3 of them (V75, T16, T50) that number is printed nowhere else: it must have worked it out, although the prompt forbids it. The numbers were right. On one cut photo (X_T50) it gave the subtotal as the total; the missing tax stopped it.

## Discounts (12 receipts, 7 from one bakery; right answer: pass)

| Rule | Pass | Problem | Not sure |
|---|---|---|---|
| Items add up to the total | 2 | 4 | 6 |
| Items minus discount equal the total | 1 | **6** | 5 |
| The same reading, sign of the discount ignored | **7** | 0 | 5 |

The six needless problems come from our own app: a printed "-5,000" is added.

## Limits

Small groups, drawn covers, one dataset, a rented copy of the model and not Cloudflare. The bills are invented and clean. These papers are now seen and cannot prove a later change.

Receipts: CORD (Park et al., 2019), CC BY 4.0.
