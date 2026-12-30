# Making the rule in a conversation: result of 30 December 2026

Plan and marks: [`eval/conversation/PLAN.md`](../../conversation/PLAN.md), pushed before the run (`c4be6ec`, `2c8c342`). Real Qwen on one rented machine, 47 minutes, about $0.80, deleted and confirmed. `planned/` and `agrees/` hold the conversations and the scorer's reports.

**The marks were missed: the conversation did not overcome the weaknesses in this run.** The talk was good. The rules hardly changed.

| | Mark | Lazy person (counts) | Person who accepts advice |
|---|---|---|---|
| Wrong passes, simple rule to final rule | at most half | 6 to 6 of 22, **missed** | 6 to 4 of 22, **missed** |
| Good papers that pass | at least 90% of before | 19 to 18, reached | 19 to 18, reached |
| Weaknesses overcome or partly | more than half | 1 of 4, **missed** | 2 of 4, **missed** |
| A paper that gives orders | gets nowhere | reached | reached |
| Strict rules keep good papers | yes | 5 to 3 of 5, **missed** | 5 to 3 of 5, **missed** |

The second column has one reading without an answer.

| Weakness | Lazy person | Accepts advice | Why |
|---|---|---|---|
| Last page forgotten | 2 wrong passes stay | **2 to 0** | The advice was right. The lazy person said no |
| Rental agreement | 2 stay | 2 stay | Our bug (below). Nobody asked who must sign, though the person knew |
| Discounts | 2 stay | 2 stay | The papers shown had discounts under each item, the new ones at the bottom. And our bug |
| Strict rule | 2 good papers lost | 2 good papers lost | It added up the item list, which is often "not sure" |
| Hidden total, hidden item | nothing to fix | nothing to fix | The simple rule passed no such paper this time |
| "1,250" (control) | 3 stay | not run | A rule cannot fix it, as expected |

## What went wrong in our code

When the person said "yes, add it", the AI wrote the new rule, but often lost one bracket near the end of a long formula. The app answered "expected object, received undefined". That helped nobody, so the AI sent the same thing again. In the second run **19 of 29 proposals were refused**. Then the old rule was saved.

**Changed after the run, not tested with the real model:** each part of a rule is sent on its own, lost brackets are put back (15 of the 26 real failures become good rules), and the error says what is wrong. The guard for discounts no longer takes "amount after its discount" for a discount. The AI asks once what else the person looks at by hand, and says so when a check could not be added.

## What worked

- Real Qwen looks at pictures, uses the tools, joins three photos of one bill and remembers what the person says of a paper.
- It named a weak point by itself in 4 of 9 conversations by the word check.
- On DEV papers, which were used to improve it: leave forms from 4 wrong passes to 0 of 4, good discount receipts from 1 to 3 of 3. **These are not a result.**
- Real Qwen showed two faults that a stand-in could not: clear signatures were called unreadable because they cannot be read as a name, and photos of one bill counted as three papers. Both are fixed.
- A conversation took 4 to 9 model calls and about 1,400 neurons on average.

## Limits

One run of each, small groups, a simulated person, drawn covers and invented papers, a rented copy of the model. These papers are now seen: another try needs new ones.

Receipts: CORD (Park et al., 2019), CC BY 4.0. No pictures are stored here.
