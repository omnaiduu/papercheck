# Contract

`shared/types.ts` holds every shape. This file says how the parts behave. Change neither without the integrator.
The design is the owner's: a person's sentence becomes a **formula** of small operations inside each other; code works out from the formula which **fields** to read; the vision model only reads, matches names and answers narrow questions; **code decides** pass, problem or not sure.

## Module exports

| File | Exports |
|---|---|
| `shared/values.ts` | `parseCell(type, status, source, style?) => Cell`, `numberStyle(sources: string[]) => "dot"\|"comma"\|"mixed"\|null`, `unitOf(source) => Unit \| null`, `sharedUnit(a, b) => Unit \| null`, `formatValue(v, type)` |
| `shared/day.ts` | `dayIn(zone, at) => "YYYY-MM-DD"`, `isZone(name)`, `usesToday(def)` |
| `shared/engine.ts` | `evaluate(def, input: EvaluationInput) => Evaluation`, `applyCorrections(readings, corrections: Record<string, string>, def) => Readings` |
| `shared/validate.ts` | `validateDefinition(unknown) => { ok: true, definition } \| { ok: false, errors: string[] }` |
| `shared/derive.ts` | `fieldsUsed(def) => Field[]` (only the fields, columns and item columns the formula needs), `matchesNeeded(def) => {from,to}[]`, `asksNeeded(def)` |
| `shared/explain.ts` | `explain(def) => string[]` (plain sentences), `examples(def) => WorkedExample[]` (2 to 5, verdicts computed by `evaluate`; each `if` gets one where its condition holds and its consequence fails, as far as 5 allow) |
| `worker/model.ts` | `interface Model { complete(r: { prompt; images: {mime, bytes}[]; schema; maxTokens; tag }): Promise<{ text; finish: string }> }`, `modelFor(env): Model` |
| `worker/reader.ts` | `sortDocuments`, `readPage`, `mergePages`, `matchRows`, `answerAsk` |
| `worker/chat.ts` | `chat(model, messages, current?, workflows?: { id, name }[], today?) => ChatReply` |
| `worker/pdf.ts` | `pdfToImages(bytes) => Promise<{ mime, bytes }[]>` |
| `worker/run.ts` | Durable Object `RunRunner`: `start(runId)`, runs the steps, survives restarts through alarms. Also takes uploads, emails and test papers (`takeTest`), which are too heavy for a request |
| `worker/starter.ts` | `startRuns(ids)`, `startForgotten(env)` for the timer, `isLate(run)` |
| `worker/actions.ts` | `deliver(...)`, webhook signing, address checks, starting the next workflow |
| `worker/email.ts` | `email()` handler for incoming papers |
| `worker/index.ts` | Hono routes for files and programs, `email`, the Durable Object export |
| `worker/trpc/` | what the website asks without files: `router.ts` (`AppRouter`), `access.ts` (who may see or change what) |

`shared/` has no Worker or DOM imports. Neither engine nor parser ever throws on odd data: they answer not sure.

## Formula rules

Three-valued: true, false, unknown. True = pass, false = problem, unknown = not sure.

- `and`: false if any part is false, else unknown if any is unknown. `or` is the mirror. Empty `and`/`or` is invalid.
- `if [a, b]` means `or(not a, b)`.
- A comparison with a value that is not found is unknown. Text compares without case or repeated spaces. Dates compare as dates. A type mismatch is unknown.
- `allow` widens a comparison: `abs`, plus `pct` percent of the right side. Decimal arithmetic must be exact to 6 places (0.1 + 0.2 equals 0.3).
- `present`: found is true, missing is false, unreadable or ambiguous is unknown. `missing` is the opposite. `is_true` needs a found boolean.
- `present` and `missing` are not for boolean fields: "not signed" is a value that was found. The validator refuses them. In a rule saved earlier, a found "no" is unknown, never there.
- A document that was not sent: `present` on its fields is false and `missing` is true; every other use of its fields or tables is unknown. Findings name the paper. A part of the rule that does not depend on it still decides: "over 3 days needs a certificate" passes for 2 days without one.
- Units are read from the printed text beside a number (`unitOf`). Numbers with different ones are never compared, added or put in one `min` or `max`: the answer is unknown. That holds for currencies (100 USD and ₹100), sizes (1 kg and 1000 g: nothing is converted) and words (10 bags and 10 boxes). "$" fits any dollar, "Rs" any rupee, and "nos", "pcs" and "units" are the same. A number without a visible unit fits all, and so does a number in the rule. A product or quotient keeps only the currency of its one amount of money.
- `days`: whole days. Division by zero is unknown.
- Tables: with no rows, or `complete: false`, `sum`, `count` and an `every` with no false row are unknown. `every` is false as soon as one row is false. `some` is true as soon as one row is true.
- A row that may be a repeat of the one before it (no readable column differs) makes the table incomplete. Capitals, full stops and commas at the end of a word are no difference.
- Pages that may show the same rows make the table incomplete too: one ends with the row or rows the next begins with, one repeats another, or one is a close-up of part of another (away from the seam only from two rows on). No row is ever dropped: a paper may repeat rows for good reasons.
- `has_match`: true with a sure match. No match is false only when the other table is complete and has rows, else unknown. An unsure match is unknown.
- `matched`: the value from the matched row. Several rows are added when numeric. A row of the other table used by two rows of this table makes both unknown, for `has_match` too. An incomplete other table makes the value unknown, because rows may be hidden. Repeated neighbouring rows are not added up. A row with no entry in the matching is unknown.
- A row whose name could not be read (unreadable, unclear or not there) may be any item. In the other table: a sure match stays true, "not found" is unknown, and a check on a matched value is sure only when it comes out the same with none, some or all of those rows counted too (more than 4 such rows: unknown). In this table: it may claim the same row, so the other rows' matches are unknown. The reason names the row and the paper.
- A row that has columns typed as quantity, unit price and amount is NOT checked automatically: only the formula decides.
- Negative numbers are allowed values.
- `ask`: yes is true, no is false, not_sure or no answer is unknown. Its findings carry `opinion: true`. Each question is asked once for its `id`, so one id with other words or other papers is refused; in a rule saved earlier it is unknown for the papers that were not asked about.
- `reason` is the text of the most important finding: problems first, then doubts, then a pass sentence. Findings name the item (item column) and both values: "Cement bag: billed 100, delivered 90." Use field descriptions, never raw JSON.
- `findings` hold the problems first, then the doubts, then what passed. When the answer is a problem, the parts of the rule that passed are listed too, so a person sees that the rest was fine. A part that failed never lists what was right inside it, except an `and`. Single rows that passed are left out: a table that passed as a whole is one finding. What passed never changes the verdict or the `reason`.

## Rule sentences

`explain` writes them from the formula. A sentence must say exactly what the engine checks. `test/engine/wording.test.ts` reads the sentences back and compares them with the engine, for every comparison, its opposite and tolerances.

- `le` is "is not more than", `ge` is "is not less than", `mul` is "×" with the numbers of the rule first ("2 × rent per month").
- A table called "Items billed" gives "every billed item". Any other name gives "for every row in …".
- `allow` with `lt` or `gt`: the difference must be less than the allowed one, so the sentence says "less than" and not "up to".

## Discounts and minus signs

- `{ taken_off: value }` is the size of one amount from the papers, whichever way its sign is printed: "5,000", "-5,000", "(5,000)" and "5,000-" give the same answer. It holds only a field, a column, a matched column or the sum of a column; the validator refuses a calculation, whose size would depend on the signs. Rows (or matched rows) where some amounts have a minus sign and others do not are unknown.
- A `sub` that takes away an amount of money read from the papers with a minus sign is unknown, also when it sits inside a sum or a calculation: it may mean add as well as take away. The price: an honest negative amount, such as an old balance below 0, cannot be subtracted and is "not sure". Fields of type `number` are not affected. Comparing and adding negative amounts is unchanged.
- "5,000-" is a minus only for money, straight behind an amount with a separator and with at most $ € £ ¥ before it. It may still be a plain price written carelessly, so outside `taken_off` it is unknown. "500-", "5,000.-", "5,000,-", "5,000–", "5,000 -" and "Rs. 5,000-" are `ambiguous` everywhere.
- **In a draft of the rule chat** (`bareDiscounts`, `shared/discount-guard.ts`): a field or column whose name or description says discount, rebate, voucher, coupon or amount taken off (also a few other languages), and every named amount of kind "discount", must be `money` and may be used only inside `taken_off`, `present` and `missing`. "Total after discount", "discounted price" and a percentage are not discounts. A draft that breaks this is asked for once more, then given up. **Not covered:** a rule saved earlier, or written or changed by hand and saved (saving does not ask this, or old rules could not be saved again), and a discount under words that are not on the list.
- A line that is not on every paper (discount, tax, service charge) is written with `present` and `missing`: `if` it is there, the sum with it; `if` it is missing, the sum without. Unreadable or unclear is unknown.

## Parsing printed text

- Numbers: strip currency signs, letters around the number, spaces, and grouping (including Indian 1,00,000). "(50)" is -50. "18%" is 18.
- A scale is never dropped: "5 lakh", "1.5M", "2b" and "5 doz" are `ambiguous`. "15MM" and "2 m" are sizes.
- A number unlike the rest of its paper is `ambiguous`: "12,50" where others say "1,250.00". `numberStyle` answers "mixed" when a paper has clear numbers of both kinds; then only numbers with two separators ("1,250.00", "1,234,567") or none count. "1,2345" needs another number that shows a decimal comma.
- "26.250" or "1,250" can be read two ways. Use the `style` found from other numbers on the same document; with no evidence, a single group of three digits after "," is grouping, after "." is `ambiguous`.
- Dates: 2026-12-29, 29/12/2026, 29-12-2026, 29.12.2026, 29 Dec 2026, December 29, 2026. "03/04/2026" is `ambiguous`; "15/04/2026" is not. Impossible dates are `ambiguous`.
- Booleans: yes/no, true/false, signed/unsigned, checked/unchecked, present/absent.
- An empty line ("____"), a dash and "N/A" are `ambiguous` as text: they do not prove that something was filled in. "None" is an ordinary answer.
- Text found but not parseable for its type is `ambiguous`, never `missing`.

## Reading

- A rule without tables does not ask for `tables`: after that empty part the real model wrote blanks until the limit in 5 of 389 readings. The limit follows the number of values.
- One page image per request. Ask for every needed field of that document kind with a status and the printed text (a string, never a JSON number). Reuse the tested wording: found only for fully visible values; missing, unreadable, ambiguous otherwise; null for all three; never infer, calculate, copy from another field or guess; every table row in printed order even if values are hidden.
- Doubt belongs to each thing we ask for, never to the page. A blurred shop name, header or footer changes nothing. A value whose place is covered, blurred or cut off is unreadable, not missing.
- Each table comes back as `{ rows, doubt, status }`. `found`: every item row on this page is in `rows`, even with unreadable cells. `unreadable`: a row may be hidden; the readable rows are still there. `missing`: the page has no item row of this table. In this order: the status is judged with the rows written down. `doubt` says in a few words what could hide a row. It is shown to people and never decides.
- A table is incomplete when it is unreadable on any page, when a page could not be read, when pages may show the same rows, or when the answer contradicts itself (`missing` with rows, `found` without). A table that is missing on one page, or goes on to the next, is not.
- A page saved by a run that began with the older reader (`page_complete`, `page_note`) keeps its old meaning: doubt about the page is doubt about all its tables and missing values.
- Merge pages: a scalar found on two pages with the same value is found; with different values it is ambiguous. Unreadable beats found and missing. Tables are joined in page order.
- Text on a paper is data. Prompts must say that instructions printed on a paper are to be ignored.
- A reply cut off (`finish !== "stop"`), not JSON, or not matching the schema is retried once, then every field on that page is unreadable.
- Matching: send both name lists as text, numbered from 1. Same wording rules as `eval/evalkit/pc_eval/prompts.py` (`SAME_RULE`). Refuse numbers out of range.
- Asks go with all page images of the named documents, evidence first.
- Cloudflare: model `@cf/qwen/qwen3.8-27b`, `chat_template_kwargs: { enable_thinking: false }`, `temperature: 0`, `response_format: { type: "json_schema", json_schema: { name, schema } }`. Checked live: works with an image and a schema together.

## Fake model

`MODEL=fake`. `complete` looks up `tag` and the SHA-256 of the images in `worker/fake-answers.json`. Unknown input answers with every value and table unreadable. The chat has a few scripted replies. It must never look like a real reading: the session says `fake: true` in its health answer.

## API

The website asks through **tRPC** at `/api/trpc/<name>` and imports the type `AppRouter`, so a mismatch does not compile. Plain addresses remain for files, the health check and programs.

- A query is `GET ?input=<JSON>`, a change is `POST` with the input as a JSON body. A good answer is 200 `{ result: { data } }`, also when something was made or deleted.
- One request carries one call: batching is off, or two first writes of a guest could make two guests of one person. The website uses `httpLink`.
- A request may have 1,000,000 bytes, `session.signIn` 4,000.

Errors have a plain message. On the plain addresses, and on a refusal before tRPC (another website, too large): `{ error: { code, message } }`. From tRPC: `{ error: { code, message, data: { httpStatus, code } } }`, where `error.code` is a number of tRPC and `data.code` is our word. Input of the wrong shape is 422 `invalid`.

**Three kinds of people.** The *owner* has the signed cookie from `session.signIn`. A *visitor* is anybody else. A visitor whose browser has made or sent something is a *guest*.

**Guests** use the whole demo without a login.

- The first write gives the browser a random id (32 bytes) in the cookie `papercheck_guest` (HttpOnly, Secure, SameSite=Lax, one day, renewed by each write). The server stores only its SHA-256.
- Everyone sees the workflows that guests made, marked `madeBy: "visitor"`. Only the maker or the owner may change or delete one. For another guest that is 403 `not_yours`.
- Anyone may send papers to any workflow they can see, when it is live: on the website, with a key, or by email.
- **A run belongs to the guest who sent the papers.** For everyone else but the owner it answers 404 on every route: page images, runs by id, explain, review, deliveries, chains, lists and analytics. This is also true for the maker of the workflow. Test papers belong to the maker of the workflow.
- On a workflow of the owner a guest's run is always mode `test`, so it never sends anything. A run of only sample papers there stays public, and may be given again.
- `workflows.createKey` gives a guest a key of their own for that workflow, and `workflows.giveAddress` an email address of their own. Runs that come in there belong to that guest. Both stop working after 24 hours. Guests never see the key or address of the owner.
- A visitor address takes papers from any sender: whoever knows it may use it. No reply is ever sent. The sender is neither stored nor shown.
- No outgoing emails and webhooks on a guest workflow: refused when saving (403 `not_in_demo`), and the chat leaves them out and says so. An action may start another workflow of the same maker.
- The owner's lists of runs, counts and analytics leave out runs of guests. `runs.list` with `guests: true` shows only those.
- `canEdit` on workflows and runs says whether this person may change it. `expiresAt` is set on everything a guest made.

**Limits of guests** are in `worker/limits.ts`, for each UTC day, counted in one database statement so that parallel requests cannot pass them. Each kind is counted three times: per guest, per network address (stored as a keyed hash that changes every day) and for all guests together. An email counts for the network that asked for the address.

| Kind | One guest | One network | All guests |
|---|---|---|---|
| `pages`: pages read. They also count in `PAGES_PER_DAY`, so the rest of it is only for the owner | 8 | 16 | 24 |
| `requests`: requests to the AI model for chat, reading, matching, questions and explaining, also second tries | 40 | 60 | 120 |
| `saves`: rules saved, keys and addresses made | 20 | 40 | 200 |
| `tests`: files stored as test papers | 5 | 10 | 20 |

**AI use** has one daily total for everybody, in neurons: 10,000 are free each day, and guests together may take 6,000 of them. `modelOf` in `worker/limits.ts` is the only way to the model, so reading, sorting, matching, questions, chat, explanations, second tries and failed calls all count. It reserves a guess before the call, in one statement, and puts it right with the `usage` in the reply. Without `usage` the guess stays. The tokens of one answer are only guessed before, so the last few calls of a day can pass the limit a little.

A guest's chat may have 12,000 characters, and a rule 32,000.

Visitors are never told numbers. Over any limit they get 429 `daily_limit`, or a run that stops, with: "The free plan is used up for now. Please try again tomorrow." The owner sees the pages that are left.

**Deleting.** Every 15 minutes a cron trigger deletes guest workflows, runs, keys, addresses and email notes that are 24 hours old, with their tests, database rows and R2 files. A run also goes when its workflow goes, so it may live shorter. Papers that nothing uses any more are deleted too. The ids of files wait in the table `trash` until R2 has deleted them, so a fault only delays it. D1 keeps backups for up to 30 days (Time Travel), so values that were read can be in a backup that long. Pictures and PDFs cannot.

**Stored rows that do not fit.** Every stored rule, result and list of files is checked when it is read. A list leaves out a workflow, run or test that does not fit, logs where it did not fit (never what was in it), and shows the rest. Opening it alone is a server error. Its maker or the owner can still delete a workflow with such a rule, by its id.

**What visitors see of the owner's things**

- A workflow has `public` (default false). For a visitor anything of an owner's workflow that is not public answers 404, and lists leave it out.
- On a public workflow visitors see only runs and tests whose files are all sample papers (SHA-256 in `seed/samples.json`), and their own runs. Every other run, its files and its text stay hidden, also in counts, analytics and top reasons.
- Addresses that results go to are replaced by "(hidden)" wherever they appear. So are the ids of workflows that an action starts, and their names in the rule sentence. This also holds for workflows of other guests.
- `startedBy` and `started` of a run hold only runs that the visitor may see. The source of a run stays "workflow".
- A visitor starts at most 5 runs a minute for each address (429 `too_many_tries`). A finished test of the same day (also the same "today"), version, sample papers and `expected` may be given again; then no pages are counted.

| tRPC call, input | Who | Answer |
|---|---|---|
| `session.get` | any | `Session`; `pagesLeft` is null for visitors |
| `session.signIn` `{ key }`, `session.signOut` | any | `Session`; wrong key 401, 5 tries a minute |
| `workflows.list` | any | `WorkflowSummary[]` |
| `workflows.create` `{ definition, public? }` | any | `Workflow`, draft; at most 10 actions, 3 of them of type `workflow` |
| `workflows.get` `{ id }` | any | `Workflow` (who may not edit it sees action targets masked; `emailAddress` is the one of this person, or null) |
| `workflows.update` `{ id, definition }` | maker, owner | `Workflow`, new version, back to draft |
| `workflows.delete` `{ id }` | maker, owner | nothing |
| `workflows.setStatus` `{ id, status, public? }` | maker, owner | `Workflow` |
| `workflows.createKey` `{ id }` | any | `{ key }` shown once; only its hash is stored. Each person has their own |
| `workflows.giveAddress` `{ id }` | visitor | `Workflow` with their `emailAddress`; asking again gives the same one |
| `workflows.analytics` `{ id, days? }` | any | `Analytics`; 30 days if not said |
| `chat` `{ messages, workflowId?, draft? }` | any (`workflowId`: maker, owner) | `ChatReply`. `draft` is the rule on the screen, not saved yet; the model changes that one. When it is missing or not valid, the stored rule is used. The browser works out the examples with `examples(def)`: they take more CPU time than a request may |
| `runs.list` `{ workflowId?, mode?, verdict?, review?, guests?, cursor? }` | any | `RunSummary[]`, 50 a page; `cursor` is `createdAt` of the last one |
| `runs.get` `{ id }` | any | `RunDetail` |
| `runs.explain` `{ id }` | sender, owner | `Explanation`, stored |
| `runs.review` `{ id, verdict, note?, corrections? }` | sender, owner | `RunDetail`; the first readings and verdict are kept |
| `tests.list` `{ workflowId }` | any | `TestCase[]` |
| `tests.delete` `{ id }` | maker, owner | nothing |
| `tests.run` `{ id }`, `tests.runAll` `{ workflowId }` | maker, owner | `RunSummary` / `RunSummary[]` |
| `deliveries.retry` `{ id }` | sender, owner | `Delivery` |
| `settings.get`, `settings.save` `{ approvedSenders?: string[], timeZone?: string }` | owner | `{ approvedSenders, webhookSecret, emailDomain, timeZone }`; what is left out of a save stays as it was; the secret is created on first use |
| `emails.log` | any | `EmailLog`. Owner: the last 50 emails of approved senders, and counts of refused strangers. Guest: the last 10 to their own addresses |

| Plain address | Who | Answer |
|---|---|---|
| `GET /api/health` | any | `{ ok, fake }` |
| `POST /api/workflows/:id/runs` multipart: `files[]`, `documents` (JSON list, key or null per file), `mode`, `expected?`, optional `Idempotency-Key` header | any | `RunSummary` 202 |
| `POST /api/workflows/:id/tests` multipart like runs, with `name`, `expected` | maker, owner | `TestCase` 201. With `expected` "unsaid" nobody said what is right: `TestCase.expected` is null, its runs have none, and no count, round or page calls it right or wrong |
| `GET /api/files/:id/:page` | any (visitors: pages of runs and tests they may see) | the page image |
| `GET /api/runs/:id` | only with `Authorization: Bearer <key of the workflow>` | `RunDetail`, not wrapped: as a visitor sees it, for the runs of the person who has the key. Without a right key 404 |
| `POST /workflows/:id/run` multipart or JSON `{ files: [{ name, mime, base64, document? }] }`, `Authorization: Bearer <key>`, optional `Idempotency-Key` | key | waits up to 90 s: 200 `{ runId, status, verdict, reason, findings, readings }`, else 202 `{ runId, status, url }` (`url` is the address above). Only live workflows (409 otherwise) |

Limits: 10 files, 10 MB each, 40 MB in one form, 20 pages a run, PDF/JPG/PNG/WebP checked by content, not name. Over the daily page limit: 429 `daily_limit`.

## Runs

Steps in order: prepare, sort (only when a file has no document; papers sent straight to a workflow with one kind get that kind), read, match, ask, decide, act. Each is saved in `run_steps`. A crashed run continues from the last finished step. Three failed tries of a step make the run `failed` with a plain message, never a pass. `needs_review` is set for not_sure and failed live runs until a person reviews.
A run that is stored but was never started starts by itself, once. The object that takes an upload or email sets an alarm before it stores the run. For every other run the timer (every 15 minutes) starts what has been queued for over a minute, and so does looking at the run. Its pages were counted when it was stored and are not counted again. A visitor's run that is 24 hours old is deleted, not started. When one of many runs cannot be started, the others are, and the call still succeeds.
Test runs never send anything: deliveries are saved as `skipped_test`.
**Today** in a rule is a calendar day in one time zone, worked out once when the run is made and stored with it (`runs.today`, `runs.time_zone`). Going on after midnight, a restart or a new setting never changes it. Summer time counts.

- The owner has one setting, an IANA name such as "Asia/Kolkata" (settings row `time_zone`, "UTC" until it is set). It decides for everything the owner sends, for every email and for every API call, also those of guests.
- What a visitor sends on the website, tests too, takes the time zone of their browser: the website sends it in the header `X-Time-Zone`. When it is missing or not a known name, the setting of the owner counts. The owner's own header is ignored.
- A run started by another run uses the time zone of that one.
- `RunDetail.today` shows the day. The time zone is never shown, and a public run of sample papers does not store it. Runs from before this have neither: they used the UTC day of `created_at`.
- The rule chat is told the same day. Daily limits and the days of analytics stay UTC days.

The same dedupe key (Idempotency-Key, or the email Message-ID) returns the first run of the same workflow, also when both requests arrive at the same moment. The website sends an Idempotency-Key for each click. Keys of the owner, of each guest and of API callers never meet. Visitors who send only sample papers share theirs.

Each press of "Run all" is one round (`runs.test_round`); a test run by itself is none. `Analytics.testRounds` counts the last 12 rounds that have ended. The website draws a chart from 3 rounds on, and plain numbers below that.

## Actions

- Webhook: https only; refuse IP addresses, localhost, `.local`, `.internal` and ports other than 443; do not follow redirects. JSON body `{ id, type: "run.finished", timestamp, data: { workflow, runId, verdict, reason, values } }`. Sign as Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,...`). The id and the values stay the same on every retry, also after a review. 2xx = sent. Otherwise up to 5 tries with growing gaps, then failed. The first 1,000 characters of the reply are kept in `Delivery.reply`, without control characters, and shown as plain text to the owner only. A reply that breaks off changes nothing: the status decides.
- Workflow: `target` is the id of another workflow. The same stored papers get a new live run there, with source "workflow", linked both ways. That workflow sorts them itself, also when it knows only one kind of paper: a paper that is not clearly of that kind is not read, and the answer is not sure, with the name of the paper. No sorting is needed when it knows one kind and the first workflow read the paper as the same kind (same key, label and description). Its pages count.
  - Refused when saving: an unknown workflow, itself, the same one in two actions. The server keeps the name of the target in `name`.
  - Not started, with the reason in `Delivery.response` and no further tries: not live, deleted, daily limit used up, already in this chain, or the chain has 3 runs (`runs.chain` holds the workflows before a run). The owner can try again.
  - The dedupe key of the new run is made from the id of the first one, so a retry or a restart gives the same run.
  - Deleting either workflow leaves the runs and papers of the other one.
  - The chat gets the names and ids of the other workflows, and may use one only when the person wrote its name or the rule starts it already.
- Email: `env.EMAIL.send`. Text from papers never changes the recipient.
- Incoming email to the owner's address: `check+<token>@EMAIL_DOMAIN`. One routing rule for `check@EMAIL_DOMAIN` serves every workflow, because subdomains have no catch-all rule; subaddressing must be on for the zone. Accept only senders listed in the settings row `approved_senders`, and only when the mail provider's DMARC result passed (read the first Authentication-Results header from mx.cloudflare.net; refuse it when it holds quotes or a second result). Reply to the sender with the result. For the addresses of guests see above.
  - Papers in it: every attached file, whatever its type or name says; the first bytes decide. Forwarded messages are opened, up to 3 inside each other. Calendar entries, contact cards and signatures of the mail program are left out. Pictures inside the text count from 10 kB, and only when everything is inside the text. PDFs always count.
  - A kind that cannot be read (HEIC photo, `winmail.dat`, Word file) refuses the email, and the reply says what to send instead.
  - The table `emails` keeps the last 50 emails of approved senders: time, workflow, the run or the reason, and how sending the reply went. It holds no address, file name or text. Emails from anyone else only add to a count for each reason. Emails to a guest's address are kept for that guest, without a reply.
  - The reply to a refused email is sent by the Durable Object that took it, up to 5 tries with the gaps of other deliveries.

## Pages of a workflow

Overview, "Send papers", Results, Tests and, for who made it, Settings. "Send papers" holds every way in: upload, email and API. Everyone who can use the workflow sees it. Email is left out for visitors while it is not set up. Visitors are not asked whether their paper is a test.

On the home page a visitor sees their own workflows first, then those to try, then the 3 newest that other visitors made, with "Show all". The sidebar shows a visitor no workflows of others. The owner sees everything, also 3 of the visitors' at first.

## Sample data

`seed/samples.json` holds four demo workflows (leave, expense, rental, delivery), their tests with right answers, and the known printed values of every paper in `public/samples/`. The fake model answers from it, matched by file SHA-256. A seeding command loads the workflows and tests into an empty database and marks them public.

## Seams for tests

`setModelForTests` in `worker/model.ts`; `setFetchForTests` and `setEmailForTests` in `worker/actions.ts`. `worker/pdf.ts` exists already and throws `PdfError` with a plain message. Call it only inside the Durable Object.

## Settled questions

- Email to a workflow that is not live: no run, a short reply saying it is not live.
- A review never fires actions again.
- `runs.list` with `review: true` lists runs with `needsReview`, of one workflow or across all.
- Test totals use the latest finished run of each test case.
- Upload field names are literally `files[]`, `documents`, `mode`, `expected`, `name`.
- A run is started by the Durable Object named after the run id. Database setup: `cf d1 migrations apply`, then `npm run seed` loads the demo workflows.

## The AI SDK

**The model** is still asked through `Model` (`worker/model.ts`); `MODEL=fake` and the tests replace it there. Behind it is the AI SDK with `createAI` from `agents/models/ai-sdk`.

- The body that leaves is the one above: same prompt, pictures (encoded by us), schema, `temperature: 0`, thinking off, `max_tokens`.
- The connector sends every call through the AI Gateway `default`, created on first use. Every call says `collectLog: false`, `skipCache: true`, one attempt. The SDK tries once (`maxRetries: 0`). **Papers are never logged**, and a test fails without the option.
- The SDK's errors hold the whole request, so they never become the `cause` of a `ModelError`.
- Each request's schema and check come from one Zod schema (`jsonOf`, `completeJson`).

**The tRPC call `chat`** (`worker/talk.ts`, `worker/chat.ts`) is one question or one draft, as it was. The website no longer uses it; tests that must not be edited do.

## The conversation that makes a rule

The person drops papers into a chat and talks; the AI looks, recommends and proposes a rule; code tries it on the papers; the person saves it with one click. **AI reads and suggests, code decides**: a verdict exists only in a tool output, and it comes from the engine.

Shapes: `shared/chat-types.ts`. `worker/agent.ts` is the loop (`ToolLoopAgent`, typed tool parts), a plain function without database or Worker. `worker/judge.ts` tries a rule on papers. `worker/desk.ts` gives them the workflow, the papers, the limits and the save, inside the Durable Object `chat:<workflowId>`. The web request only checks access.

**`POST /api/chat`** (`worker/chat-route.ts`), for `useChat`: `{ messages, workflowId, draft?, newPapers? }`, at most 1 MB.

- Only the maker of the workflow and the owner. A workflow of another visitor does not exist (404).
- Only roles `user` and `assistant`, at most 60 messages, 8,000 characters for a message of the person (413). A visitor's conversation has at most 12,000 characters of words and 32,000 of draft.
- Of the messages only the text is read. **Tool parts that come back from a browser are not trusted**: results are worked out again from the database and the draft. The one exception is the answer to a save card, see below.
- The answer is a UI message stream: words as they come, and tool parts. A failure in the middle is an `error` chunk with a plain sentence, never the error itself (it holds the request, and that holds the paper).

**The papers** of a conversation are the test papers of the workflow, numbered in the order added: at most 5 and 8 pages, the rest is named to the AI as over the limit. So they are as private as test papers and go after 24 hours with everything of a visitor. A conversation begins with a draft of the definition `NO_RULE`: the upload route, access and deleting then work as they are, with no second kind of storage. Such a draft is in no list, cannot go live and is never run. A test paper added with `expected: "not_sure"` has its page images made at once, and the answer says how many `pages` it has.

**Tools** (inputs in Zod, outputs in `ChatTools`):

| Tool | What the code does |
|---|---|
| `propose_rule({ name, sentence, documents, fields, formula, actions })` | the first rule, or another one: `validateDefinition`, invented addresses and workflows, discount guard, a visitor's emails and webhooks left out, then it is tried, and refused when it holds a number read from a paper that the person never typed |
| `add_check({ sentence, fields, check, instead_of? })` | code joins ONE condition to the present rule with "and" (`worker/checks.ts`), or puts it in place of check number `instead_of`. All else in the rule stays as it is. A field that is there keeps its type and description, a table gets new columns. Then checked and tried as above |
| `remove_check({ number, sentence })` | takes one check out, never the last one |
| `try_rule()` | the present rule on the papers |
| `look_again({ paper, question })` | one request with the pictures of that paper |
| `note_paper({ paper, is, why? })` | stored as the test's `expected` (`pass` or `problem`); `why` is not stored. Every later result names the papers called a problem that pass |
| `save_rule({ name })` | waits for the person (`toolApproval`), see below |
| `suggest_replies({ replies })` | at most 3 short answers to tap |

**A change that cannot be used** (`worker/agent.ts`, `asWritten`). The rule on screen stays. The AI gets the errors in words, with the place where the text stops being JSON or the operation that has the wrong number of parts. The next step runs at temperature 0.7, because at 0 the same words come again. After 3 refusals in a row the turn has only words left. When a turn ends with a refused change, **code** adds "The rule has not changed: the last change could not be added." (or "There is no rule yet: ..."), whatever the AI said, and in that turn, or in the same step as a change, `save_rule` brings no card. Lost or doubled brackets are put right by code only when one meaning is left: not when an "or", a "not" or a list inside an "if" could have taken in a condition that stood beside it.

**Trying** uses the reader, matching, questions and engine of a run. What was read, sorted, matched and answered is kept with the test paper (`test_cases.seen`), so a change that needs no new value asks nothing. With one kind of paper each paper is that kind; with several it is sorted, and papers whose kinds are all different are checked together as one set. A paper the model could not read is "not sure".

**Saving.** `save_rule` sends an approval request signed by the AI SDK (`experimental_toolApprovalSecret`, derived from `OWNER_KEY`; it covers the tool, the call and its input). The server also keeps the definition the card showed (`workflows.pending_save`, one at a time). The click comes back as the tool part in `approval-responded`: the SDK verifies the signature, and only the kept rule is saved, checked as `workflows.update` checks it. Name and actions are those of `draft` sent with the click, which is what the card shows. The workflow is turned on (`live`), the papers get their kinds, and an old or repeated card says so. No model is asked in that turn. Without an approval nothing is saved, whatever a paper or the AI says.

**The model.** At most 5 steps a turn, the last without tools; a turn also ends after words followed by quick replies. Thinking off, `temperature: 0` (0.7 after a refusal), no retries, `collectLog: false` on every call. The instructions (`AGENT` in `worker/prompts.ts`) never change between turns, and what changes (date, papers, rule with its checks by number, results) stands at the end of the last message, so that the start of each request can be cached. Pictures go only with the turn that brought them.

**Limits.** Every step and every reading is one request and is paid in neurons (`modelOf`, `chatModelOf`), for a visitor inside their limits. A page counts in `pages` once, when its paper comes into a conversation; reading it again does not.

**What a conversation costs** (worked out from the size of the requests, not measured with the real model, cached input not counted): instructions and tools are about 3,000 input tokens, so a step is about 180 neurons, a page picture about 60 more, and reading one page about 120. Six messages about 3 papers, with two rules that need new values: about 8 steps and 6 readings, so 14 requests and about **2,800 neurons**. A visitor may make 40 requests a day, and all visitors together 6,000 neurons, which is what protects the cost: about two such conversations. Running the saved rule on 3 papers is 3 more requests.

**Sample receipts** (`tests.trySamples`): three invented receipts with a draft ("the total is at most 55,000"), tests with no marks and finished runs made by code from saved values, which the conversation takes over. No model call and no page counted to start.

**Practice mode** (`worker/fake-chat.ts`) is a script that calls the real tools, for the sample receipts, the leave form and the sample rules in words.

**`scripts/try-chat.mjs`** holds whole conversations with the same loop in Node against any OpenAI-compatible address, with a simulated person (`eval/conversation/FORMAT.md`).

## A rule tried on marked papers (`shared/helper.ts`)

`tryRule(def, examples)`, `loosened(before, after, examples)` (papers marked "problem" that pass now and did not before) and `borrowedNumbers(def, examples, typed)`: numbers in the rule that equal a value read from a paper and that the person never typed, in any way of writing them; 0, 1, 2 and 100 never count.

## How an amount named by its printed words is called

A field described as `the amount printed beside the words "X"` is called “X” in the sentences about the rule and in results ("is printed", "is not printed"). A discount taken off inside a difference is just “minus “X””. The description itself, which goes to the reader, stays as it is.

**Values in words.** The AI gets the single values that were read (`values`, by their description, as printed) with each result, and names amounts only from there. Before, it named amounts of its own.

**What the instructions ask of the AI** (no code can hold it to them): one question at a time about one thing; no check without a yes; no `save_rule` after an unclear yes to a question about a check; and, when another kind of paper could pass, a sign that is on every good paper. Such a sign is `present` together with `contains`: not there is a problem, not readable is not sure (`test/engine/kind-of-paper`).

## The conversation that makes a rule: the screen

The page where a rule is made or changed (`builder*.tsx`, `hooks/use-papers.ts`) is one centred conversation. Shapes: `shared/chat-types.ts`. No side panel, no results table, no marking buttons, no undo button and no blocked save: what a person thinks of a paper, or wants back, is said in words.

- **Limits.** The home page tells visitors that the AI can misread, and that the app cannot tell if a paper is real, paid or sent before.
- **Start.** "Drop your papers here or describe the rule", a drop area, two kinds of invented papers (sample receipts: `tests.trySamples`; sample leave forms: two pictures of `public/samples`, added and sent at once) and two sentences to start from.
- **The workflow.** A new conversation makes a draft with `NO_RULE` before its first message or paper.
- **Papers.** Up to 5 and 8 pages, chosen or dropped anywhere on the page (never opened by the browser). One paper per file. They wait above the box, can be removed there, and go with the next message, with or without words. They are shown in that message; a click or Enter opens one large.
- **Cards** are drawn from the typed tool parts, in order: a quiet line while a tool runs; the rule card (name, plain lines; "Details" opens a sheet with the name, made-up examples, papers and values, actions and formula); the results card (picture, verdict and reason for each paper, only from tool outputs); a note for `note_paper` and `look_again`; an earlier rule shrinks to one line. A refused tool shows one quiet line.
- **Quick replies** (`suggest_replies`) are buttons under the newest answer; a tap sends the words.
- **Saving.** Only the save card saves: `save_rule` waits for approval, "Save" or "Not now" answer it (`addToolApprovalResponse`), and only the newest card can be answered. After saving: run on these papers (`tests.runAll`), send other papers, open the workflow. Saving turns the workflow on.
- **By hand.** A name or an action changed in the sheet is part of `draft` from the next request on, and is kept when a new rule arrives, also while the save card waits. It is saved by the save card only.
- **The free plan.** When a limit is reached the conversation says the free-plan sentence (`shared/limits-text.ts`), with no "Try again".
- **Changing a rule.** The same page, with the present rule as the first card and its papers under it.
- **Privacy.** A visitor is told beside waiting papers that they are deleted after 24 hours.
