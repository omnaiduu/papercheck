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

## Can a better rule help?

| Better rule | Should help with | Tested |
|---|---|---|
| **The numbers must match:** items add up to the subtotal, subtotal plus tax equals the total | 1 | Being prepared |
| **Nothing hidden:** the whole receipt must be visible | 1 and 2 | Being prepared |
