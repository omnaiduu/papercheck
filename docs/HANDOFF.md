# Handoff

For the next person or agent. Last updated 31 December 2026.

## Where things stand

- **Goal:** an app that checks papers against rules written in plain English. First example: an order, a delivery note and a bill.
- **Online** since 31 December: the app in [`app/`](../app/README.md) at https://papercheck.omnaidu.com (https://papercheck.cloudcreatr2879.workers.dev still works), with four sample workflows and real Qwen on Cloudflare. The rule is made in a chat. Visitors use it without a login, and what they make is deleted after 24 hours.
- **Published:** the post at https://omnaidu.com/blog/papercheck ([copy](blog/PUBLISHED.md)), with a film made in [`video/`](../video/README.md).
- **No more features.** Why, and what is in and out of scope: [`SCOPE.md`](SCOPE.md).
- **Branches:** `main` is the default branch.

## What is checked and what is not

- Automated tests cover the code with saved answers; `npm run check` in `app/` runs them.
- Online, with real Qwen, a visitor made a rule in the chat and three papers came out right. A visitor's email, the deletion after 24 hours and the owner's email (one real photo) were also checked.
- The last tests of the chat: [results](../eval/results/conversation/README.md). The AI does not think of the "right kind of paper" sign by itself.
- **Not proven:** accuracy on new papers and real photos. The test papers have been seen, so they can't prove a fix.
- **Weakest where a needed line is hidden** and the rest looks complete: [`WEAKNESSES.md`](WEAKNESSES.md).
- **Known gap:** when part of a table is hidden and held a second claim on a row, an "at least one row" rule can still be sure.

## Email

- Domain: `papers.omnaidu.com`. Each workflow has its own address, `check+<token>@…`; one mail rule for `check@` serves them all.
- The owner's workflows take papers only from approved senders and answer by email. A visitor's address takes papers from anyone, and the result shows only in the app.
- Sending is free only to addresses verified in Cloudflare. Anyone else needs the paid plan, $5 a month.

## Left open

- Test the whole app on new papers and real photos.
- Email from a program other than Gmail is untried.
- We do not know which Cloudflare plan the account has, so the free plan's processing limit is not settled.
- Decided by the owner, not done: tracing without paper contents ([report](reviews/2026-12-29-type-safety.md)).
- Waiting for the owner's answer: remembering the readings of sample papers, clicking a problem to see the spot on the paper, and using Qwen's own probabilities to say "not sure" ([report](reviews/2026-12-29-architecture.md)).

## Where things are

| What | Where |
|---|---|
| How the app behaves | [`app/docs/CONTRACT.md`](../app/docs/CONTRACT.md) |
| Everything done, and why | [`ENGINEERING_LOG.md`](ENGINEERING_LOG.md) |
| All tests up to 29 December, failures and causes | [`blog/TEST_STORY.md`](blog/TEST_STORY.md) |
| Scores and raw answers | [`eval/results`](../eval/results) |
| Test plans and scorers | `eval/public_app`, `eval/field_doubt`, `eval/better_rules`, `eval/conversation`, `eval/visibility` |
| Prompts and scoring | [`eval/evalkit`](../eval/evalkit/README.md) |
| Renting and deleting the test machine | [`eval/runner`](../eval/runner/README.md) |
| Test papers | the `eval/data*` folders |
| Reviews of screens, code and architecture | [`reviews`](reviews) |

The rented machines of all tests are confirmed deleted.

## Rules

- Ask the owner before spending money. Each approval covers one run only.
- This repository is public: no keys and no private details.
- Pick prompts on practice papers only. Fix the pass marks before a test runs.
- Never claim something works before it has been built and tested.
- Update the log after each step.
