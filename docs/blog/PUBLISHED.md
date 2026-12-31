<!-- Copy of the post at https://omnaidu.com/blog/papercheck, published 31 December 2026. The site holds the original. -->

Here is a receipt from my tests. Two lines of cake, 20,000 a line, and a total of 40,000. The rule was that the items must add up to the total. The AI read all three numbers correctly, and my app still answered **Not sure**. The reason was the shop name at the top. It was blurred.

I had built an app that could catch a bad bill and could not approve a cake. This is how I fixed that, and what I could not fix.

(When I say "we", I mean me and the AI agents that wrote most of the code and ran the tests. The decisions were mine.)

[Try the live demo](https://papercheck.omnaidu.com) · [Code on GitHub](https://github.com/omnaiduu/papercheck)

*The film is an animation with invented papers, 53 seconds, no sound.*

:::callout{tone="result" title="In short"}
- **What I built:** papercheck. You write a rule in plain English, send a PDF or a photo, and get Pass, Problem or Not sure.
- **What I used:** the Qwen 3.8 27B model to read the papers, ordinary TypeScript code to decide, all on Cloudflare.
- **What happened:** on 50 computer-made order sets it passed none of the 30 bad ones, while the same model alone passed 13. On real receipts it first failed badly. After a fix it got 44 of 60 readable photos right and none wrong. It can still be fooled when the total itself is covered.
:::

## Seven desks arrived, the bill says ten

One of our test sets orders 10 desks. The delivery note says 7 were accepted, but the bill still asks for all 10. (The set is computer-made, and we edited the note.)

:::demo{src="/files/uploads/197c54a2-papercheck-desks.mp4" poster="/files/uploads/1b5cc7b0-papercheck-desks.webp" loop="true" alt="An order, a delivery note and a bill. The totals match, but 10 desks are billed and only 7 were accepted. The answer is Problem."}
The order and the bill agree on 11,660. The delivery note does not. Redrawn from a computer-made set.
:::

A person who compares only the two totals will pay it. Reading three papers line by line is dull.

My idea was to write the rule once in plain English, such as "never bill more than was accepted", and let software check every set. Not sure goes to a person. The worst mistake is a wrong pass, where a bad paper is marked Pass, because nobody looks at it again.

## The AI reads, the code decides

It is tempting to simply ask an AI model for the answer. From the start I split the job instead. The model only reads, matches item names and answers narrow yes or no questions. Ordinary code does the maths and gives the verdict.

:::steps
1. You describe the rule in plain English. It becomes a small formula in JSON, and you approve it.
2. Code looks at the formula and lists the values it needs from the paper.
3. The model reads each page. Every value comes back with a status: found, missing, unreadable or unclear.
4. Code runs the formula and answers Pass, Problem or Not sure.
:::

**Why Qwen 3.8 27B?** It reads images, its published results on short documents were strong, and its weights are open. So I could test on a rented GPU the same model that Cloudflare runs for the live app. I did not hold a contest: our tests ran only this model. In our biggest test it matched 99% of item names but read 91% of the values, under our mark of 95%.

To check the split, we wrote down pass marks before the run (the scores that count as a success) and ran 50 sets of order, delivery note and bill through the app, the same model judging alone, and code that only compares the two totals.

| 50 order sets | My app | Model alone | Compare totals |
| --- | ---: | ---: | ---: |
| Bad sets passed, of 30 | **0** | 13 | 12 |
| Good sets flagged, of 20 | **0** | 4 | **0** |
| Sets answered right | **47** | 33 | 38 |

The app's three misses were all "Not sure" about an item name. These orders are computer-made and clean, though, and 14 delivery notes gave the answer away until we edited them.

## Then real receipts broke it

We took 30 photos of real receipts from a public set. The rule: the items must add up to the total. My app answered only 2 of them and said "Not sure" to the other 28, while the same model, asked alone, got all 30 right.

That is useless. On the cake receipt, the raw answer said:

> The header and footer sections of the receipt are blurred and illegible.

The public set blurs shop names for privacy. My app was asking the model, "is everything on this page visible?" When the model said no, the code took this to mean that item rows might be missing, and refused to decide. This happened on 26 of the 28 pages that were read.

:::figure{src="/files/uploads/eb24104e-papercheck-shop-name.webp" alt="A cafe receipt with a blurred shop name. The AI read 20,000, 20,000 and 40,000, and the app answered Not sure."}
All three numbers are clear. The app said "Not sure" because of the blur at the top. Receipt: CORD (Park et al., 2019), CC BY 4.0.
:::

An agent had added that page question as a guard against hidden rows, 27 minutes after our own test had shown that such a question caught nothing extra.

## Put the doubt on the value

An agent proposed asking the same question about the item list only. I asked why we needed a separate question at all. The doubt should sit on the thing we ask for. If the total cannot be read, the total itself comes back marked unreadable, and a blurred shop name changes nothing.

:::demo{src="/files/uploads/9e0d2d2b-papercheck-doubt.mp4" poster="/files/uploads/7a2ad472-papercheck-doubt.webp" loop="true" alt="A receipt with a blurred shop name. First the doubt covers the whole receipt and the answer is Not sure. Then each amount is read by itself and the answer is Pass."}
The doubt moves from the page to the value. Drawn to show the idea.
:::

A list is harder: if a finger hides the third row, the model may return two rows, with nothing to show that one is gone. So each list now comes back with its rows, any doubt in a few words, and a status of its own.

We tested this on 120 new photos made from 40 receipts, with folds, fingers, strips and cut edges drawn on. There was a trap too: on 20 pages we added a copy of a row and covered it, so the rows in sight still added up.

On the 60 pages where nothing important was hidden, the new reader answered **44 right and none wrong**. The old one had answered 5.

It had a price. With a covered item row, 3 of 40 pages passed, and with a covered total, 3 of 20. The old reader, which refused almost everything, had let through only 1 of each. The new one missed three of our five marks. I still put it online, with the weakness stated openly.

## The fold hid the total. The model answered anyway

On one of those pages a fold covers the total. The model still answered "total: 53,000, found". That amount is printed on two other lines, the subtotal and the card payment. The items add up to it, so my app said Pass.

:::demo{src="/files/uploads/70967e97-papercheck-fold.mp4" poster="/files/uploads/d44e4bf6-papercheck-fold.webp" loop="true" alt="A receipt photo with a fold over the total. The AI answers total 53,000, found. That number is printed on two other lines, and the app says Pass."}
The total is under the fold. We drew the fold; the answer is the real one. Receipt: CORD, CC BY 4.0, edited.
:::

This was not a one-off. Six of the pages with a covered total also had a subtotal printed, and on all six the model took another line. On the 14 pages without a subtotal it never did. All six amounts were even right, but only because subtotal and total happened to be equal. Later we tried 15 new receipts where tax makes the two differ, 30 pages with the total covered or cut off. There the model did not make this mistake once when asked for the total alone. We do not know why.

My code never sees the photo, and the word "found" comes from the same model that made the mistake.

## A stricter rule was not the answer

Could a stricter rule catch what the model missed? One rule made the receipt check itself: items, subtotal, tax and total must all match. Another asked whether the whole receipt was visible. Both reached every mark.

Then we saw a hole in our own test. Every clear receipt was over the limit, so a rule that always says "Problem" would get full marks. We judged the saved answers again, with a limit that every clear receipt should pass. (We had not planned that check.)

| Rule | Clear receipts that passed, of 15 |
| --- | ---: |
| The total is under the limit | **15** |
| All the sums must match | 5 |
| The whole receipt must be visible | 1 |

The whole-receipt question failed on the blurred shop name again. One check did earn its place: "items add up to the printed total" stopped all 6 invented bills that had their last page left out.

## So I let people talk their rule out

A person cannot guess which check is too strict, or write a good rule in one sentence. So my next idea was a chat. You drop in a few papers, say what you want, and the AI looks, asks and suggests checks.

:::demo{src="/files/uploads/8a04cc5c-papercheck-chat.mp4" poster="/files/uploads/1608fbee-papercheck-chat.webp" loop="true" alt="The AI suggests the check Title contains Leave. Code joins it to the rule and tries it on two leave forms. After a click on Save, a signed expense claim gets Problem."}
The AI suggests one check. Code joins it and tries it. Your click saves it.
:::

Behind it is a small agent (a model that uses tools in a loop), built on the Vercel AI SDK, with at most five steps a turn. The split is the same as before:

| The AI may | Only code may |
| --- | --- |
| Ask one question at a time | Refuse a change that is not a valid rule |
| Suggest one check, or take one out | Join that check to the rule |
| Look at a page again | Run the rule on your papers and give the verdicts |
| Ask to save | Save, and only after your click |

**Why one check at a time?** At first the AI rewrote the whole rule for every change. It often lost one bracket in the long formula, and my app refused the change with an error that explained nothing. So a person could say yes to a check and save a rule without it.

I had the error passed back to the AI. An adviser agent had a better idea: the AI writes only the new check, and code joins it. On the same scenarios, refused changes went from 16 of 29 to 0 of 17.

The rules it made were still below our marks. Of 12 bad papers, the simple rule passed 6. After the chat it passed 5 when the person waved advice away, and 4 when they took it. (An AI played both people, on papers already seen.) The AI also slipped in a check that nobody had asked for, and two good receipts became "Not sure".

Most of what was left was not a reading problem. The rule was missing something that the person had not said, or had refused. One person, asked what else they check by hand, named both signatures, and an unsigned agreement was caught. Another just said to save it.

## A quote walked in as a bill

This is the film at the top. In one test the rule was "our bills, at most 50,000", and we sent in quotes as well. A quote only offers a price. They passed, because the rule had never asked what the paper was.

My idea was that a rule should also say what the right paper has on it. When the person mentioned that quotes get mixed in, the AI saw numbers starting with "INV-" on the good bills and asked about them. This is the check it added, as the app stores it:

```json
{ "and": [
  { "present":  { "field": "invoice.number" } },
  { "contains": [ { "field": "invoice.number" }, { "const": "INV-" } ] }
] }
```

No number on the paper is a Problem. A number that cannot be read is Not sure.

In two talks over the same papers it stopped both quotes, passed both good bills, and marked the one with a stain on its number "Not sure". But that test had a hole: the instructions to the AI already used "INV-" as their example.

So we tried a case the instructions did not mention, a signed expense claim among leave forms. The plain rule, "both must sign", passed it. Told that expense claims get mixed in, the AI looked at the forms again and picked the title. On the live site it answered:

:::figure{src="/files/uploads/7a0ec620-papercheck-expense-claim.webp" alt="papercheck result: Problem. The title printed at the top is EXPENSE CLAIM, which does not contain Leave. Both signatures are there."}
Both people signed. It is still not a leave form. A form with a stain on its title came back as "Not sure".
:::

In another talk the person turned the check down, and the expense claim passed. And when nobody mentioned wrong papers, the AI did not think of them.

## Where I stopped

I stopped adding features and drew one line: if the answer is not on the paper, it is not the app's job. It cannot know that a signature is forged or a bill was already paid.

So papercheck is a demo where a person makes the last decision, and it should not approve payments. [Try it](https://papercheck.omnaidu.com), there is no login. It runs on a free plan, so if the chat is used up for the day, open one of the ready samples. What visitors make is deleted after 24 hours. Other visitors can see the rules you save (not your papers), so do not write anything private in them.

## What I would tell a friend

**Let the model read and let code decide.** On our orders, the same model went from 13 wrong passes to none.

**Put the doubt on the value.** An app that doubts the whole page helps nobody.

**Try every rule on good papers too.** Our strictest rules looked perfect until we asked how many honest receipts they let through.

## What comes next

I would have the model also return the words printed beside a number, such as "SUB TOTAL", so that code can notice when it is the wrong line. We have not tried that yet.

The live app also needs a test on new papers and real photos. Papers we have already seen cannot prove the next change.

## Setup and method

| | |
| --- | --- |
| Model | Qwen 3.8 27B, thinking off. Workers AI on Cloudflare in the app, vLLM on rented GPUs (Brev, Modal) for most tests |
| Cost and time | Roughly 140 to 230 of Cloudflare's "neurons" a page, and 10,000 a day are free. About 3 seconds for a form on the live site. The rented GPUs for all tests came to about \$9 |
| Orders | 50 sets from a public computer-made dataset, 14 delivery notes edited |
| Receipts | Real photos from [CORD](https://github.com/clovaai/cord) (CC BY 4.0). Covers drawn by us |
| Other papers | Invented by us: forms, bills, quotes. The people in the chat tests were played by an AI |
| Scoring | Verdict compared with the known answer. Pass marks mostly written down before the run |
| Code checks | 1,569 automated tests pass (code, not the model's reading) |
| Who did what | AI agents wrote most of the code, ran the tests and helped write this post. I made the decisions |

## Limits

- **The groups are small.**
- **Much is computer-made or drawn**, including the orders and every finger and fold.
- **Some tests reused papers**, so they say little about new ones. The order test ran before the receipt fix and was not repeated.
- **Most numbers come from a rented copy of the model**, not from the live site.
- **It can pass a paper wrongly.** If a needed line is hidden and the rest looks complete, a person should look.

**Tools:** TypeScript · Cloudflare Workers · Hono · tRPC · React · TanStack · D1 · Drizzle · R2 · Durable Objects · Workers AI · Qwen 3.8 27B · Vercel AI SDK · shadcn/ui · Email Routing · Vitest · vLLM · Brev · Modal

The [repository](https://github.com/omnaiduu/papercheck) has the plans, results and failures in full.
