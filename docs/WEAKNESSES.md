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

**Also found:** a forgotten page is not noticed by itself, and a discount printed "-5,000" is added instead of taken off (a flaw in the app, not fixed yet).

## Does making the rule in a conversation help? Tested on 30 December

**Not enough yet: the marks were missed.** Wrong passes on new papers: 6 of 22 with the simple rule, 6 after the talk with a lazy person, 4 with one who takes the advice. The forgotten last page was solved when the advice was taken. A bug of ours blocked many of the better rules; it is fixed but not tested again. [Details](../eval/results/conversation/README.md).
