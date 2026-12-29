# Handoff

For the next person or agent. Last updated 29 December 2026.

## Where things stand

- **Goal:** an app that checks papers against rules written in plain English. First example: an order, a delivery note and a bill.
- **Done:** the original model test. Test papers, prompts, scoring code, machine code, raw answers and scores are all in this repository.
- **Not built:** the app itself. Nothing of it exists yet.
- **Next decision, for the owner:** start building the app with Qwen3.8-27B. The recommendation is yes. It has not been approved yet.

## Latest follow-up, 29 December 2026

The hidden-number test ran. On 20 damaged pages Qwen gave no value for any of the 64 hidden numbers. On 25 rough but readable pages it got 20 fully right, below the goal of 23; two of the misses were only commas in correct numbers. One delivery note with a single row was read as two identical rows, and nothing flagged it. See the [results and limits](../eval/results/visibility/README.md) and the [engineering log](ENGINEERING_LOG.md).

The rented machine is confirmed deleted. Any new paid run needs separate approval.

**Next decision.** The owner approves the version 1 plan, then the build starts with tests for the decision code.

## Version 1 plan, waiting for the owner's yes

- **In:** rule chat, website upload, email in and out, `POST /workflows/{id}/run`, results with the numbers read, fixing a number by hand, history.
- **Right after:** a chart of passed and failed test papers, an AI summary of failures, then webhooks.
- **Build order, tests first each time:** decision code, safe number reading, whole-paper checks, replay of saved answers, API, rule chat, website, email, live Qwen, final test on new papers.
- **Proposed stack:** TypeScript on Cloudflare Workers.
- **Check early:** Groq's published limit is 8,000 tokens a minute and a typical check with the current prompt used about 8,500. Free Workers allow little processing time, which may be too little to turn PDFs into images. Sending email to unverified addresses needs the paid plan.

## How the app will work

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

These are plans. None of them has been tested.

- The model reads and code decides. Never use a verdict from the model alone for order sets.
- The model reads rows; code adds them up. Never ask the model for a total that is not printed.
- Code checks that order numbers and suppliers match, that no paper is missing, and that sums are right.
- Ask for a status with every value, one page at a time. This caught all 20 damaged pages in a small test. Harder and real pages are untested.
- Answer "not sure" when a row looks repeated. One row was read twice.
- Tell the model which number style a paper uses. "26.250" was read as 26.25.
- Code decides when to answer "not sure". The model rarely says it by itself.
- Limit repeated text: 9 answers ran on until they were cut off.

## Steps left

1. Build the first version of the app.
2. Test the whole app on **new** papers. The current test papers have been seen, so they can't prove a fix.
3. Check about 20 sets on the live host before launch, because its copy of the model may behave differently.
4. Put the demo online and write the blog post.

## Where things are

| What | Where |
|---|---|
| Everything done, and why | [`ENGINEERING_LOG.md`](ENGINEERING_LOG.md) |
| Scores and raw answers | [`eval/results/big_test`](../eval/results/big_test/README.md) |
| Prompts and scoring | [`eval/evalkit`](../eval/evalkit/README.md) |
| Renting and deleting the machine | [`eval/runner`](../eval/runner/README.md) |
| Test papers | the `eval/data*` folders |

## Rules

- Ask the owner before spending money. The approval for the big test covered that one run only.
- This repository is public: no keys and no private details.
- Pick prompts on practice papers only. Fix the pass marks before a test runs.
- Never claim something works before it has been built and tested.
- Update the log after each step.
