# Plan: a helper that makes your rule safer

30 December 2026. A plan, nothing is built. The [better-rule test](../../eval/results/better_rules/README.md) ended after the first draft; its results are worked in.

## Why

- **Weakness.** When the total is covered, the AI can give the subtotal as the total: 6 of 20 photos ([list](../WEAKNESSES.md)). A rule about the total alone then passes a bad receipt.
- **Decided by Om:** a person adds example papers while writing a rule, gets a safer rule, and tunes it more and more.
- **Suggested by Claude:** code finds the extra checks, every change is tried on all examples, and the person marks each example before seeing the app's answer.
- **What the test showed:** a stricter rule is not always better. "Items add up to the printed total" stopped 6 of 6 bills with a forgotten page. But "everything must match" let only 5 of 15 clear receipts pass, and "the whole receipt must be visible" only 1. So a check must prove itself on the person's own **good** papers before it is offered.

## What the person sees

1. **Writes a rule.** "A receipt passes when the total is at most 55,000."
2. **Adds 2 or 3 receipts** with the + in the chat box and marks each "Fine" or "Has a problem".
3. **Sees a suggestion.** "On receipts 1 and 2, subtotal + tax is exactly the total. Check that too? It does not fit receipt 3."
4. **Accepts, and sees every example again:**

| Example | Printed | Marked | Simple rule | With the sum check |
|---|---|---|---|---|
| Receipt 1 | 40,000 + 4,000 = 44,000 | Fine | Pass | Pass |
| Receipt 2 | 53,000 + 5,300 = 58,300 | Problem | Problem | Problem |
| Receipt 3 | 50,000 − 5,000 + 4,500 = 49,500 | Fine | Pass | **Problem** (does not fit your mark) |
| Receipt 2, copy with 53,000 as the total | made by code | must not pass | **Pass** | Problem |

5. **Corrects it.** "Receipt 3 is fine, MEMBER SAVE is a discount." The rule becomes: when a discount is printed, take it off. All three are tried again and now fit.
6. **Saves.** The app reads the examples once more, exactly as it will read real papers, and says: "Right on your 3 examples. Other papers can still differ."

**Reused as it is:** upload and PDF pages (`paper-picker.tsx`), test papers and "Run all", runs, privacy checks, 24-hour deletion, daily limits.

## First version

- **In:** new rules and drafts, up to 3 examples of one page, sums of amounts, corrections by chat.
- **Out:** rules already in use (saving one switches it to draft), papers with several pages, several discount lines, suggestions for dates or signatures, learning from later papers.

## How it works

An example is a stored **test paper** with its mark. No new kind of object is needed.

| Step | Who | AI calls (3 receipts) |
|---|---|---|
| Turn words into a rule | AI writes it, code checks it (`chat.ts`) | 1 per message |
| Name other printed amounts: label and kind (subtotal, tax, discount, other) | AI only names, code cleans the labels | 1 for all |
| Read the rule's values and those amounts | AI reads (`readPage`), with a status for each | 3 |
| Find sums that hold, try the rule, compare with the marks | **Code** (`evaluate`), in the browser | 0 |
| Try a changed rule | **Code**, on the saved readings | 0 |
| Last check before saving | the normal test run | 3 |

- **Suggestions.** Code tries a short, fixed list of sums with the existing engine. It offers one only if it holds exactly on at least two examples marked "Fine", and names those it does not fit. It tries one sum at a time and never offers one that turns a "Fine" example into "not sure": in the test, "subtotal plus tax equals the total" held on 14 of 14 clear receipts that were read, while adding up the items made 9 of them "not sure".
- **Data.** One new column, `runs.also_read`: amounts to read that the rule does not use yet.
- **tRPC.** `tests.look` (names amounts), `tests.runAll` gets `alsoRead`, `tests.setExpected` changes a mark, `chat` gets the results of the examples. Pictures are handled in the run's Durable Object, not in the web request, which has 10 ms of processing on the free plan ([limits](https://developers.cloudflare.com/workers/platform/limits/)).

## Limits, counted

One session with 3 messages: **10 AI calls, 6 pages, 3 stored files, about 2,900 neurons**. That is 3 chats at 300, naming 330, and 6 readings at 274. These are estimates; the reading figure is from the [architecture review](../reviews/2026-12-29-architecture.md).

Against `limits.ts`, for all visitors in a day: 24 pages allow 4 sessions, 20 test files 6, 80 AI calls 8, and 6,000 neurons only **2**. One visitor has 8 pages, so one session.

So neurons decide: **about two full sessions a day for all visitors together**, if they do nothing else. See question 1.

## Safety

- **Text on a paper that gives orders.** The step that sees pictures can only return a label and a kind. The rule chat gets numbers, statuses and cleaned labels, never free text from a paper. A label could still mislead it, so code checks the rule and the person sees it in words.
- **A rule loosened until everything passes.** An example marked "Problem" that now passes is shown in red and blocks saving, until the person changes the mark or undoes the change. Code also makes broken copies (another printed number as the total, last item removed) and shows how many the old and new rule stop.
- **A rule that fits only three papers.** The screen says how many examples a check rests on. A number in the rule that equals one read from an example, but that the person never typed, is refused.
- **Lines that are not always there.** Tax and discount are written as "if printed". Otherwise every receipt without them would be "not sure".
- **Unfinished rules.** Today other visitors can see a visitor's drafts. The helper saves a draft early, so other visitors must no longer see drafts.
- **Printed minus (an app bug, found while preparing the test).** A discount printed "-5,000" is added instead of taken off. I ran it on today's engine: a right receipt gives "problem", and a rule "total is at most items minus discount" **passes a total of 60,000 where 53,000 is right**. Fix: a new operation that ignores the sign, and "not sure" when signs are mixed.

## Library

**Decided by Om, 30 December: the Vercel AI SDK for the server and for the chat (`useChat`), because it works out of the box.** This replaces the recommendation against `useChat` below, which stays as the reasons on record. What follows from it:

- The SDK comes before the screen, so step 8 moves before step 7.
- The chat gets its own route for `useChat`; everything else stays on tRPC. The route goes through the same access checks and daily limits, with tests.
- Pictures are still uploaded and stored first. The chat message carries only their ids, never the file itself.
- An answer with a fixed format arrives whole, not word by word (see the traps).

**Om's idea holds for the backend, not for the chat screen.** Judged on two things: does our code get better, and do coding agents work better and safer with it?

| | Better code? | Better for coding agents? | Against it here |
|---|---|---|---|
| **AI SDK, backend** (7.1) | One Zod schema gives the request, the check and the type. Replaces most of the 128 lines in `model.ts` that build requests and unpack answers. Test model included | [Docs and source come inside the package](https://ai-sdk.dev/docs/getting-started/coding-agents), plus a skill and llms.txt. Very widely known | Major versions in July 2025, December 2025 and June 2026. Its own [skill](https://github.com/vercel/ai/blob/main/skills/ai-sdk/SKILL.md) says remembered code is probably outdated |
| **AI SDK, `useChat`** | Little: our chat state is a few lines, already typed by tRPC | Same docs, but the skill names it among the parts that change most | Needs its own message format beside tRPC. Turns files into text inside the message; we store them first |
| **TanStack AI** (1.16) | Same Zod gain. Fits our Router and Query | [Skills inside the package](https://tanstack.com/intent/registry/%40tanstack%2Fai/ai-core%2Fstructured-outputs) | [1.0 only since October 2026](https://tanstack.com/blog/tanstack-ai-1-0), so less known |
| **Cloudflare Agents SDK** (0.38) | For long-lived agents with memory. We have runs in Durable Objects already | Good Cloudflare docs and skills | Before 1.0. We need only its [model connector](https://developers.cloudflare.com/agents/models/ai-sdk/) |
| **assistant-ui** (0.16) | A full chat screen we would have to bend | [llms.txt, skills, MCP](https://www.assistant-ui.com/docs/llm) | Before 1.0, [renames in 0.16](https://www.assistant-ui.com/docs/migrations/v0-16) |
| **Our own code** | Short and clear, but type and schema are written separately | No outside docs. Agents must read our file | We maintain it |

The real gain, from `reader.ts`:

```ts
// Today: the type in <> is a promise. Nothing compares it with the schema.
completeJson<{ class: string }>(model, { schema: object({ class: oneOf(...keys, "not_sure") }), ... })

// After: the type comes from the schema, and the answer is checked against it.
const Sorted = z.object({ class: z.enum([...keys, "not_sure"]) })
const { output } = await generateText({ model, output: Output.object({ schema: Sorted }), maxRetries: 0, ... })
```

**Criticism:** Zod alone, which we have, closes that type gap. What the SDK adds is less code to maintain and a pattern agents know. A modest gain, and the helper does not need it.

**What stays ours:** daily limits (`modelOf`), plain error messages, and the second question that tells the AI what was wrong.

**Traps when switching:**
- `workers-ai-provider` is deprecated since October. Use `createAI` from `agents/models/ai-sdk`.
- It sends calls through AI Gateway, which [stores prompts and answers by default](https://developers.cloudflare.com/ai-gateway/observability/logging/). Papers must not be logged: set `collectLog: false`.
- It repeats a failed "busy" call twice by itself: set `maxRetries: 0`. It keeps waiting if a call ignores the stop signal: keep our own timeout.
- Encode pictures ourselves, as today. Its own way took 63 ms instead of 0.6 for 1.5 MB, on Node.
- Live typing of an answer is no reason to switch: Workers AI [does not stream answers with a schema](https://developers.cloudflare.com/workers-ai/features/json-mode/) ([report](https://github.com/cloudflare/agents/issues/1685)).

**How sure:** before we chose web research over tests, a trial copy ran in Cloudflare's local runtime against a false model. Our seven kinds of request left with the same schema, pictures and options, and broken, cut-off and refused answers were handled as today. The Worker grew from 299 to 464 KB zipped. The rest is from docs and source. **Not checked:** the real model through this connector.

**Recommendation:** AI SDK for the server calls, as a separate step behind our `Model` interface. No chat library. **What would change it:** the real check fails, or we want live typing or several AI providers (then `useChat` is worth another look). If we prefer one family of tools, TanStack AI is second.

## Screen parts (shadcn/ui)

All were found in the current registry for our style on 30 December. The old AI Elements package [is being retired](https://github.com/vercel/ai-elements) and [moved into shadcn/ui](https://ui.shadcn.com/docs/ai-elements), where it needs no AI library.

| Part | Component | Have it? |
|---|---|---|
| Messages, keeping your place | `message`, `message-scroller` | Add |
| Text box with + and Send | `input-group` | Add |
| Receipt in the box: picture, name, "reading", error | `attachment` | Add |
| Mark Fine or Problem | `toggle-group` | Yes |
| Suggestion with Add and Skip | `item`, `button` | Add `item` |
| Results, before and after | `table`, our verdict badge | Yes |
| Broken copies, details | `collapsible` | Yes |
| Confirm a changed mark | `alert-dialog` | Yes |
| Drop area | none in shadcn; our `paper-picker` | Yes |

## Build steps

| # | Slice | First failing tests | Needs |
|---|---|---|---|
| 1 | Sign of a discount | "5,000", "-5,000" and "(5,000)" give the same answer; mixed signs give "not sure"; the 60,000 case does not pass | none |
| 2 | Code that finds sums, tries rules, makes broken copies | A sum true on one example only is not offered; the copy with 53,000 passes the simple rule and not the new one | none |
| 3 | Read more than the rule needs | Extra amounts are read and never change a verdict; an ordinary run asks for nothing extra | none |
| 4 | Name the amounts | "Ignore the rule" as a label changes nothing; another visitor gets 404; the call counts in the limits | 3 |
| 5 | Chat learns from the examples | An example's number the person never typed is refused; no text from a paper except labels | 2 |
| 6 | Hide drafts from other visitors | A second visitor cannot list or open a draft | none |
| 7 | The screen | A changed answer is red and blocks saving; a used-up limit keeps the rule | 2, 4, 5 |
| 8 | AI SDK behind `Model` | Same requests and same handling of bad answers | none, question 2 |

Steps 1, 2, 3, 6 and 8 can run in parallel. Step 1 is worth doing even without the helper. Each step updates `CONTRACT.md`.

**Later, if useful:** "Add to examples" on a real "not sure"; rules already in use.

## Questions for Om

1. **Only about two full sessions a day fit for all visitors. Offer three sample receipts with saved readings?** Then trying it costs only the chats. **My advice: yes**, right after step 7, clearly labelled as saved readings.
2. **Switch the server calls to the AI SDK (step 8)? Answered by Om: yes, and the chat too.** Still open is the yes for the check with the real model and the gateway. It needs one small real check: one chat, one sorting, one page, about 680 of the 10,000 daily neurons. It also creates an AI Gateway in your Cloudflare account, with logs off. **My advice: yes, but not mixed with the helper.**

## For the blog

We hid totals on receipts, and the AI gave the subtotal instead. Code cannot see the photo, so it believed it. But a receipt checks itself: subtotal plus tax must be the total. People do not think of that rule, so Om's idea was to let them show examples and let the app find it. The AI only names and reads the lines. Code does the sums, tries every change on every example, and breaks copies on purpose to see if the rule notices. On the way we found our own bug: a discount with a minus sign was added. Then the test surprised us: the strict rules we were proud of made good receipts fail. Which check fits can only be seen on the person's own papers, and that is what the helper does.

## What I cut after criticising this plan

A separate table for examples (test papers do the job), an automatic loop that improves the rule alone (it would learn to please three papers), a second AI to judge the rule, and a chat library.
