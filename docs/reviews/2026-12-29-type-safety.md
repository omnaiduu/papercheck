# Making wrong code fail early: tRPC, Drizzle, one Zod shape and more, 29 December 2026

Written by a researching agent. The owner decided on tRPC, Drizzle and the one Zod shape before this. The other tools are advice, waiting for the owner. The trial code (`rework-prototype`) was removed later and is in the git history.

**How I tested:** in a scratch copy of the app, taken before commit cdc09d2. Nothing was committed or deployed, and no AI was called. "Ran" means I saw the output. The starting point was 952 passing tests.

**Short answer:** the plan works on this stack. Four traps would hurt silently:
1. The `@hono/trpc-server` helper **loses the visitor cookie** on Hono 5.
2. The standard "forgotten await" lint rule **does not see Drizzle queries**.
3. D1 refuses more than 100 values in one query, so a plain Drizzle insert of 8 test runs fails.
4. `drizzle-kit pull` (stable version) forgets our partial indexes and unique columns.

## 1. tRPC: pin 11.37.2 (server, client, tanstack-react-query)

**Your split is right, with three additions.** Stay plain HTTP:
- `POST /workflows/:id/run`, email, `/api/health`, `GET /api/files/:id/:page`, and outgoing webhooks (they are not routes)
- **Both upload routes** (`/api/workflows/:id/runs` and `/tests`). For runs, the Durable Object reads the raw body because a normal request has only 10 ms of processing. tRPC supports FormData but would read it in the Worker.
- **`GET /api/runs/:id` for key holders**, because the public API returns that address in its 202 reply. The website uses `runs.get`.

**Moves to tRPC (26 calls):**
- session: get, sign in, sign out
- workflows: list, create, get, update, delete, status, key, address, analytics
- chat
- runs: all, by workflow, get, explain, review
- tests: list, delete, run, run all
- deliveries.retry, settings get and save, emails.log

**Mounting.** This passed for cookies, error codes and the other-website check:
```ts
app.use("/api/trpc/*", atMost(1_000_000), (c) =>
  fetchRequestHandler({ endpoint: "/api/trpc", req: c.req.raw, router: appRouter,
    allowBatching: false, createContext: () => ({ c, env: c.env, viewer: c.get("viewer") }) })
    .then((r) => c.body(r.body, r)))   // new Response(...) or @hono/trpc-server drops Set-Cookie
```
- One type error remains on the `app.use` line. Its tests pass, but the handler type needs fixing.
- **Use `httpLink`, not batching.** Two first writes in one batch gave a visitor two different cookies. A batch also shares one 10 ms limit.
- `writer(c)` changes the viewer, so read `c.get("viewer")` after it, not the old `ctx.viewer`.
- **Errors:** an `errorFormatter` kept our status, code and message (404, 401). Bad input becomes 400; today it is 422, so map it back.
- **Website:** use `createTRPCOptionsProxy`, made for browser-only apps.
- **Types:** importing `AppRouter` directly pulled the Worker's code into the website check and caused many false errors. Making `tsconfig.worker.json` a referenced project (`composite`, declarations only) fixed that. `seed/samples.json` must then be in its `include`.

| Cost, measured in Node | Result |
|---|---|
| Website | about 9.4 kB zipped more |
| Worker | about 15.8 kB zipped more |
| Processing | 0.13 ms a request, against 0.05 ms plain |

## 2. Drizzle: pin drizzle-orm 0.45.4 and drizzle-kit 0.31.11

**Why not 1.0:** rc.6 (20 Nov 2026) is still a pre-release, and its new folder layout changes the names D1 records for migrations. Drizzle's own docs now install `@rc`. My schema file also generated correctly on rc.6. Avoid the old relational queries (`db.query`), because 1.0 removes them.

**Live data stays untouched:**
- Write the schema by hand. I wrote all 16 tables and compared them with our migrations. Only harmless differences remained: `false` instead of `0`, and an explicit NOT NULL on primary keys.
- Keep `migrations/*.sql` as they are. Add `migrations/meta/` with a journal of the existing files and one snapshot.
- I ran this: "No schema changes, nothing to migrate". A test column then produced only `0006_add_note.sql`.
- `cf d1 migrations apply` stays the only thing that applies migrations. I did not run `cf` itself on this.

**Ran on local D1, all correct:** all-or-nothing batches, update plus insert-select, conditional upsert (20 parallel tries never passed the limit), JSON checked on read, `exists`, and joins.

**Keep as `sql` pieces inside Drizzle:**
- `reserve()` in `limits.ts`: all counters or none, in one statement
- `runShown`/`testShown` in `samples.ts`: privacy rules
- `sameReading`, the cleanup in `expire.ts`, analytics totals, `json_extract`

**`insertRuns` can become simpler.** Use one insert per run inside `db.batch`. A batch counts as one query, and the free limit is now [1,000 queries](https://developers.cloudflare.com/d1/platform/limits/), not the 50 our comments mention.

**Durable Object:** it uses the same D1 client. Its own key-value storage stays.
**Tests:** keep `applyD1Migrations`, and add the schema comparison as a test.

## 3. The workflow shape, written once

- I wrote it in Zod in 37 lines. TypeScript confirmed it equals `WorkflowDefinition`, and all four sample rules pass.
- **Replaces:** the types in `shared/types.ts`, the shape in `validate.ts`, and most of `SCHEMA` in `chat.ts`.
- **Keep the formula checker in `validate.ts`.** For a typo, ours says `"presnt" is not a known operation for a condition`. Zod gives a long nested error that the chat could not use for its repair.
- **Keep `formula` loose in the model's schema.** The full one has 36 recursive references, and I did not test Cloudflare with that.
- **tRPC:** use the shape for the reply. Take the input as `unknown` and run `validateDefinition`, so messages stay good.
- **Drizzle:** a small custom column parses JSON with Zod on read. A broken row then fails loudly.
- **Speed:** 0.13 ms per rule, against 0.01 ms for `JSON.parse`. Check single rows, but in lists select only name and sentence.
- **Skip `drizzle-zod`.** Our API shapes differ from the tables, so it removes almost nothing.

## 4. Where code escapes the type checker today

256 places in worker, shared and src, without mocks and shadcn files. There is no explicit `any`.

| Group | Count | Removed by |
|---|---|---|
| Non-null `!` | 97 | `noUncheckedIndexedAccess`. 70 do nothing today because that flag is off |
| Other `as X` | 49 | About 17 are formula code: the Zod shape helps some. Typed select components remove a few. Platform code stays |
| D1 `.first<T>` / `.all<T>` / `.batch<T>` | 31 | Drizzle |
| `call<T>` in `api.ts` | 29 | tRPC, except uploads and health |
| `JSON.parse(…) as T` | 17 | Drizzle JSON columns, about 15 |
| Durable Object `kv.get<T>` | 8 | Leave: the same class writes them |
| `error as Error` | 7 | One small helper |
| `completeJson<T>` | 5 | Pass a Zod schema instead |
| `as unknown as` | 4 | Platform gaps, leave |
| Generic `as T` | 3 | tRPC removes 2 |
| `JSON.parse` without a cast, and `null as …` | 3 + 3 | Fine |

**TanStack Router:** already used well. Params are typed, search params are checked with Zod, and I found no plain-text navigation. One gap: breadcrumbs use `to: string` and a cast (`app-shell.tsx:93-105`, `title.ts:5`), so a wrong breadcrumb link compiles.

## 5. Ranked tools

### Use now

| Tool | Agent mistake | Error I got |
|---|---|---|
| **tRPC** | Status `"archived"` | `Type '"archived"' is not assignable to type '"draft" \| "live" \| "paused"'` |
| | Reading `verdictText` | `Property 'verdictText' does not exist` |
| **Drizzle** | Status `"finished"` | `Type '"finished"' is not assignable to type '"queued" \| "running"…` |
| | `runs.workflowId` | `Did you mean 'workflow_id'?` |
| **Zod shape** | `{and:[…], or:[…]}` in one step | Refused |
| **Router** (have it) | `to="/workflow/$id"` | `Type '"/workflow/$id"' is not assignable to type …` |
| **`noUncheckedIndexedAccess`** | `const [first] = await db.select()…; first.id` | `'first' is possibly 'undefined'`. Without the flag it compiles. 34 places to fix |
| **`satisfies never`** (no library) | Adding a formula operation | **Today: no error in the rule code.** With this line at the end: `Type '{ between: … }' does not satisfy the expected type 'never'`. `evalExpr` needs a small rewrite first |
| **fast-check** | See the bug list | Found 2 of your 7 bugs. 6 checks took 3.6 s |
| **Oxlint, typed rules only** | Forgotten `await`; `db.delete(runs)` with no `where` | `Promises must be awaited`; `you will delete all the rows in a table` |
| **TanStack Intent** | Old API habits | Lists guides that ship with our versions: 21 for tRPC, 14 for Router. Not measured |

Notes:
- **Oxlint** takes about 1 second. Set `checkThenables: true`, or it misses Drizzle, where a query without `await` is never sent. Use `eslint-plugin-drizzle` for the `where` rules. Keep ESLint for React hooks.
- Our code has no forgotten awaits today. This matters because Drizzle makes the mistake silent.
- Also turn on `no-deprecated`. In typed ESLint it found 17 real uses, such as `ensureQueryData` and Hono's `createMiddleware`.
- **fast-check 5:** `await fc.assert(...)` and `import * as fc`.

### Later
- **Ids with their own type:** mixing a run id and a workflow id failed to compile. I found no such mix-up in our code.
- **TypeScript 7:** same 16 errors in 1.0 s instead of 8.6 s. But typescript-eslint supports only versions below 6.1.
- **Stryker** (breaks code on purpose to test the tests): 5 min 42 s for two files, with 377 changes unnoticed. Many were only wording. Try it sometimes on `engine.ts`.
- **API docs and a contract test** for the two public routes, made from Zod.
- **Browser and accessibility tests:** my axe try loaded error pages, so I have no result.

### No, for now

| Tool | Why |
|---|---|
| ts-pattern | Same catch as `satisfies never`, with a less clear message |
| knip | 2 needless exports, 5 false alarms about packages |
| dependency-cruiser | No bug. Some import cycles in worker; the 5 "errors" came from my own strict rule |
| React Doctor | One small list-key warning; contacts outside services by default |
| Effect, neverthrow, better-result (judgement) | `Refusal` already does this. Make its `code` a fixed list instead |
| t3-env (judgement) | `cf` already generates `Env` |
| standardwebhooks | 30 kB for 14 lines. Its checker accepted our signing method, so use it in a test only |
| Money and date libraries (judgement) | Ours can answer "ambiguous" |
| Sentry (judgement) | Cloudflare traces first |

Email parsing already uses postal-mime, and forms already use TanStack Form. I did not test Biome or fallow.

### Your seven bugs

| Bug | What would catch it |
|---|---|
| `present` passes on "no" | No library by itself. It is a decision about meaning, now in the validator |
| Two questions, one id | **fast-check found it** after 575 tries, in under 0.1 s |
| Overlapping pages counted twice | **fast-check found it** on the second try |
| Run stuck in queued | None. Needs a test that crashes between saving and starting, plus a cleanup job |
| Editing a paused workflow turns it live | None. Needs a test of the whole edit |
| Two actions with one id | The validator refuses it. With one shape, the form can refuse it too |
| Private data after sign-out | None. `signOut` only refreshes the cache; it should clear it. Needs a website test |

**Types stop wrong names and shapes. They do not stop wrong decisions.** Those need scenario tests.

## 6. Step order (every commit keeps all tests passing)

1. Add one `npm run check`: types, lint and tests. There is no CI, so agents must run it.
2. Turn on `noUncheckedIndexedAccess` and the Oxlint rules.
3. Add the fast-check tests and `satisfies never`.
4. Add the single Zod shape. Rerun the chat tests.
5. Add the Drizzle schema, journal and comparison test. No query changes yet.
6. Move queries file by file: settings, mailbox, guests, papers, auth, `index.ts`, run, intake, then `db.ts` and analytics.
7. Move `limits.ts` and the privacy SQL last, mostly unchanged.
8. Add tRPC beside the old routes. The old routes call the same procedures, so existing tests check both.
9. Move the website page by page. Turn `src/mocks/handlers.ts` (836 lines) into a mock router with the same types.
10. Move `seed.mjs` and the test helper `call()` to the new addresses, then delete the old routes and `api.ts` casts.

**Riskiest: step 7 with `db.ts`,** because a small slip could show private papers. To prove nothing changed, run old and new queries on the same data as owner, visitor and stranger, and compare the results. Keep `privacy`, `attacks` and `guests` tests unedited. **Second: cookies in step 8.** Keep my cookie test.

**Effort (judgement):** steps 6 and 9 are the bulk of the work.

**Sources:** [tRPC uploads](https://trpc.io/docs/server/non-json-content-types), [tRPC setup](https://trpc.io/docs/client/tanstack-react-query/setup), [Drizzle 1.0 changes](https://orm.drizzle.team/docs/v0-v1-changes), [Drizzle upgrade](https://orm.drizzle.team/docs/upgrade-v1), [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [Oxlint typed rules](https://oxc.rs/docs/guide/usage/linter/type-aware.html), [TanStack Intent](https://tanstack.com/intent/latest/docs/overview)

**Not verified:** processing time on Cloudflare itself, `cf` applying migrations with the new `meta` folder, and the moved privacy queries.
