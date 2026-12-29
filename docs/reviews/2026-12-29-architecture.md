# Libraries and architecture research, 29 December 2026

Written by a reviewing agent about commit 20e1e10. These are its findings and advice, not decisions. What was done with them is in the [engineering log](../ENGINEERING_LOG.md).

No code was changed. "Docs" means I read it in the source. "Judgement" and "estimate" are mine. No live AI calls were made. Nothing here came from stored memory.

## 1. Verdict
- **Keep the architecture.** On the free plan, a Durable Object fits this job better than Cloudflare Workflows or Queues.
- **The framework choices are fine.** A rewrite would add risk and no visible benefit.
- **The gains are in trust and budget:** spot doubtful AI answers, check values a second way, and count real AI usage instead of pages.

## 2. Changes worth making, best first

### 1. Count real AI usage, and add a bot check before opening the demo
- **Now:** `worker/settings.ts` counts pages (40 a day). Chat, sorting, matching, questions and explanations are not counted. `worker/model.ts` ignores the token counts in the reply. The per-address limit covers only login and visitor runs (`worker/auth.ts`).
- **Instead:** read `usage` from each reply, convert it to neurons (Cloudflare's usage unit), and keep one daily total. Set aside a share for sample papers. Add Turnstile (Cloudflare's free bot check) to browser uploads and chat. API calls can't use Turnstile, so limit them per key and address.
- **Why:** the free plan gives 10,000 neurons a day and then calls fail. Qwen costs 40,909 neurons per million input tokens and 290,909 per million output (docs).
- **Estimate from our saved test runs:**

| Request | Neurons, average |
|---|---|
| Reading a small page | about 119 |
| Reading a table page (assuming 600 output tokens) | about 274 |
| One judgment question | about 200 |
| Sorting one paper | about 103 |

  So 40 pages may cost 4,800 to 11,000 before anything else. Open chat could empty the day alone.
- **Free plan:** Turnstile is free, with 20 widgets and unlimited checks. Tokens last 5 minutes and must be checked on the server.
- **Keep** the D1 try counter. Cloudflare's rate limiting binding is approximate and counts separately in each location.
- **Effort:** about 1 day. **Risk:** low.
- **Sources:** [AI pricing, 23 Dec 2026](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Turnstile plans, 1 Dec](https://developers.cloudflare.com/turnstile/plans/), [Turnstile server check](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [rate limiting binding, 12 Nov](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

### 2. Use the model's own token probabilities to say "not sure"
- **Now:** `answerAsk` and `sortDocuments` in `worker/reader.ts` trust the answer. The log shows Qwen rarely says "not sure" by itself (3 of 17 questions that needed it).
- **Instead:** request `logprobs`. If the least certain token of a decision is below a limit, code answers "not sure". This needs no extra request.
- **Evidence from our own data.** The saved big test already holds these probabilities. I flagged answers below 90%, using the chosen prompt:

| Skill | Wrong answers caught | Answers flagged |
|---|---|---|
| Judgment | 16 of 23 | 31 of 116 |
| Sorting | 11 of 13 | 22 of 75 |

  This is exploratory: those papers have been seen. Fix the limit on practice papers and test it on new ones.
- **Outside evidence:** for reading values, a November 2026 paper found this signal separates right from wrong well with Qwen3-VL-8B (AUROC 0.91 on receipts). Asking the model how sure it is was close to random. Our saved reading test has no probabilities, so this is untested for our values.
- **Free plan:** no added output tokens expected.
- **Effort:** half a day, plus a small test. **Risk:** more "not sure" answers. Cloudflare lists the setting for this model, but I did not confirm that it returns data. **Try one call first.**
- **Sources:** [arXiv 2611.30119, 23 Nov 2026](https://arxiv.org/html/2611.30119), [model page](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/), `eval/results/big_test/`

### 3. Check values against a second, independent source
- **Now:** one reading per page.
- **Step A, digital PDFs:** the PDF library we already use has `getText()`. Compare its text with what the AI read. **A mismatch may only create doubt. It must never replace the visible value**, because PDF text can hide or fake content.
- **Step B, photos and scans (test first):** let `@cf/google/gemma-4-26b-a4b-it` read the same page as a checker, with Qwen still the reader. Estimate: 24 to 38 neurons a page, 14 to 20% extra.
- **Why not read twice with Qwen:** a 2026 study using Qwen3.6-27B and Gemini found that five repeats were no better than the model's stated confidence, because wrong values repeat. OCR, layout and value checks raised error detection (AUROC) from 0.54–0.74 to 0.90–0.99, and a second model added a little more. Another study warns that models also share mistakes.
- **Catch:** the website turns PDFs into images in the browser, so it would also have to send the text. Old scans may carry bad hidden text and cause false doubts.
- **Effort:** A about 1 day, B 1 to 2 days with a test. **Risk:** medium, mainly false doubts.
- **Sources:** [confidence study, 2026](https://aclanthology.org/2026.docinsights-1.17.pdf), [split-view PDFs, arXiv 2606.15020](https://arxiv.org/html/2606.15020), [shared errors, 27 Nov 2026](https://thelatestinai.com/papers/2611.37296)

### 4. Test the decision code with thousands of random cases
- **Now:** hand-written examples in `test/engine/`.
- **Instead:** fast-check 5.0.1. It invents rules and papers, then checks facts that must always hold:
  - Hiding a value never turns "problem" into "pass", except where the rule asks whether something is missing.
  - Row order does not matter.
  - The engine never crashes.
- **Why:** this code makes the final decision. Amazon's Cedar team found 21 extra bugs with random and comparison testing.
- **Free plan:** test-only.
- **Effort:** about 1 day. **Risk:** very low.
- **Sources:** [fast-check with Vitest](https://fast-check.dev/docs/get-started/setting-up-your-test-environment/property-based-testing-with-vitest/), [Cedar paper](https://arxiv.org/html/2407.01688)

### 5. Remember readings of the sample papers
- **Now:** a finished visitor test is reused only for the same day, version and papers (`worker/intake.ts`). Editing a rule or pressing "Run all" calls the AI again.
- **Instead:** store each page's answer under a key made from image, prompt and model. AI Gateway can do this with a `cacheTtl` setting; a small D1 table works too. Offer "Read again" for a fresh reading, and use fresh readings in accuracy tests.
- **Why:** most demo visitors will use the same samples.
- **Free plan:** Gateway caching is free, up to 25 MB a request and 1 month.
- **Effort:** half a day. **Risk:** visitor papers could outlive auto-delete, so cache samples only and turn off stored log contents.
- **Sources:** [caching, 24 Dec 2026](https://developers.cloudflare.com/ai-gateway/features/caching/), [Gateway limits, 11 Dec](https://developers.cloudflare.com/ai-gateway/reference/limits/), [Gateway pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing/)

### 6. Turn on tracing
- **Now:** `cloudflare.config.ts` has observability on but not traces, which the docs say need their own switch.
- **Instead:** enable traces and wrap each model call with its step, tokens, time and retries. Never record paper contents.
- **Free plan:** 0.5 GB a day, kept 7 days, shared with logs.
- **Effort:** 2 to 4 hours. **Risk:** low.
- **Sources:** [traces, 12 Nov 2026](https://developers.cloudflare.com/workers/observability/traces/), [observability pricing, 14 Dec](https://developers.cloudflare.com/observability/pricing/)

### 7. Write the workflow's shape once
- **Now:** it exists three times: `shared/types.ts`, Zod in `shared/validate.ts`, and JSON Schema by hand in `worker/chat.ts`. `worker/model.ts` also has its own small checker.
- **Instead:** make the Zod 4 schema the source. Derive the types from it and use `z.toJSONSchema()` for the model. Keep the custom formula checks.
- **Free plan:** Zod is already installed.
- **Effort:** half to 1 day. **Risk:** a changed schema can change the AI's answers, so rerun the chat tests.
- **Source:** [Zod JSON Schema](https://zod.dev/json-schema)

## 3. Considered and rejected

**Pipeline and live updates**
- **Cloudflare Workflows:** the free plan allows only [10 ms of processing per step](https://developers.cloudflare.com/workflows/reference/limits/). Drawing one PDF page takes about 100 ms.
- **Queues:** [10,000 operations a day](https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/) is enough, but we would still need the Durable Object for saved steps.
- **WebSocket or SSE:** polling every 1.2 seconds is about 42 requests for a 50-second run, against 100,000 a day. It would look slightly smoother, for more code.

**Frameworks**
- **Agents SDK 0.38 or TanStack AI for chat:** our chat is one checked request with one repair. An agent loop adds a large dependency and more AI calls.
- **TanStack DB:** still 1.0 RC, and built for large synced data. Our lists are 50 rows.
- **TanStack Start (static):** it works, but the current site is already static.
- **TanStack Form:** already used.
- **Hono RPC, oRPC, tRPC:** one client and shared types already exist. [Hono's docs](https://hono.dev/docs/guides/rpc) warn that editors slow down as routes grow.
- **Drizzle:** 1.0 is still a release candidate, and our atomic SQL would stay raw anyway.
- **Valibot:** Zod is already here.

**Rules**
- **CEL or JSONLogic:** neither has our "not sure" logic, item matching or explanations built in.
- **Z3:** a 41 MB package. Random testing gives most of the benefit.

**Reading**
- **Tesseract or a layout model in the Worker:** likely too heavy for 128 MB of memory.
- **Cloudflare's image-to-Markdown:** it describes pictures and does not reliably transcribe them.
- **Asking for a box around every value:** costly. Our test placed 81% correctly (141 of 175). Ask only for the values behind a finding.
- **Clef instead of Qwen, for now:** Cloudflare's decision model is [trained from Qwen3.8-27B](https://huggingface.co/Cloudflare/clef) and gives a probability per option. Sorting could cost about 29 neurons instead of 103 (estimate). It shrinks images to about 1 megapixel and gives no quoted evidence. Worth a small sorting test.

**Similar open-source tools:** [DocuRule](https://github.com/wangyinlong-wang/docurule-ai), [doc-intel-agent](https://github.com/avinashbadgu/doc-intel-agent) and [ParseFlow](https://github.com/Tyagiquamar/parseflow-ai) use our pattern: AI reads, code decides, a person reviews. They add source quotes or page positions, which we could learn from. The first two are tiny projects (0 to 1 stars), so they show a common pattern, not proof that it works.

## 4. What would impress most
1. **Click a finding, see the spot on the paper.** Show the rule, both values and the highlighted number. Use PDF text for exact positions and one small AI request for photos.
2. **"What does this edit change?"** When a rule is edited, show an example whose answer flips, such as "total 500: pass, now problem". `shared/explain.ts` already builds examples. Google released [formal checks for CEL rules](https://opensource.googleblog.com/2026/08/) in August 2026, so the topic is current.
3. **A chart of wrong answers caught against papers sent to a person**, measured on new papers.
4. **An honest blog story:** "Our AI never said 'not sure', so we read its probabilities." The failed tests are already logged, and that is rarer than another agent demo.

Suggested order: 1 before opening the demo, then 2, 4 and 6, then 5, 3 and 7.

## 5. Not verified
- Whether Cloudflare returns token probabilities for Qwen, especially together with a JSON schema.
- **Processing limit of Durable Objects on the free plan.** One page says 30 seconds; it also says normal Worker plan limits apply. The live PDF worked, but the account's plan is unknown. Settle this, since the design depends on it.
- The app's real neuron use. My figures come from the rented test machine, with different prompts.
- Whether a Gateway cache hit uses zero neurons. The docs imply it.
- Gemma's reading accuracy on our papers, and how it counts image tokens.
- The outside studies used other models or papers. None tested our setup.
- Whether PDF text extraction handles our real PDFs well. I saw the function but did not run it.
