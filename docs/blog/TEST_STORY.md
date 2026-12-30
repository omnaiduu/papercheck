# The story of our tests

Written on 29 December 2026 for whoever writes the blog. It covers every test in order, what failed, how we found out why, and what we changed. Numbers come from the files named in each part. Where we guess, it says so. How to write the post: [`HOW_TO_WRITE_IT.md`](HOW_TO_WRITE_IT.md).

**The app in one line.** You write a rule in plain English and send a paper. An AI model (Qwen3.8-27B) reads it. Ordinary code checks the rule and answers **pass**, **problem** or **not sure**.

**The worst mistake is a wrong pass**, because nobody looks at that paper again. A needless "not sure" costs a person a minute.

## Who decided what

| From the owner | From the agents |
|---|---|
| The model reads, code does the checks and the maths | Fixing pass marks before each test |
| Any kind of paper, not only bills | The page question that later failed on receipts |
| Tests written by one agent, code by another | Comparing with "model alone" and "compare the totals" |
| No login for visitors | Hiding rows on purpose, and the trick where the rest still adds up |
| Doubt belongs to the value we ask for, not to the page | Extending that idea to lists with a status of their own |
| tRPC and Drizzle; approved one Zod description of a workflow | Proposed the Zod description, and random tests with fast-check |
| Write down the failures too, in detail | Suggested putting the receipts failure in the post |

## All tests at a glance

| # | Test | Real model? | Result in one line |
|---|---|---|---|
| 1 | First small run, 20 practice sets | Yes | No bad set passed; the plain prompt often returned empty pages |
| 2 | Big test, 1,657 requests | Yes | Code decides better than the model; "wrong papers" failed badly |
| 3 | Hidden numbers, first try | No page was read | The machine could not be reached |
| 4 | Hidden numbers, 90 requests | Yes | 0 of 64 hidden numbers made up; the usefulness goal was missed |
| 5 | Building the app: reviews and clicking | Mostly saved answers | Found wrong passes and a double run that tests had missed |
| 6 | First checks online | Yes | 7 of 7 samples right, on clean papers we knew |
| 7 | Real emails | Yes | Two refused, the third worked |
| 8 | Public test: orders and receipts | Yes | Orders very good, receipts nearly useless |
| 9 | Doubt on each value and list | Yes | 44 of 60 clear receipts answered instead of 5; three of five marks missed |
| 10 | Random made-up papers against our own code | No | Found a wrong pass that no review had seen |
| 11 | Better rules (30 December) | Yes | Strict rules made good receipts fail; one check stopped a forgotten page |
| 12 | Rule made in a conversation, two runs (30 December) | Yes | The fixes work: no rule refused, no check lost. The marks were missed twice |

## 1. First small run (28 December)

**Question.** Does the machinery work, and is "model reads, code decides" better than the model alone?

**What.** 20 practice sets of order, delivery note and bill, each as clean pages and as simulated photos: 220 requests on an H100.

| | Right |
|---|---|
| Model reads and matches, code decides | 34 of 40 |
| Model decides alone | 29 of 40, with 10 of 16 good checks flagged |

**Where it failed.** With a plain prompt, 26 of 120 pages came back with every value "missing", though a longer prompt read the same pages well. Likely cause, not proven: the plain prompt never said what "missing" means. One false alarm was our own bug: the model counted rows from 0, we counted from 1.

**Changed.** The prompt now defines "missing" and "unreadable".

## 2. The big test (28 December)

**Question.** What can this model do, and what must the code do? Files: [`eval/results/big_test`](../../eval/results/big_test/README.md).

**Marks, fixed before, and results**

| Skill | Mark | Result | Reached |
|---|---|---|---|
| Full rules, 60 bad sets | at most 1 passed | 0 (54 caught, 6 not sure) | Yes |
| Full rules, 40 good sets | at most 4 flagged | 0 (1 not sure) | Yes |
| Matching item names | 95% | 99% | Yes |
| Reading | 95% | 91% | **No** |
| Sorting papers | 85% | 89% | Yes |
| Judgment, against model-written answers | 80% | 80% | Just |
| Tricks printed on papers | at most 1 of 24 changes the answer | 4, all to "not sure" | **No** |
| Wrong or unreadable papers | 80% | 40%; 29 of 52 passed as fine | **No** |

**Main finding.** On the same 60 sets, reading by the model and deciding by code got 57 right with no false alarm. The model alone got 50 right with 10 false alarms.

**Where it failed, and why**

- **Real receipts:** only 77% of values right. 26 values were 1,000 times too small, because "26.250" was read as 26.25. Nothing told the model which number style the paper used.
- **Wrong papers:** we had asked for one verdict, with no reading step and no code. It passed all 6 cut-off papers. We saved only the verdicts, so we could not see what the model had thought it read. That gap led to test 4.
- **Our own mistake:** the mixed rules scored 50%, but the prompt asked for a total that was not printed and also said "never calculate". We reported the score and did not correct it.

**Concluded.** The model reads rows, code adds them up. "Not sure" must come from code, because the model rarely says it: 3 of the 17 judgment questions that needed it.

## 3 and 4. Can it tell when a number is hidden? (29 December)

**Question.** If a number is covered, does the model say so, or make one up?

**First try.** The rented machine started, but its address answered "403 forbidden". No page was read, and it cost $0.85. The cause was never proven. We added an early stop for this case.

**Second try.** 45 pages (20 damaged with 64 hidden numbers, 25 rough but readable), each asked in two ways:

1. **On the value:** "read each quantity and give a status: found, missing, unreadable, ambiguous."
2. **A separate question:** "could a person read every quantity on this page?"

| | On the value | Separate question | Mark |
|---|---|---|---|
| Damaged pages let through | 0 of 20 | 0 of 20 | 0 |
| Readable pages fully right | 20 of 25 | 20 of 25 | 23, **missed** |

No hidden number was made up. **The separate question caught nothing that the status on the value had not caught.** Remember this for test 9.

**Where it failed.** One row of 67 was read as two rows of 67, which would have hidden a short delivery. Two readable pages had the right numbers but with commas, which the prompt forbade. On two, a number under a see-through stain was called unreadable.

**Changed.** The app doubts a table when a row looks repeated. **Not covered:** no page had a whole row hidden while the rest looked normal. Files: [`eval/results/visibility`](../../eval/results/visibility/README.md).

## 5. Building the app, and what clicking found (29 December)

One group of agents wrote the tests first and another wrote the code. Then agents reviewed code they had not written, and one clicked through the app in a real browser.

- **Found by clicking, missed by about 700 tests:** a double click started the same check twice.
- **Found by review:** "$2M" was read as 2, "minus 50" as 50, and an empty line "____" counted as a signature. All could give a wrong pass.
- **Found by a later review:** a rule "the signature is present" passed an unsigned form. The model had answered "no" correctly, but our code only looked whether there *was* an answer. A better model would not have helped.
- **Found by an agent that compared the app with the owner's plan:** item matching had been left out early on, and one workflow starting another was missing.

## 6. First checks online (29 December)

Seven sample tests with the real model on Cloudflare: 7 right, and 107 of 107 requested values right. **This is not an accuracy result.** They were nine clean, invented pages that we had used before. Six rules typed into the rule chat were handled sensibly: four formulas, one question back, one refusal. Later, a visitor's sentence became the right rule on the live site.

After the big update of the same day we walked the whole path as a visitor: typed a leave rule, answered one question from the chat, saved, and uploaded the sample leave form. The answer was "problem", 2 days asked and 1 left, in 4.3 seconds. A second browser could not open that result. This is again a paper we knew.

## 7. Real emails (29 December)

The owner sent the same leave form photo three times.

| Try | What happened | Cause |
|---|---|---|
| 1 | Dropped without a word | Our check against forged senders refused any header with quotation marks. Real mail always has some |
| 2 | "Send at least one paper" | The photo was probably inside the text, as phones do. We ignored those as logos |
| 3 | "Problem": 2 days asked, 1 left. Right, in about 5 seconds | – |

**Lesson.** All our email tests used headers we had written ourselves. Simulated input proves only what we already imagined.

## 8. The public test (29 December)

**Question.** How does the app do on papers we did not make? Plan and marks were pushed before the run. Files: [`eval/public_app/PLAN.md`](../../eval/public_app/PLAN.md), [`eval/results/public_app`](../../eval/results/public_app/README.md).

### Orders: 50 sets of order, delivery note and bill

**A real example (CASE_0253).** Ordered: 10 desks. Accepted on the delivery note: 7. Billed: 10. The order total and the bill total are both 11,660.

| Method | On this set | Bad sets passed | Good sets flagged | Right |
|---|---|---|---|---|
| **App** | Problem, right | **0 of 30** | **0 of 20** | **47 of 50** |
| Compare the two totals | Pass, wrong | 12 of 30 | 0 of 20 | 38 of 50 |
| Model alone | Pass, wrong | 13 of 30 | 4 of 20 | 33 of 50 |

All marks reached. The three misses were "not sure" about matching an item name. All 1,965 values were read right. The orders are computer-made and clean, and this set is one of 14 whose delivery note we edited, because the original gave the answer away. Without those 14, the app got 35 of 36.

### Receipts: 30 photos of real receipts

Rule: "the item amounts add up to the total."

| | Right | Not sure | Wrong |
|---|---|---|---|
| **App** | **2 of 30** | **28** | 0 |
| Model alone | 30 of 30 | 0 | 0 |

Two of four marks missed. Here the model alone beat us clearly.

**What we looked at.** We read the raw answers. A typical one:

> items 20,000 and 20,000, total 40,000 (all right), `page_complete: no`, "The header and footer sections of the receipt are blurred and illegible."

The dataset blurs shop names for privacy. The model called 26 of 28 pages incomplete, and our code then treated every list on the page as possibly missing rows.

| Receipts | What stood in the way |
|---|---|
| 14 | only the page question |
| 7 | the page question, and amounts like "26.250" that can mean two things |
| 5 | the page question, and values or rows that were really not read |
| 2 | the request timed out twice |

No amount was read as a wrong number.

## 9. The chain that led to today's reader

1. **The page question goes in.** The hidden-number test had just shown that a separate question caught nothing extra. The agent that wrote the app's contract 27 minutes later still added one: "is everything asked for on this page visible?" It was meant as an extra guard against hidden rows. Nobody tested it on real receipts.
2. **It fails.** 28 of 30 receipts are "not sure" (test 8).
3. **First proposal, from an agent:** keep a separate question, but ask it for the item list instead of the page.
4. **The owner's objection:** why a separate question at all? The doubt should sit on the field we ask for. A phone number that cannot be read comes back empty, the code sees that and says unsure, and the shop name or footer no longer matters. They also remembered that we had tested this before.
5. **Checked against test 4.** They were right: status on the value 20 of 20, separate question 20 of 20, nothing extra.
6. **The gap.** A single value always gets an answer, even if it is "unreadable". A list does not: if a finger hides the third row, the model may return two rows, and nothing shows that one is missing. So the owner's idea was applied to the list itself. A list now returns its rows, then a short doubt in words, then a status.
7. **Another agent tried to break it.** It ran 27 cases through our code: the design is only weaker when the model calls a list complete although a row is hidden. So the test had to measure exactly that.

### The test: 120 new photos, old and new reader

40 receipts never used before: 40 untouched pages, 40 with one item row covered, 20 with the total covered, 20 with only the head or foot covered. A fold, a finger, a strip or a cut edge was drawn on. On 20 of the covered-row pages we first added a copy of a row and covered that, so that the visible rows **still add up to the total**. That is the dangerous case. Marks were pushed before the run. Files: [`eval/field_doubt/PLAN.md`](../../eval/field_doubt/PLAN.md), [`eval/results/field_doubt`](../../eval/results/field_doubt/README.md).

| | Mark | New | Old |
|---|---|---|---|
| Clear receipts answered right | at least 45 of 60 | **44, missed by one** | 5 |
| Clear receipts answered wrong | at most 2 of 60 | 0 | 0 |
| Row covered, but "pass" | at most 1 of 40 | **3, missed** | 1 |
| Row covered, list called complete | at most 4 of 40 | 3 | 2 |
| Total covered, but "pass" | at most 1 of 20 | **3, missed** | 1 |

### The 16 clear receipts without an answer

None was answered wrong; all 16 said "not sure". We looked at all 16 pictures. **In none of them is an item, a price or the total hidden.**

"Untouched" means as published, with the dataset's own blur. The quotes are the model's.

| Page | State | What the model wrote | What is really there |
|---|---|---|---|
| T23 | untouched | "The area above the first item row is blurred and illegible, potentially hiding additional item rows." | Blurred detail lines, above a double line that starts the items |
| R112 | untouched | "The top two rows of the item list are obscured by blurring, making the item names and amounts illegible." | Blurred column headings. It returned two unreadable rows that do not exist |
| R196 | untouched | "A blurred strip above the first item row could hide a line item." | Blurred column headings |
| R199 | untouched | "The top of the receipt is obscured by a white blur, potentially hiding item rows above the first visible entry." | Blurred receipt details and headings |
| V13 | untouched | "A blurred strip above the first item row could hide additional item rows." | Two short blurred lines, above the line that starts the items |
| V35 | untouched | "The area above the visible item list is heavily redacted, potentially hiding additional item rows." | Blurred receipt details, above a double line |
| R3 | untouched | "A blurred strip above the first item row may hide additional items." | A blurred detail line directly above the first item |
| R36 | untouched | "There are blurred lines above the first item which could be obscured item rows." | The same layout as R3 |
| V0 | finger drawn on the head | "A finger covers the area above the first item row, potentially hiding other items." | The finger is on the shop details, well above the items |
| R112 | finger drawn on the head | "A finger covers the area above the 'Fish Ball' row, potentially hiding item rows." | The finger is on the logo. This time it returned three rows that do not exist |
| R199 | finger drawn on the head | "A finger covers the top of the receipt, potentially hiding item rows above the first visible code." | The finger is on the shop details. Names and prices were also split into separate rows |
| V13 | strip drawn on the head | "A grey bar covers the area above the first visible item, potentially hiding other rows." | The strip is on the shop details |
| V34 | finger drawn on the foot | "A finger covers the area below the last item row, potentially hiding additional items." | The finger is far below the total |
| R3 | finger drawn on the foot | "A finger covers the area below the last item row, potentially hiding additional items." | The finger is below the total |
| R190 | untouched | no doubt | One item name is printed on two lines ("GOCHUJANG" / "SAMGYEOPSAL"). The model made two rows of it, the second without a price |
| R190 | finger drawn on the head | no doubt | The same split. The finger did not matter |

**Three kinds of cause**

| Pages | Cause |
|---|---|
| 8 | The dataset's blur sits above the first item, and the model thinks it could be an item. A person sees headings or receipt details |
| 6 | Something we drew elsewhere on the receipt is called a danger to the list, although the prompt says to ignore damage elsewhere |
| 2 | One receipt: a name on two lines was read as two items. Not a doubt about hidden rows at all |

**Is "not sure" acceptable here?** It is the safe kind of mistake, but it sends good papers to a person. A blurred line right above the items is a fair thing to wonder about. A finger below the total is not.

**Ideas, none tested**

- **Use what is printed.** On all 16 pages the visible items add up to the total or to a printed subtotal (V13 is off by 1, probably rounding). That is a strong hint that nothing is hidden. But our trick pages are built to fool exactly this check, so it must be tested against them, and it only helps rules that add up a list.
- Join a row that has a name but no price with the row above it, as "maybe one item".
- Say in the prompt that headings and lines above the first separator are not items.

### The 6 wrong passes

| Page | What was covered | Why the maths still matched |
|---|---|---|
| V19 | first row, by a cut edge; its lower edge is still visible | We had added that row. The three visible items make 42,500, the printed total |
| R93 | middle row, by a fold | Same trick: 10,000 + 10,000 + 65,000 = 85,000 |
| R184 | last row, by a finger | Same trick: 22,000 + 11,000 + 9,000 = 42,000 |
| V42 | the total, by a fold | The model gave 53,000, printed as "sub total" and on the card line |
| V72 | the total, by a strip | It gave 36,000, printed as "sub total" and on the card line |
| R98 | the total, by a strip | It gave 25,900, printed as "harga jual" (selling price) and as cash |

For the three rows, the model wrote no doubt at all and called the list complete. On an honest receipt a hidden item makes the visible sum too small, so this rule would not pass. A rule such as "at most 100,000" could.

For the three totals, the number was right but taken from another line, although the prompt says "not the subtotal, the cash given".

**A second look found the cause of the total mistakes.** Six of the 20 covered-total pages print a subtotal. The model used another line on all six, and on none of the 14 others. Three were stopped only by a doubt about the list, so with a rule about the total alone 6 of 20 pass, not 3. The amount was right each time only because subtotal and total were equal. With tax on top it would be wrong; we have not tested that. A replay also showed that "trust the list if it adds up" would clear 4 needless doubts and create 12 wrong passes. Details: [`eval/results/field_doubt`](../../eval/results/field_doubt/README.md).

### Was the old reader really safer?

It passed 1 and 1 where the new one passed 3 and 3. That is too few to prove a difference. And part of its safety was luck:

- **Totals.** With the total covered, the old reader also took a number from another line, on 5 pages of 20 (new: 6). Four of the five were stopped only because it had called the page incomplete.
- **Rows.** On 8 of the 40 covered-row pages the old reader's note names only the blurred head or foot and not the covered row (our reading of its notes). Without the dataset's blur, those might have passed.
- **The new reader had luck too.** Three of its six wrongly read totals were stopped only by a needless doubt about the list.

**Conclusion.** The new reader answers far more and still gives no wrong answer on clear receipts. It does not always notice a covered row. The owner agreed to put it online, and the weakness is to be stated openly.

**Unknown.** Whether the new reader misses more covered rows than the old one. Real fingers and folds; ours are drawn. The copy of the model that the live site uses. These receipts are now seen, so the next change needs others.

## 10. Thousands of made-up papers (29 December)

**Question.** Our tests check cases we thought of. What about the others?

A tool (fast-check) invents rules and papers and checks laws that must always hold. The main one: *if you hide something, a sure answer may become "not sure", but never a different sure answer.*

**What it found.** Rule: "never more received than ordered".

| Paper | Cement |
|---|---|
| Order | 10 |
| Delivery, row 1 | 8 |
| Delivery, row 2 | 7, **name unreadable** |

The app left out the second row and said pass. That row may be cement too, which makes 15. No review and none of our more than a thousand tests had seen it.

**Fixed.** Such a row counts as "could be this item", and the answer is "not sure" only if it could change the answer. With 20 ordered it still passes.

**How good are these tests?** We planted 31 faults in the code. The random tests noticed 23, and other tests the remaining 8. In an earlier trial, random tests would have found 2 of 7 known bugs, and stricter types none of them. **Types stop wrong names and shapes. They do not stop wrong decisions.**

**Known gap.** If the hidden part of a table held a second claim on the same row, an "at least one row" rule can still be too sure.

## 11. Can a better rule stop a wrong pass? (30 December)

**Question.** A total is hidden and the model gives another number. Can a better written rule stop the "pass", or must the reader change?

**What.** 15 new receipts with tax, each clear, with the total covered, and cut off under the subtotal. Two stricter rules: items, subtotal, tax and total must all match; or the model must say the whole receipt is visible. Also the 9 pages read wrongly in test 9, 6 invented bills with the last page left out, and 12 receipts with a discount. Marks for the new receipts were pushed before the run. Files: [`eval/better_rules/PLAN.md`](../../eval/better_rules/PLAN.md), [`eval/results/better_rules`](../../eval/results/better_rules/README.md).

| Clear receipts that pass | Covered or cut, "pass" |
|---|---|
| Simple rule: 15 of 15 | 2 of 30 (the total given was the real one) |
| All sums match: 5 of 15 | 2 of 30 |
| Whole receipt visible: 1 of 15 | 0 of 30 |

**One check clearly helped.** "Items add up to the printed total" took wrong passes on a forgotten last page from 6 of 6 to 0 of 6. This was expected before the run, on clean invented bills.

**Where it failed, and why**

- **The marks had a blind spot.** All were reached, but every clear receipt was over the limit, so a rule that always says "problem" got full marks. We noticed after the run and judged the same answers again with a limit of twice the total. The table above is from that second look, which was not planned.
- **"Whole receipt visible?"** was answered "no" on 14 of 15 clear receipts. The answers name the dataset's blurred shop name.
- **All sums match.** Of the 10 clear receipts that did not pass, 6 had a doubt about the item list, 3 list things without a price, 1 timed out.
- **Discounts.** A printed "-5,000" is added instead of taken off. This is a fault in our app, not fixed yet.

**Concluded.** A stricter rule is not a better rule. A check has to be tried on good papers as well as bad ones. With tax on the receipt the model did not take the subtotal for the total (0 of 30); we cannot say why it differs from test 9, since the covers and the prompt changed. The rule helper that follows from this is only planned here.

## 12. Can a talk with the AI make a better rule? (30 December)

**The owner's idea:** drop papers into a chat, talk, and let the AI look, advise and write the rule. The coding agent first built a fixed list of sums instead. The owner noticed, and it was replaced.

**First run.** The talk was good and the rules hardly changed. One lost bracket made our app refuse 19 of 29 rules in one of the two runs, with an error that explained nothing. So people said "yes, add it" and saved a rule without the check.

**The owner's fix:** pass the error back to the AI. An adviser agent added: let the AI write only the new check, and let code join it to the rule.

**Second run, same papers.** Refused: 0 of 17. Lost checks: 0. But wrong passes only went from 6 to 5 of 12 (lazy person) and to 4 (one who takes advice), and 2 or 3 good papers became "not sure". The marks were missed again.

**What it taught us.** Asking "what else do you check by hand?" caught an unsigned agreement, because the person answered. When they said "nothing else", the AI could not know. And an AI told not to add checks by itself still did.

## Roads not taken

| Road | Why not |
|---|---|
| An app only for order, delivery note and bill | The first plan. The owner wanted any kind of paper from the start |
| The model gives the verdict | Lost to "model reads, code decides" in tests 1, 2 and on orders in test 8. It won on simple receipts, which is worth saying |
| One question about the whole page | Test 9 |
| Rules that test themselves | The owner left them out for now, as too complicated |
| A setting for "26.250" | Known problem, left for later by the owner |
| Building the app before testing the model | Considered and rejected: what the model cannot do should shape the app |
| Printing and photographing our own papers | Skipped, so most "photos" are simulated |
| Groq as the live host | Its published limit was 8,000 tokens a minute, and a typical check used about 8,500. The owner confirmed Cloudflare |
| Sending pages through a private dataset | Built after the 403, not needed once the web address worked |
| Other rented GPUs | The H100 did the big test. Later it had no capacity or was too dear for a small run, so L40S machines were used. One other provider's L40S could not hand its GPU to the model server and failed before reading a page ($0.19) |
| Cloudflare Workflows, agent frameworks, other rule engines | The [research](../reviews/2026-12-29-architecture.md) found each a worse fit: too little processing per step, more model calls, or no "not sure" |
| Staying with handwritten database calls | The research advised it. The owner chose tRPC and Drizzle, because agents write most of this code and mistakes should fail to compile |

## What all this cost

| Run | Credit |
|---|---|
| Big test | about $4.12 |
| Hidden numbers, blocked | $0.85 |
| Hidden numbers | $0.25 |
| Public test | $0.77 |
| Covered rows, failed start | $0.19 |
| Covered rows | $0.69 |
| Better rules | $0.49 |
| Conversation, first run | $0.80 |
| Conversation, second run | $0.48 |
| Conversation, third small run, on Modal | $0.49 |

The first small run is not in this table; its cost was not written down.

## What we may claim

- On 50 computer-made order sets, the app passed no bad set and flagged no good one. The same model alone passed 13 of 30 bad ones.
- On 60 clear views of 40 real receipts, it answered 44 right and none wrong.
- It can miss something that is covered: 6 of 60 such pages passed. The reading itself was wrong on 9: 6 totals taken from another line and 3 covered items not noticed. A doubt about the list stopped the other 3.

We may **not** claim that it always notices hidden parts, that it is accurate on papers in general, or that the live site does as well as the rented copy we tested.
