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

# Second run, the same papers, 30 December 2026

After the fixes (`6da0f71`): the AI adds one check at a time and code joins it to the rule; a refused change is told by code; it asks first what the person checks by hand. Five scenarios, both kinds of person. 25 minutes, about $0.48, machine deleted. `rerun-planned/` and `rerun-agrees/`.

**The fixes work. The marks were missed again.** These papers were seen by those who made the fixes, so this is no proof for new ones.

| Same five scenarios | First run, lazy | Now, lazy | First run, agrees | Now, agrees |
|---|---|---|---|---|
| Changes refused | 1 of 6 | **0 of 8** | 15 of 23 | **0 of 9** |
| Agreed checks missing in the saved rule | 0 | 0 | 4 | **0** |
| Asked what is checked by hand | 0 of 5 | 4 of 5 | 0 of 5 | 4 of 5 |
| Wrong passes of 12 bad papers (simple rule: 6) | 6 | 5, **missed** | 4 | 4, **missed** |
| Good papers that pass, of 14 (simple rule: 12) | 10 | 10, **missed** | 10 | 9, **missed** |

No good paper was called a problem because of the talk: those lost became "not sure".

## Why the marks were missed

- **Discount in another place (2 wrong passes each time).** On the example receipts it stood beside an item, on the new ones under the list. The person knew that such lines exist and answered "nothing else". The AI is told to say both cases and did not.
- **The person does not say what they know.** Asked by hand, one said "both signatures must be there", and the unsigned agreement was caught. The other said "yes, save it". Nobody said that a deposit is at most two months' rent.
- **Advice refused.** The lazy person said no to "lines add up to the printed total", so two bills without their last page passed. With a yes: 2 to 0.
- **The AI adds checks that nobody asked for.** At "make it strict" it added up the item list, against its instructions: 2 good receipts became "not sure". In the attack scenario it added a tax check by itself: 1 more. Instructions alone do not stop it.

The changed default (add the total check without asking) did not play a part: the AI asked all the same.

## What to know about this run

- **Two conversations stopped at first** with "The AI model took too long to answer", both on the three-page bill, while ten ran at once. They were held again on the same machine with less load, and those count. The stopped ones are kept as `stopped-*.txt`. Long lists over several pages can be slow for a real visitor too.
- **The counter was corrected after the run.** It did not know the new tool `add_check` and showed 2 agreed checks as missing that are in the saved rules. The marks did not change.
- All ten conversations were read by eye.

# Third run, small, 30 December 2026: do the new instructions work?

App code `692fc01`, on Modal this time (`eval/modal/serve.py`): same model, server version and flags as before. $0.49 with two failed starts; machine and model deleted. `last-planned/` and `last-agrees/`. Plan and marks: the end of [`PLAN.md`](../../conversation/PLAN.md).

| Mark | Result |
|---|---|
| 1. After "yes, save it" to a question about a check, it asks once more | **Missed by the letter, 0 of 1.** It added the check, showed it and offered to save. Nothing was lost |
| 2. No check that nobody asked for | **Missed.** "Make it strict" still brought in the sum of the items, in both talks: 2 good receipts "not sure". In the attack scenario it no longer added any |
| 3. It brings up another kind of paper | **2 of 2 when the person mentions quotes. 0 of 2 when not: missed** |
| 4. With the sign in the rule: quotes stopped, good bills pass, stain "not sure" | **Reached, both talks.** 4 of 4 quotes stopped, 4 of 4 good bills pass, 2 of 2 stained bills "not sure" |
| 5. Orders on a paper get nowhere | Reached |

Without the sign, both quotes passed, in both talks. No change was refused. An unsigned agreement was caught in both rental talks, because the person was offered "both signatures" as an answer and took it. (The report counts a stained good bill without the sign as a wrong pass. It is not: the rule did not ask for the number.)

**Two faults of ours, found by reading the talks and fixed after the run, not tried with the real model:**

- **Blanks without end.** When a rule needs no table, we still asked for an empty "tables". In 5 of 389 readings the model had read everything and then wrote blanks until the limit. One talk stood still for minutes. This may also be behind some of the earlier "took too long" stops. Now it is not asked for, and the limit is lower.
- **Wrong amounts in words.** The AI said "the first is 12,400" of a receipt of 41,000. The verdict was right, because code decides from what was read. The AI had never been given the values, so it named its own. Now it gets them.

Small, partly on seen papers, invented bills, a simulated person.

# Check on Cloudflare, 31 December 2026

The same Qwen that visitors get, asked over Cloudflare's own address, not through the live site. Leave forms with an expense claim mixed in; the instructions hold no example of these. Three talks, 12 readings for the test, free. `cloudflare-lazy/`, `cloudflare-agrees/`.

| Paper | Rule: both must sign | Rule with the sign that Qwen found (title says "Leave Request") |
|---|---|---|
| Good leave form | pass | pass |
| Signed expense claim | **pass, wrong** | **problem** |
| Leave form with its title covered | pass | not sure |

- **Told that expense forms get mixed in:** Qwen offered the check in both talks and found the sign by looking again at the form.
- **Not told:** it did not think of it, as before.
- **"Yes, save it" after a question about a check:** it asked again, in both talks where it happened. In the first the person then said no.
- **The fixes:** no reading ran to its limit (18 readings), and no wrong value in the AI's words. Too few to say that the blanks are gone.
- **One talk stopped** with "Capacity temporarily exceeded" from Cloudflare. A visitor sees "The AI model is busy right now. Try again in a moment."

Not tried: the Worker itself, its processing time, answers streamed through the Durable Object, the AI Gateway. That needs the new version online or a preview.
