# papercheck

Write a rule in plain English. Send a paper. Get **Pass**, **Problem** or **Not sure**, and see why.

[![AI reads, code decides. A quotation sent as a bill: Problem, no INV- number](docs/media/poster.webp)](https://papercheck.omnaidu.com)

**[Try it](https://papercheck.omnaidu.com)** (no login) · **[Read the story](https://omnaidu.com/blog/papercheck)**

- **AI reads, code decides.** The model (Qwen 3.8 27B) copies values from the page. Ordinary code runs the rule.
- **The rule is made in a chat.** Drop in a few papers and say what matters. The AI asks and suggests, code tries the rule on your papers, and nothing is saved until you click.
- **Doubt has its own answer.** A needed value that is hidden or cannot be read should give "Not sure", and a person looks.

## What we measured

| Test | Result |
|---|---|
| 50 computer-made order sets, 30 of them bad | The app let through 0. The same model alone let through 13 |
| 60 receipt photos with nothing important hidden | 44 right, 0 wrong, 16 "not sure" |
| 60 receipt photos with a line or the total covered | 6 still passed |

The groups are small, many papers are computer-made, and some marks were missed. It is a demo where a person makes the last decision, not a tool that approves payments. [What is in and out of scope](docs/SCOPE.md), [where it is weak](docs/WEAKNESSES.md).

**Built with** TypeScript on Cloudflare Workers (Hono, tRPC, D1, R2, Durable Objects, Workers AI), React, TanStack, shadcn/ui and the Vercel AI SDK. AI agents wrote most of the code; the owner made the decisions.

## Where to look

- [The app](app/README.md), and [what it must do](app/docs/CONTRACT.md).
- [Handoff](docs/HANDOFF.md): where things stand and what comes next.
- [Test results](eval/results/big_test/README.md): scores, prompts and every raw answer.
- [Engineering log](docs/ENGINEERING_LOG.md): what is being done, why, the decisions, the tests and the results.
- [Test papers](eval/data/README.md): 120 sets of invented papers with answers, and the code that makes and checks them.
