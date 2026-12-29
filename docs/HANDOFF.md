# Handoff

For the next person or agent. Last updated 29 December 2026.

## Where things stand

- **Goal:** an app that checks papers against rules written in plain English. First example: an order, a delivery note and a bill.
- **Done:** the model test, and version 1 of the app in [`app/`](../app/README.md). It is online at https://papercheck.cloudcreatr2879.workers.dev with four sample workflows and real Qwen on Cloudflare.
- **Visitors use it without a login:** make a workflow, run any public one, send papers by website, email or API. What they make is deleted after 24 hours.
- **Real email works** for the owner, tried with one real photo.
- **Not proven yet:** accuracy on new papers and real photos. Online, a visitor's rule chat was tried with real Qwen; saving that rule, uploading a paper to it and a visitor's email were not.
- **Next:** see [Steps left](#steps-left). The end of the [engineering log](ENGINEERING_LOG.md) has the latest state.

## Email

- Domain: `papers.omnaidu.com`. Each workflow has its own address, `check+<token>@…`; one mail rule for `check@` serves them all.
- The owner's workflows take papers only from approved senders and answer by email. A visitor's address takes papers from anyone, and the result shows only in the app.
- Sending is free only to addresses verified in Cloudflare. Anyone else needs the paid plan, $5 a month.

## Public test

- One test on public papers, for the blog. It ran on 29 December ($0.77, machine deleted). Orders reached all marks; receipts missed two. See `eval/results/public_app/README.md`.
- After it comes a blog draft for the owner to read. Nothing is published without their yes.

## Hidden-number test, 29 December 2026

The hidden-number test ran. On 20 damaged pages Qwen gave no value for any of the 64 hidden numbers. On 25 rough but readable pages it got 20 fully right, below the goal of 23; two of the misses were only commas in correct numbers. One delivery note with a single row was read as two identical rows, and nothing flagged it. See the [results and limits](../eval/results/visibility/README.md) and the [engineering log](ENGINEERING_LOG.md).

The rented machine is confirmed deleted. Any paid run beyond the public test above needs separate approval.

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
- Ask for a status with every value, one page at a time. This caught all 20 damaged pages in a small test. Harder and real pages are untested.
- Answer "not sure" when a row looks repeated. One row was read twice.
- Tell the model which number style a paper uses. "26.250" was read as 26.25.
- Code decides when to answer "not sure". The model rarely says it by itself.
- Limit repeated text: 9 answers ran on until they were cut off.

## Steps left

1. Finish the live check as a visitor: save a rule, upload a paper, send one by email.
2. Receipts: ask per table whether rows are hidden, instead of once for the whole page. Test it on **other** receipts, and check that hidden rows are still caught.
3. Fix code review bugs 4, 5, 7, 8 and 14, then its cleanups ([report](reviews/2026-12-29-code.md)). 1, 2, 3, 6, 9 to 13 and 15 are fixed.
4. Move to tRPC and Drizzle, and describe the workflow once in Zod (decided by the owner). Turn on tracing without paper contents (also decided). Plan, traps and a list of more tools for the owner to choose from: [report](reviews/2026-12-29-type-safety.md).
5. Make the screens and wording clearer ([report](reviews/2026-12-29-ui.md)). Two changes to its advice: visitors have no webhooks either, and the API text keeps "up to 90 seconds".
6. Blog draft for the owner to read, with the receipts failure in it.
7. Test the whole app on **new** papers and real photos. The current test papers have been seen, so they can't prove a fix.

Waiting for the owner's answer: remembering the readings of sample papers, clicking a problem to see the spot on the paper, and using Qwen's own probabilities to say "not sure" ([report](reviews/2026-12-29-architecture.md)).

## Where things are

| What | Where |
|---|---|
| Everything done, and why | [`ENGINEERING_LOG.md`](ENGINEERING_LOG.md) |
| Scores and raw answers | [`eval/results/big_test`](../eval/results/big_test/README.md) |
| Prompts and scoring | [`eval/evalkit`](../eval/evalkit/README.md) |
| Renting and deleting the machine | [`eval/runner`](../eval/runner/README.md) |
| Reviews of screens, code and architecture | [`reviews`](reviews) |
| Public test: plan, scorer, results | [`eval/public_app`](../eval/public_app/PLAN.md), [`eval/results/public_app`](../eval/results/public_app/README.md) |
| Test papers | the `eval/data*` folders |

## Rules

- Ask the owner before spending money. Each approval covers one run only.
- This repository is public: no keys and no private details.
- Pick prompts on practice papers only. Fix the pass marks before a test runs.
- Never claim something works before it has been built and tested.
- Update the log after each step.
