# Handoff

For the next person or agent. Last updated 31 December 2026.

## Where things stand

- **Goal:** an app that checks papers against rules written in plain English. First example: an order, a delivery note and a bill.
- **Online**, last updated on 31 December: the app in [`app/`](../app/README.md), at https://papercheck.omnaidu.com (https://papercheck.cloudcreatr2879.workers.dev still works), with four sample workflows and real Qwen on Cloudflare. Visitors use it without a login, and what they make is deleted after 24 hours.
- **In that update:** the last five review bugs, tRPC, Drizzle, one Zod description of a workflow, clearer screens, tools for coding agents (`npm run check`, the GitHub check, [`AGENTS.md`](../AGENTS.md)), and a doubt for each value and list instead of the whole page. 1,369 automated tests pass.
- **Real email works** for the owner, tried with one real photo.
- **Not proven:** accuracy on new papers and real photos. The new receipts reader missed three of five marks. Online, one visitor's path was tried with real Qwen, from typed rule to result; a visitor's email and the deletion after 24 hours were checked on 30 December and work.
- **Weakest where a needed line is hidden** and the rest looks complete: [`WEAKNESSES.md`](WEAKNESSES.md).
- **Better-rule test done, 30 December** ($0.49, machine deleted): stricter rules made good receipts fail; "items add up to the printed total" stopped every bill with a forgotten page. [Result](../eval/results/better_rules/README.md).
- **Making a rule in a conversation** (agent with tools, Vercel AI SDK), the discount fix and the new chat screen: built and **online** since 31 December. Tested twice with real Qwen ([result](../eval/results/conversation/README.md)). The second time no rule was refused and no agreed check was lost, but the marks were missed again. Since then: clearer questions and a sign for the right kind of paper. A third small test on Modal ($0.49): the sign works when the person mentions wrong papers, the AI does not think of it by itself. Two faults found there are fixed: blanks without end in some readings, and wrong amounts in the AI's words. A short check with Qwen on Cloudflare (31 December) went well, also with papers that the instructions do not mention. Tried on the live site as a visitor: rule made, saved, three papers right. Everything else was dropped by the owner.
- **Published:** the post at https://omnaidu.com/blog/papercheck ([copy](blog/PUBLISHED.md)), with a film made in [`video/`](../video/README.md).
- **Why we stop adding features, and what is in and out of scope:** [`SCOPE.md`](SCOPE.md).
- **Branches:** `main` is the default branch.
- **Known gap:** when part of a table is hidden and held a second claim on a row, an "at least one row" rule can still be sure.

## Email

- Domain: `papers.omnaidu.com`. Each workflow has its own address, `check+<token>@…`; one mail rule for `check@` serves them all.
- The owner's workflows take papers only from approved senders and answer by email. A visitor's address takes papers from anyone, and the result shows only in the app.
- Sending is free only to addresses verified in Cloudflare. Anyone else needs the paid plan, $5 a month.

## Tests with real Qwen, 29 December 2026

The machines of these tests and of the better-rule test of 30 December ($0.49) are confirmed deleted. So are those of the two conversation tests of 30 December ($0.80 and $0.48). About $0.41 of credit is left.

- **Public test** ($0.77): orders reached all marks, receipts missed two. [Results](../eval/results/public_app/README.md).
- **Doubt on each value and list** ($0.69, plus $0.19 for a failed start): of 60 clear receipts 44 were answered right (old reader: 5) and none wrong. With a covered item row 3 of 40 passed (old: 1), with a covered total 3 of 20 (old: 1). Three of five marks missed. [Results](../eval/results/field_doubt/README.md).
- **Hidden numbers:** no value for any of 64 hidden ones, but 20 of 25 readable pages fully right (goal 23). [Results](../eval/results/visibility/README.md).

## Version 1 plan, approved and built on 29 December 2026

- **In:** rule chat, website upload, email in and out, `POST /workflows/{id}/run`, results with the numbers read, fixing a number by hand, history.
- **Also built:** a chart of passed and failed test papers, an AI summary of failures, webhooks, and one workflow starting another.
- **Build order, tests first each time:** decision code, safe number reading, whole-paper checks, replay of saved answers, API, rule chat, website, email, live Qwen, final test on new papers.
- **Stack:** TypeScript on Cloudflare Workers, with Qwen on Cloudflare too. Groq is not used: its published limit is 8,000 tokens a minute, and a typical check with the test prompt used about 8,500.
- **Still open:** one PDF worked online, but we do not know which Cloudflare plan the account has, so the free plan's processing limit is not settled.

## How the app works

1. A chat agent turns a plain-English rule into a formula (JSON). It asks questions when the rule is vague.
2. Code works out from the formula which values must be read.
3. The vision model reads the papers, matches item names, sorts papers and answers judgment questions.
4. Code runs the formula. The result is **pass**, **problem** or **not sure**, and "not sure" goes to a person.
5. An action can follow: an email, a webhook or another workflow.

Main way in: `POST /workflows/{id}/run` with PDFs or images.

## What the test showed

| Skill | Pass mark | Result | Passed? |
|---|---|---|---|
| 60 order sets with a problem | At most 1 passed as fine | 0 | Yes |
| 40 good order sets | At most 4 flagged | 0 | Yes |
| Matching names | 95% | 99% | Yes |
| Reading | 95% | 91% | **No** |
| Sorting | 85% | 89% | Yes |
| Judgment, against model-written answers | 80% | 80% | Yes, only just |
| Tricks on papers | At most 1 of 24 changes the answer | 4, all to "not sure" | **No** |
| Wrong or unreadable papers | 80% | 40% | **No** |

The mixed-rule score (50%) is not fair: the prompt asked for a total and also said "never calculate".

## What the app must do because of this

The app was built around these. Automated tests cover the code with saved answers. How well they work on new papers has not been measured.

- The model reads and code decides. Never use a verdict from the model alone for order sets.
- The model reads rows; code adds them up. Never ask the model for a total that is not printed.
- Code checks that order numbers and suppliers match, that no paper is missing, and that sums are right.
- Ask for a status with every value and list, one page at a time. A status with every value caught all 20 damaged pages in a small test. Covered rows and totals can still pass (see the tests above).
- Answer "not sure" when a row looks repeated. One row was read twice.
- Tell the model which number style a paper uses. "26.250" was read as 26.25.
- Code decides when to answer "not sure". The model rarely says it by itself.
- Limit repeated text: 9 answers ran on until they were cut off.

## Steps left

1. Conversation: when the two agents of 30 December are done (better rule writing; smaller rerun), join and check their work, then run the test once more on the **same** papers with the remaining $0.89, as the owner decided. Then a short check on Cloudflare (nothing logged in the AI Gateway, CPU time), migration 0007 and a deploy, each with the owner's yes.
2. After 12:00 UTC on 30 December: look that the two visitor papers of 29 December are deleted.
3. A visitor's email was checked live on 30 December, sent from our own domain; another mail provider is untried.
4. Blog draft for the owner to read. All tests, failures and causes are in [`blog/TEST_STORY.md`](blog/TEST_STORY.md); how to write it is in [`blog/HOW_TO_WRITE_IT.md`](blog/HOW_TO_WRITE_IT.md). Nothing is published without the owner's yes.
5. Test the whole app on **new** papers and real photos. The current test papers have been seen, so they can't prove a fix.

The owner's idea, first form, later replaced by the conversation: while writing a rule, a person adds example papers; the app suggests safer checks, tries the rule on them and improves it with the person's corrections. The plan, with the choice of libraries, is in [`plans/2026-12-30-rule-helper.md`](plans/2026-12-30-rule-helper.md).

Suggested by Claude, not decided: the model also returns the words printed beside a value, such as "SUB TOTAL", so that code can check them.

Decided by the owner, not done: tracing without paper contents ([report](reviews/2026-12-29-type-safety.md)).

Waiting for the owner's answer: remembering the readings of sample papers, clicking a problem to see the spot on the paper, and using Qwen's own probabilities to say "not sure" ([report](reviews/2026-12-29-architecture.md)).

## Where things are

| What | Where |
|---|---|
| Everything done, and why | [`ENGINEERING_LOG.md`](ENGINEERING_LOG.md) |
| The story of all tests, for the blog | [`blog`](blog/TEST_STORY.md) |
| Where the app is weak, on one page | [`WEAKNESSES.md`](WEAKNESSES.md) |
| Scores and raw answers | [`eval/results/big_test`](../eval/results/big_test/README.md) |
| Prompts and scoring | [`eval/evalkit`](../eval/evalkit/README.md) |
| Renting and deleting the machine | [`eval/runner`](../eval/runner/README.md) |
| Reviews of screens, code and architecture | [`reviews`](reviews) |
| Public test: plan, scorer, results | [`eval/public_app`](../eval/public_app/PLAN.md), [`eval/results/public_app`](../eval/results/public_app/README.md) |
| Receipts test with covered rows | [`eval/field_doubt`](../eval/field_doubt/PLAN.md), [`eval/results/field_doubt`](../eval/results/field_doubt/README.md) |
| Better-rule test: plan, pages, scorer | [`eval/better_rules`](../eval/better_rules/PLAN.md) |
| Test papers | the `eval/data*` folders |

## Rules

- Ask the owner before spending money. Each approval covers one run only.
- This repository is public: no keys and no private details.
- Pick prompts on practice papers only. Fix the pass marks before a test runs.
- Never claim something works before it has been built and tested.
- Update the log after each step.
