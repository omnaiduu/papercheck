# What we stopped, what we do, and why

Decided on 30 December 2026. "Owner" is Om. Three agents researched and attacked each other's answers; the owner chose.

## Why we stop adding features

- **The tests have done their work.** The reading is known, with its weak spots. More rounds on the same papers would only move numbers.
- **What still fails is mostly not reading.** In the last test all 9 wrong passes came from a rule that did not hold the needed check, because the person did not say it, said no, or the examples did not show it.
- **Every extra check costs good papers.** Stricter rules made good receipts "not sure".
- **Its purpose is a demo** that helps the owner find a job. A working app with an honest story does more than one more score.

So: ship it as a demo where a person makes the last decision, not as a tool that approves payments.

## How people really use it

- One workflow for one kind of paper, such as one company's own bills. Other papers get their own workflow. *(Owner)*
- Best fits: a company's own forms; order, delivery note and bill from regular suppliers; simple agreements.
- Wrong papers still arrive by mistake. The only number we found, about 1 file in 10, comes from a company that sells such software.

## What is unrealistic, and why it will hardly happen

| Case | Why |
|---|---|
| Someone sends a completely different kind of paper on purpose | People make a workflow for each kind. By mistake it does happen |
| A till prints a discount and does not take it off | The till does the sum. Our test invented this |
| A stain exactly on the total, and the rest clear | Needs bad luck in one place. We found no number for it |
| "1,250" that means 1.25 | One company writes its numbers in one way |
| Orders to the AI printed on a bill | Rare for bills, though real. In our tests no bad paper got through this way |

**Real, not only a test:** a discount printed under the list. Two good receipts were called "problem" because the rule knew only discounts beside the items.

## What is not our problem

The test: **if the answer is not on the paper, it is not the app's job.**

- Is the paper real, or the signature forged?
- Was it already paid, or sent before? (Similar products do notice repeats. We have not built it.)
- Does the supplier exist? Did the law or the tax rate change?
- What the person never told the app.
- A bad paper that follows a wrong rule.

## What stays our job, though it is hard

A covered total, a wrong kind of paper, a missing page that the paper itself shows ("page 1 of 3"), very bad photos, and orders printed on a paper. "Never a wrong pass" is our goal, not a guarantee, and the home page says so in plain words.

## What we do, and why

| Built | Why |
|---|---|
| The rule names what the right paper must have, such as a number that begins with "INV-" *(owner's idea)* | A quote can pass as a bill today. Code decides, and no extra AI call is needed |
| One clear question at a time, asked again after an unclear yes | "Yes, save it" once saved a rule without the signature check |
| No check without a yes | The AI added checks by itself, and good papers became "not sure" |
| A text on the home page about the limits | Nobody should expect more than it can do |

## What we dropped, and why

| Dropped | Why |
|---|---|
| Marks for checks "added by AI" *(owner)* | The AI writes every check anyway |
| "Not sure" when a printed amount explains a gap *(owner)* | Made for one kind of case, and more reading can make the reading worse |
| A check for "page 1 of 3" | Changes how every paper is read, and needs a paid test. The check "lines add up to the printed total" already helps |
| An operation for "7 digits" | "Must be there" and "begins with" do most of it |
| Noticing the same bill twice, "1,250" | Not needed for a demo |

## Next

1. ~~A small test: does real Qwen follow the new instructions?~~ Done, on Modal: partly. [Result](../eval/results/conversation/README.md)
2. ~~A short check with Qwen on Cloudflare.~~ Done on 31 December, it went well.
3. ~~Online, and one talk there as a visitor.~~ Done on 31 December.
