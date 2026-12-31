# First draft, not used. The published post: PUBLISHED.md

**Title options**

1. My app beat the AI on orders. Then a blurred shop name beat my app.
2. The AI reads, the code decides, and where that still goes wrong
3. A stricter rule is not a better rule

---

# My app beat the AI on orders. Then a blurred shop name beat my app.

A receipt has two items, 20,000 and 20,000. The total says 40,000. The rule is: the item amounts must add up to the total.

The AI read all three numbers correctly. My app answered "not sure".

Why? The receipt comes from a public set where shop names are blurred for privacy. The AI wrote: "The header and footer sections of the receipt are blurred and illegible." So it said the page was not complete. My code took that to mean that item rows might be missing, and it refused to decide.

[PICTURE: that kind of receipt, with the blurred shop name above clear items and total. Credit: CORD (Park et al., 2019), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/]

This happened again and again. On 30 receipts my app answered 2. The same AI model, asked alone, got all 30.

## The idea

The app is called papercheck. You write a rule in plain English and send a paper. An AI model reads the values from it. Ordinary code checks the rule and answers **pass**, **problem** or **not sure**.

The worst mistake is a wrong pass, because nobody looks at that paper again. A needless "not sure" costs a person a minute.

Here is a case. A shop orders 10 desks. The delivery note says 7 were accepted. The bill asks for 10. The order total and the bill total are the same, 11,660. If you only compare the two totals, all is well. The code compares quantities, so it says "problem".

[PICTURE: order, delivery note and bill for the 10 desks, side by side. Credit: three-way-matching-dataset, MIT stated on its page. Say that we edited the delivery note.]

## It worked on orders

We tested 50 sets of order, delivery note and bill. We fixed the pass marks before the run.

| Method | Bad sets passed | Good sets flagged | Right |
|---|---|---|---|
| My app | 0 of 30 | 0 of 20 | 47 of 50 |
| Compare the two totals | 12 of 30 | 0 of 20 | 38 of 50 |
| The AI model alone | 13 of 30 | 4 of 20 | 33 of 50 |

The three misses were "not sure" about matching an item name. These orders are made by computer. We edited 14 of the delivery notes, including the desk one, because they gave the answer away. Without those 14, the app got 35 of 36.

## It failed on receipts

Then came the 30 receipts. My app passed nothing wrong and flagged nothing wrong. But it answered "not sure" 28 times. Two of four pass marks were missed.

We opened the raw answers. The AI had called 26 of 28 pages incomplete, mostly naming the blurred header or footer.

The extra question, "is everything on this page visible?", was added by an AI agent as a guard against hidden rows. We already had a test that said such a question caught nothing extra. It went into the app 27 minutes after that test. We had not listened to our own result, and nobody tried the question on real receipts.

## Put the doubt on the value

The agent's first fix was to ask a separate question about the item list instead of the page. I asked why we needed a separate question at all. The doubt should sit on the thing we ask for. If a phone number cannot be read, it comes back marked unreadable, and the shop name no longer matters.

A list is harder. If a finger hides the third row, the AI may return two rows, and nothing shows that one is missing. So each list now returns its rows, then any doubt in words, then a status.

We tested it on 120 new photos made from 40 receipts. We drew the covers ourselves: a fold, a finger, a strip or a cut edge. We also set a trap. On 20 pages we added a copy of a row and covered it, so the rows in sight still added up to the total.

The new reader answered 44 of 60 clear receipts, against 5 before, with none wrong. But it missed three of five marks: 44 where we wanted 45, and too many wrong passes on covered pages. I still agreed to put it online, with the weakness stated openly.

One wrong pass: a fold hides the middle row. The rows in sight say 10,000, 10,000 and 65,000, which makes the printed total of 85,000. The AI wrote no doubt at all.

[PICTURE: receipt R93 untouched beside R93 with the fold. Credit: CORD (Park et al., 2019), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/, edited by us]

## Where it is still weak

**The app is weak when a line the rule needs is hidden and the rest of the paper still looks complete.**

This does not take fraud. Picture a photo that ends just under "SUB TOTAL", or a thumb on the total.

**Where it held.** In an earlier test, the AI made up none of 64 hidden quantities. In the receipt test it doubted the list on 37 of 40 pages with a covered item.

**A covered total.** On 6 of 20 such pages the AI gave a number from another line as the total. All 6 print a subtotal. None of the other 14 pages did this. With a rule about the total only, all 6 would pass.

[PICTURE: receipt V42, the total under a fold, "SUB TOTAL 53,000" above it. Credit as above, edited by us]

[PICTURE: receipt R199, "GROSS TOTAL" above a finger. Credit as above, edited by us]

**A covered item.** On 3 of 40 pages it said nothing was hidden, and all 3 passed. All three were trap pages. We do not know why it missed them.

**Why the code cannot catch this.** The code never sees the photo. The flag that says "unreadable" comes from the same AI that makes the mistake. When it takes the subtotal for the total, it also says "found".

**What luck hid.** On all 6 pages the subtotal and the total were the same amount. The number was right by chance. We later tried 15 new receipts with tax, each with the total covered and also cut off under the subtotal. The AI did not take the subtotal for the total: 0 of 30. The covers were darker and the request was different, so we cannot say why.

It is also not a fraud detector. If someone changes a number neatly, the app believes it.

## Can a better rule fix it?

On 30 December we tried stricter rules. We expected them to win. A receipt can check itself: the items should add up to the subtotal, and subtotal plus tax should be the total. Another rule asked the AI whether the whole receipt was visible.

Both reached every mark we had fixed. Then we saw that the marks had a blind spot. On every clear receipt the total was over the limit, so "problem" was the right answer. A rule that always says "problem" would get full marks.

So we judged the saved answers again with a limit every clear receipt should pass. We did not plan this before the run.

| Rule | Clear receipts that pass |
|---|---|
| Simple: the total is at most the limit | 15 of 15 |
| Items, subtotal, tax and total must all match | 5 of 15 |
| The whole receipt must be visible | 1 of 15 |

The strict rules made good receipts fail. The AI said "not visible" on 14 of 15 clear receipts, again naming the blurred shop name. It was the same blur that stopped the first receipt test.

[PICTURE: one clear receipt that the simple rule passes and the strict rule does not. Credit: CORD (Park et al., 2019), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/]

One check did clearly help. We made 6 bills of three pages and left the last page out. "Items are at most the limit" passed all 6. "Items add up to the printed total" passed none, because the total was on the missing page. It answered "not sure". These bills were invented and clean, and we expected this result before the run.

[PICTURE: a three page sample bill with page 3 removed. Our own invented bill]

The same test showed a bug of ours. A discount printed as "-5,000" gets added instead of taken off. It is fixed in the code now, not online yet.

## Can a talk make a better rule?

Trying rules on good papers gave me an idea. You drop a few papers into a chat and say what matters. The AI looks, recommends a check and writes the rule. Code still decides.

The first test went badly. The AI's advice was good, but it often lost one bracket in a long formula. My app refused the rule and gave an error that explained nothing. So a person could say "yes, add it" and save a rule without that check.

I had the error passed back to the AI. An adviser agent added a better idea: let the AI write only the new check, and let code join it to the rule. On the same papers, refused rules went from 16 of 29 to 0 of 17.

It still missed my marks. Of 12 bad papers, the simple rule passed 6. After the talk it was 5 with a lazy person and 4 with one who takes advice. Two or three good papers became "not sure".

The best moment was a plain question: "Is there anything else you check by hand?" One person said both signatures must be there, and an unsigned agreement was caught. The other did not say it, and it passed.

The persons were played by an AI, and we had already seen these papers. So this shows that the fix works, not that the chat is good on new papers. It is not online yet.

## The bug only random papers found

We also let a tool invent thousands of rules and papers. One law must always hold: if you hide something, a sure answer may become "not sure", but never a different sure answer.

It found this. The rule: never more received than ordered. The order says 10 of cement. The delivery note has a row of 8, and a row of 7 whose name cannot be read. The app left out the second row and said pass. But that row may be cement too, which makes 15.

No review and none of our more than a thousand tests had seen it. It is fixed.

## What I would tell others

- **Fix pass marks before the run.** Then check that a silly answer cannot reach them.
- **Save the raw answers.** That is how we found the blurred header.
- **Test with things you did not make.** Our own clean samples looked fine.
- **Try a stricter rule on good papers**, not only on bad ones.

## Who did what

AI agents wrote most of the code and ran the tests. I made decisions such as: the AI reads and code decides, tests are written by one agent and code by another, and the doubt belongs to the value. Agents proposed fixing pass marks before each test, the trap rows and the random tests. The page question that failed was theirs too. An AI also wrote the first draft of this post.

## What it cannot do

The groups here are small. The receipt covers were drawn by us. The numbers come from a rented copy of the model, not from the live site. The papers are public, so the model may have seen them, and papers we have tested cannot prove the next fix.

So I do not say it always notices a hidden line. It does not. When the answer matters and part of the paper is covered or cut off, a person should look.

---

For checking, not for the post

Short names: TS = `docs/blog/TEST_STORY.md`, PA = `eval/results/public_app/`, FD = `eval/results/field_doubt/`, BR = `eval/results/better_rules/`, W = `docs/WEAKNESSES.md`, LOG = `docs/ENGINEERING_LOG.md`.

| Number or claim | Source |
|---|---|
| 20,000 + 20,000 = 40,000, the quoted header sentence | TS, test 8 |
| 2 of 30 app, 30 of 30 model alone, 28 not sure, 2 of 4 marks missed | PA README.md, report.md |
| 26 of 28 pages called incomplete | PA README.md |
| 10, 7, 10 desks; 11,660; delivery note edited | TS, test 8 |
| 50 sets; 0, 12, 13 of 30; 0, 0, 4 of 20; 47, 38, 33 of 50; 3 not sure | PA report.md |
| 14 edited, 35 of 36 | TS, test 8; PA README.md |
| Marks fixed before the run | TS, tests 8 and 9 |
| 27 minutes; agent added the question; owner's objection | TS, part 9; LOG, 29 December |
| 120 photos, 40 receipts, 20 trap pages | TS, part 9 |
| 44 of 60 (wanted 45), 5 before, 0 wrong, three of five marks missed | FD README.md |
| Owner agreed to put it online | TS, part 9 |
| R93: 10,000 + 10,000 + 65,000 = 85,000, no doubt written | TS, "The 6 wrong passes"; FD README.md |
| 0 of 64 hidden quantities made up | TS, test 4 |
| 37 of 40 doubted | FD report.md ("B: not sure") |
| 6 of 20, all 6 print a subtotal, 0 of 14; all 6 pass with a total-only rule | FD README.md, second look; W |
| V42 53,000; R199 "GROSS TOTAL" above a finger | TS; HOW_TO_WRITE_IT.md |
| 3 of 40, all trap pages (V19, R93, R184) | FD README.md |
| Subtotal equal to total on all 6 | FD README.md |
| 15 receipts with tax, 0 of 30, darker covers, other prompt | BR README.md, report.md |
| All pre-set marks reached; blind spot; re-judged after the run | BR README.md |
| 15 of 15, 5 of 15, 1 of 15 | BR README.md, second table |
| "Not visible" on 14 of 15 | BR README.md, report.md |
| 6 bills, 3 pages; 6 of 6 wrong passes to 0 of 6, "not sure"; expected before the run | BR README.md, report.md; `eval/better_rules/PLAN.md` |
| Discount bug, fixed in code, not online | BR README.md; W; LOG, 30 December |
| Cement 10, 8, 7; more than a thousand tests; fixed | TS, test 10 |
| Conversation: 16 of 29 to 0 of 17 refused, 6 to 5 and 4 of 12, 12 to 10 and 9 of 14 | `eval/results/conversation/README.md` |
| Who did what | TS, "Who decided what" |

**For the owner to check before using**

- `HOW_TO_WRITE_IT.md` says a photo cut off under the subtotal is an example, not a test, and that tax on top is not tested. Both were tested on 30 December, so the draft says so.
- One thing the repo does not record as a number: on the 6 complete bills the items do add up to the total. I added up the saved readings (`BR 06-m_read-results.jsonl`) and they do. The complete bills were all over the limit, so this test did not show a complete bill passing. The post does not claim it.
