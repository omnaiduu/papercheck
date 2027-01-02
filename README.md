# papercheck

Write a rule in plain English. Send a paper. Get **Pass**, **Problem** or **Not sure**, and see why.

[![AI reads, code decides. A quotation sent as a bill: Problem, no INV- number](docs/media/poster.webp)](https://papercheck.omnaidu.com)

**[Try it](https://papercheck.omnaidu.com)** (no login) · **[Read the story](https://omnaidu.com/blog/papercheck)**

- **AI reads, code decides.** The model (Qwen 3.8 27B) copies values from the page. Ordinary code runs the rule.
- **The rule is made in a chat.** Drop in a few papers and say what matters. The AI asks and suggests, code tries the rule on your papers, and nothing is saved until you click.
- **Doubt has its own answer.** A needed value that is hidden or cannot be read should give "Not sure", and a person looks.

## What it is good at, with proof

| Job | In the tests |
|---|---|
| Comparing a bill with the order and the delivery note | 30 cases with a mistake: none got a Pass. The same AI alone passed 13. 20 good cases: none called a Problem |
| Adding up a readable receipt | 60 photos: 44 right, none wrong, 16 "Not sure" |
| Stopping the wrong kind of paper, when the rule says what the right one has on it | Price offers among bills and an expense claim among leave forms were stopped |
| **Still weak:** a row or the total is hidden | 60 photos: 6 still got a Pass |

The groups are small, many papers are computer-made, and some marks were missed. It is a demo where a person makes the last decision, not a tool that approves payments. [What is in and out of scope](docs/SCOPE.md), [where it is weak](docs/WEAKNESSES.md).

**Built with** TypeScript on Cloudflare Workers (Hono, tRPC, D1, R2, Durable Objects, Workers AI), React, TanStack, shadcn/ui and the Vercel AI SDK.

## Where to look

- [The app](app/README.md), and [what it must do](app/docs/CONTRACT.md).
- [Handoff](docs/HANDOFF.md): where things stand and what comes next.
- [Test results](eval/results/big_test/README.md): scores, prompts and every raw answer.
- [Engineering log](docs/ENGINEERING_LOG.md): what is being done, why, the decisions, the tests and the results.
- [Test papers](eval/data/README.md): 120 sets of invented papers with answers, and the code that makes and checks them.
