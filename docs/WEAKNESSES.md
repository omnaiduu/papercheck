# Where papercheck is weak

One page to look things up. Numbers: [`eval/results/field_doubt`](../eval/results/field_doubt/README.md), 120 photos made from 40 real receipts. We drew the covers ourselves.

**In one line:** the app is weak when a line the rule needs is hidden, but the rest of the paper looks complete.

| # | Weakness | Example | How often | Danger |
|---|---|---|---|---|
| 1 | **Total hidden, subtotal visible.** The AI gives another number as the total | Total under a fold, "SUB TOTAL 53,000" above it. AI says: total 53,000 | 6 of 20. All 6 print a subtotal | Wrong pass |
| 2 | **Item hidden.** The AI does not notice | A finger under the last item. AI says: 3 items, nothing hidden | 3 of 40 | Wrong pass |
| 3 | **Too careful** | The shop details are blurred. The app says "not sure" | 16 of 60 clear photos | Only extra work |

**Why the app does not catch 1 and 2:** the code cannot see the photo. The flag "unreadable" comes from the same AI that made the mistake.

**Not a goal:** fraud. If someone changes a number neatly, the app believes it.

## Can a better rule help? Tested on 30 December

| Better rule | Helps with | Result |
|---|---|---|
| **Items add up to the printed total** | A forgotten last page | **Yes.** Wrong passes from 6 of 6 to 0 of 6 |
| **Items, subtotal, tax and total all match** | A hidden total | **Too strict.** Only 5 of 15 clear receipts pass. The simple rule passes 15 |
| **The whole receipt must be visible** | Hidden lines | **No.** The AI says "not visible" on 14 of 15 clear receipts, because the shop name is blurred |

Weakness 1 did not show up on 15 new receipts with tax: 0 of 30 wrong passes with the simple rule. It was seen where subtotal and total are the same amount. We do not know for sure why. Details: [`eval/results/better_rules`](../eval/results/better_rules/README.md).

**Also found:** a forgotten page is not noticed by itself, and a discount printed "-5,000" is added instead of taken off (a flaw in the app; fixed in the code, not online yet).

## Does making the rule in a conversation help? Tested twice on 30 December

**Only in part: the marks were missed both times.** After our fixes no rule was refused and no agreed check was lost. Wrong passes on the same papers: 6 of 12 with the simple rule, 5 after the talk with a lazy person, 4 with one who takes the advice. Good papers that pass fell from 12 of 14 to 10 and 9; the rest became "not sure".

- **Solved when the advice is taken:** the forgotten last page.
- **Solved when the person says it:** a missing signature.
- **Not solved:** a discount printed in a place that the example papers did not show.
- **New cost:** the AI sometimes adds checks that nobody asked for, and good papers become "not sure".

[Details](../eval/results/conversation/README.md).
