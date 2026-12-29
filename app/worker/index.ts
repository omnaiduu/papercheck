import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"
import { nanoid } from "nanoid"
import { z } from "zod"
import { applyCorrections } from "../shared/engine"
import type {
  Action,
  RunMode,
  Session,
  TestCase,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { checkWebhookAddress } from "./actions"
import { analytics } from "./analytics"
import {
  countTry,
  hasKey,
  logIn,
  logOut,
  ownerOnly,
  readSession,
  sameOrigin,
  sha256,
  type App,
} from "./auth"
import { chat } from "./chat"
import {
  deliveryFor,
  fileShown,
  getRun,
  getTest,
  getWorkflow,
  hasEnded,
  listRuns,
  listTests,
  listWorkflows,
  now,
  resultOf,
  runAccess,
  runDetail,
  summaries,
  testFiles,
  testRows,
  visibleWorkflow,
  workflowFor,
  workflowNames,
  type DeliveryRow,
  type RunFilter,
  type TestRow,
} from "./db"
import { email } from "./email"
import {
  asRefusal,
  choice,
  invalid,
  notFound,
  notLive,
  Refusal,
  VERDICTS,
} from "./errors"
import { explainRun } from "./explain-run"
import { idempotencyKey, runFromOutside, takeUpload } from "./external"
import { failureKind } from "./failure"
import { createTestRuns } from "./intake"
import { modelFor } from "./model"
import {
  checkPapers,
  dropPapers,
  papersOf,
  readForm,
  servePage,
  storePapers,
  uploadOf,
} from "./papers"
import { runnerOf } from "./run"
import {
  approvedSenders,
  pagesLeft,
  saveSetting,
  webhookSecret,
} from "./settings"

export { RunRunner } from "./run"

type C = Context<App>
const MAX_ACTIONS = 10
/** Starting a workflow needs more queries than sending a message. */
const MAX_NEXT = 3
const app = new Hono<App>()

app.onError((error, c) => {
  const refusal = asRefusal(error)
  if (!refusal) console.error(c.req.method, c.req.path, error)
  const { status, code, message } = refusal ?? {
    status: 500 as const,
    code: "server_error",
    message: "Something went wrong on the server. Try again.",
  }
  return c.json({ error: { code, message } }, status)
})
app.notFound((c) =>
  c.json(
    { error: { code: "not_found", message: "This address does not exist." } },
    404
  )
)

app.use(async (c, next) => {
  await next()
  c.header("X-Content-Type-Options", "nosniff")
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store")
})
const atMost = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new Refusal(413, "too_large", "This request is too large.")
    },
  })

app.post("/workflows/:id/run", runFromOutside)
app.use("/api/*", sameOrigin, readSession)

// ---------------------------------------------------------------- session
app.get("/api/health", (c) =>
  c.json({ ok: true, fake: c.env.MODEL === "fake" })
)

const session = async (c: C, owner: boolean) =>
  c.json({ owner, pagesLeft: await pagesLeft(c.env) } satisfies Session)
app.get("/api/session", (c) => session(c, c.get("owner")))
app.post("/api/session", atMost(4_000), async (c) => {
  const { key } = await body(c, z.object({ key: z.string() }))
  await logIn(c, key)
  // Emails are sent without a request at hand, so they need to know where this app lives
  await saveSetting(c.env, "site_url", new URL(c.req.url).origin)
  return session(c, true)
})
app.delete("/api/session", (c) => {
  logOut(c)
  return session(c, false)
})

// ---------------------------------------------------------------- workflows
const JSON_LIMIT = atMost(1_000_000)

app.get("/api/workflows", async (c) =>
  c.json(await listWorkflows(c.env, c.get("owner")))
)
app.post("/api/workflows", ownerOnly, JSON_LIMIT, async (c) => {
  const read = await definitionIn(c)
  const definition = JSON.stringify(read.definition)
  const id = nanoid()
  const at = now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO workflows (id, public, definition, email_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(id, Number(read.public), definition, emailToken(), at, at),
    c.env.DB.prepare(
      "INSERT INTO workflow_versions (workflow_id, version, definition, created_at) VALUES (?, 1, ?, ?)"
    ).bind(id, definition, at),
  ])
  return c.json(await workflow(c, id), 201)
})
app.get("/api/workflows/:id", async (c) =>
  c.json(await workflow(c, c.req.param("id")))
)
app.put("/api/workflows/:id", ownerOnly, JSON_LIMIT, async (c) => {
  const id = c.req.param("id")
  const definition = JSON.stringify((await definitionIn(c, id)).definition)
  const [changed] = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE workflows SET version = version + 1, status = 'draft', definition = ?, updated_at = ? WHERE id = ?"
    ).bind(definition, now(), id),
    c.env.DB.prepare(
      `INSERT INTO workflow_versions (workflow_id, version, definition, created_at)
       SELECT id, version, definition, updated_at FROM workflows WHERE id = ?`
    ).bind(id),
  ])
  if (!changed.meta.changes) throw notFound("workflow")
  return c.json(await workflow(c, id))
})
app.delete("/api/workflows/:id", ownerOnly, async (c) => {
  const id = c.req.param("id")
  // Together, so that no run can come in between and lose track of its papers
  const [papers, deleted] = await c.env.DB.batch<{ id: string }>([
    c.env.DB.prepare(
      `SELECT rf.file_id AS id FROM run_files rf JOIN runs r ON r.id = rf.run_id WHERE r.workflow_id = ?1
     UNION SELECT f.value ->> 'id' FROM test_cases t, json_each(t.files) f WHERE t.workflow_id = ?1`
    ).bind(id),
    c.env.DB.prepare("DELETE FROM workflows WHERE id = ? RETURNING id").bind(
      id
    ),
  ])
  if (!deleted.results.length) throw notFound("workflow")
  c.executionCtx.waitUntil(
    dropPapers(
      c.env,
      papers.results.map((f) => f.id)
    )
  )
  return c.body(null, 204)
})
app.post("/api/workflows/:id/status", ownerOnly, async (c) => {
  const read = await body(
    c,
    z.object({
      status: z.enum(["draft", "live", "paused"]),
      public: z.boolean().optional(),
    })
  )
  await c.env.DB.prepare(
    "UPDATE workflows SET status = ?, public = coalesce(?, public), updated_at = ? WHERE id = ?"
  )
    .bind(
      read.status,
      read.public === undefined ? null : Number(read.public),
      now(),
      c.req.param("id")
    )
    .run()
  return c.json(await workflow(c, c.req.param("id")))
})
app.post("/api/workflows/:id/key", ownerOnly, async (c) => {
  const { id } = await getWorkflow(c.env, c.req.param("id"))
  const key = `pc_${nanoid(40)}`
  await c.env.DB.prepare("UPDATE workflows SET api_key_hash = ? WHERE id = ?")
    .bind(await sha256(key), id)
    .run()
  return c.json({ key })
})
app.get("/api/workflows/:id/analytics", async (c) => {
  const found = await visible(c, c.req.param("id"))
  const days = Number(c.req.query("days") ?? 30)
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw invalid("Choose between 1 and 365 days.")
  return c.json(await analytics(c.env, c.get("owner"), found, days))
})

const Talk = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8_000),
      })
    )
    .min(1)
    .max(60),
  workflowId: z.string().optional(),
  /** What the person sees now: the last draft with their own changes. Not saved yet. */
  draft: z.unknown().optional(),
})
app.post("/api/chat", ownerOnly, JSON_LIMIT, async (c) => {
  const { messages, workflowId, draft } = await body(c, Talk)
  const stored = workflowId
    ? (await getWorkflow(c.env, workflowId)).definition
    : undefined
  const shown = validateDefinition(draft)
  const current = shown.ok ? shown.definition : stored
  const others = (await workflowNames(c.env)).filter((w) => w.id !== workflowId)
  return c.json(await chat(modelFor(c.env), messages, current, others))
})

// ---------------------------------------------------------------- runs
app.get("/api/runs", async (c) =>
  c.json(await listRuns(c.env, c.get("owner"), filterIn(c)))
)
app.get("/api/workflows/:id/runs", async (c) => {
  const { id } = await visible(c, c.req.param("id"))
  return c.json(
    await listRuns(c.env, c.get("owner"), { ...filterIn(c), workflowId: id })
  )
})
app.post("/api/workflows/:id/runs", async (c) => {
  const visitor = !c.get("owner")
  const found = await visible(c, c.req.param("id"))
  const dedupeKey = idempotencyKey(c)
  if (visitor) {
    await countTry(c, "run")
    if (found.status !== "live") throw notLive()
  }
  const id = await takeUpload(c, {
    workflowId: found.id,
    source: "website",
    visitor,
    dedupeKey,
  })
  return c.json((await summaries(c.env, !visitor, [id]))[0], 202)
})
app.get("/api/runs/:id", async (c) => {
  const id = c.req.param("id")
  if (!c.get("owner")) {
    // A program that got no answer in time comes back here with the key of the workflow
    const access = await runAccess(c.env, id)
    if (!access?.shown && !(await hasKey(c, access?.api_key_hash ?? null)))
      throw notFound("run")
  }
  return c.json(await runDetail(c.env, c.get("owner"), id))
})
app.post("/api/runs/:id/explain", ownerOnly, async (c) => {
  const run = await runDetail(c.env, true, c.req.param("id"))
  if (!hasEnded(run.status)) throw stillRunning()
  const explanation = await explainRun(modelFor(c.env), failureKind(run), run)
  await c.env.DB.prepare("UPDATE runs SET explanation = ? WHERE id = ?")
    .bind(JSON.stringify(explanation), run.id)
    .run()
  return c.json(explanation)
})
const ReviewIn = z.object({
  verdict: z.enum(VERDICTS),
  note: z.string().max(2_000).default(""),
  corrections: z.record(z.string(), z.string().max(1_000)).optional(),
})
app.post("/api/runs/:id/review", ownerOnly, JSON_LIMIT, async (c) => {
  const { verdict, note, corrections = {} } = await body(c, ReviewIn)
  const run = await getRun(c.env, c.req.param("id"))
  if (!hasEnded(run.status)) throw stillRunning()
  const result = resultOf(run)
  if (Object.keys(corrections).length) {
    if (!result.readings)
      throw invalid(
        "Nothing was read in this run, so there is nothing to correct."
      )
    // The first reading of each value stays inside the cell
    result.readings = applyCorrections(
      result.readings,
      corrections,
      JSON.parse(run.definition) as WorkflowDefinition
    )
  }
  await c.env.DB.prepare(
    "UPDATE runs SET review = ?, result = ?, needs_review = 0 WHERE id = ?"
  )
    .bind(
      JSON.stringify({ verdict, note, at: now() }),
      JSON.stringify(result),
      run.id
    )
    .run()
  return c.json(await runDetail(c.env, true, run.id))
})
app.get("/api/files/:id/:page", async (c) => {
  const { id, page } = c.req.param()
  if (!c.get("owner") && !(await fileShown(c.env, id))) throw notFound("page")
  return servePage(c.env, id, page)
})

// ---------------------------------------------------------------- test papers
app.get("/api/workflows/:id/tests", async (c) => {
  const { id } = await visible(c, c.req.param("id"))
  return c.json(await listTests(c.env, c.get("owner"), id))
})
app.post("/api/workflows/:id/tests", ownerOnly, async (c) => {
  const { id: workflowId, definition } = await getWorkflow(
    c.env,
    c.req.param("id")
  )
  const form = await readForm(uploadOf(c))
  const name = form.get("name")
  if (typeof name !== "string" || !name.trim() || name.length > 200)
    throw invalid("Give the test a short name.")
  const expected = choice(form.get("expected"), VERDICTS, "expected")
  const files = await storePapers(
    c.env,
    await checkPapers(definition, papersOf(form))
  )
  const test: TestCase = {
    id: nanoid(),
    name: name.trim(),
    expected,
    files,
    lastRun: null,
  }
  await c.env.DB.prepare(
    "INSERT INTO test_cases (id, workflow_id, name, expected, files, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(
      test.id,
      workflowId,
      test.name,
      expected,
      JSON.stringify(files),
      now()
    )
    .run()
  return c.json(test, 201)
})
app.delete("/api/tests/:id", ownerOnly, async (c) => {
  const test = await getTest(c.env, c.req.param("id"))
  await c.env.DB.prepare("DELETE FROM test_cases WHERE id = ?")
    .bind(test.id)
    .run()
  await dropPapers(
    c.env,
    testFiles(test).map((f) => f.id)
  )
  return c.body(null, 204)
})
app.post("/api/tests/:id/run", ownerOnly, async (c) => {
  const test = await getTest(c.env, c.req.param("id"))
  return c.json((await runTests(c, test.workflow_id, [test], false))[0], 202)
})
app.post("/api/workflows/:id/tests/run", ownerOnly, async (c) => {
  const { id } = await getWorkflow(c.env, c.req.param("id"))
  const tests = await testRows(c.env, true, id)
  return c.json(await runTests(c, id, tests, true), 202)
})
async function runTests(
  c: C,
  workflowId: string,
  tests: TestRow[],
  asRound: boolean
) {
  const found = await getWorkflow(c.env, workflowId)
  return startAll(c, await createTestRuns(c.env, found, tests, asRound))
}

// ---------------------------------------------------------------- deliveries and settings
app.post("/api/deliveries/:id/retry", ownerOnly, async (c) => {
  const delivery = await c.env.DB.prepare(
    `UPDATE deliveries SET status = 'pending', attempts = 0, updated_at = ?
     WHERE id = ? AND status = 'failed' RETURNING *`
  )
    .bind(now(), c.req.param("id"))
    .first<DeliveryRow>()
  if (!delivery)
    throw new Refusal(
      409,
      "not_failed",
      "Only a delivery that failed can be sent again."
    )
  await runnerOf(delivery.run_id).sendNow(delivery.run_id)
  return c.json(deliveryFor(true, delivery))
})

const settings = async (env: Env) => ({
  approvedSenders: await approvedSenders(env),
  webhookSecret: await webhookSecret(env),
  emailDomain: env.EMAIL_DOMAIN,
})
app.get("/api/settings", ownerOnly, async (c) => c.json(await settings(c.env)))
app.put("/api/settings", ownerOnly, JSON_LIMIT, async (c) => {
  const { approvedSenders: list } = await body(
    c,
    z.object({ approvedSenders: z.array(z.string()).max(100) })
  )
  const senders = [...new Set(list.map((s) => s.trim().toLowerCase()))]
  const bad = senders.find((s) => !z.email().safeParse(s).success)
  if (bad !== undefined)
    throw invalid(`"${bad.slice(0, 100)}" is not an email address.`)
  await saveSetting(c.env, "approved_senders", JSON.stringify(senders))
  return c.json(await settings(c.env))
})

// ---------------------------------------------------------------- reading requests
async function body<T>(c: C, shape: z.ZodType<T>): Promise<T> {
  const sent: unknown = await c.req.json().catch(() => {
    throw new Refusal(400, "bad_request", "This request is not valid JSON.")
  })
  const read = shape.safeParse(sent)
  if (read.success) return read.data
  const { path, message } = read.error.issues[0]
  throw invalid(`${path.length ? `"${path.join(".")}": ` : ""}${message}.`)
}
async function definitionIn(
  c: C,
  /** The workflow that is changed. */
  id?: string
): Promise<{ definition: WorkflowDefinition; public: boolean }> {
  const { definition, ...rest } = await body(
    c,
    z.object({ definition: z.unknown(), public: z.boolean().default(false) })
  )
  const checked = validateDefinition(definition)
  if (!checked.ok) throw invalid(checked.errors.join(" "))
  for (const a of checked.definition.actions) {
    const refused = a.type === "webhook" && checkWebhookAddress(a.target)
    if (refused) throw invalid(refused)
  }
  // Each needs up to three queries, and the free plan allows 50 in one go
  if (checked.definition.actions.length > MAX_ACTIONS)
    throw invalid(`One workflow can send at most ${MAX_ACTIONS} messages.`)
  const actions = await withNames(c.env, checked.definition.actions, id)
  return { definition: { ...checked.definition, actions }, ...rest }
}
/** Checks which workflows come next, and keeps their names: visitors must not read them in the rule. */
async function withNames(env: Env, actions: Action[], self?: string) {
  const targets = actions.flatMap((a) =>
    a.type === "workflow" ? [a.target] : []
  )
  if (!targets.length) return actions
  if (self && targets.includes(self))
    throw invalid("A workflow cannot start itself.")
  if (new Set(targets).size < targets.length)
    throw invalid("Two actions start the same workflow twice. Use one action.")
  if (targets.length > MAX_NEXT)
    throw invalid(`One workflow can start at most ${MAX_NEXT} others.`)
  const names = new Map(
    (await workflowNames(env)).map((w) => [w.id, w.name] as const)
  )
  if (!targets.every((id) => names.has(id)))
    throw invalid(
      "An action starts a workflow that does not exist any more. Remove that action."
    )
  return actions.map((a) =>
    a.type === "workflow" ? { ...a, name: names.get(a.target) } : a
  )
}
function filterIn(c: C): RunFilter {
  const { mode, verdict, review, before } = c.req.query()
  return {
    mode: mode ? choice<RunMode>(mode, ["test", "live"], "mode") : undefined,
    verdict: verdict
      ? choice<Verdict>(verdict, VERDICTS, "verdict")
      : undefined,
    review: review === "1",
    before,
  }
}

const visible = (c: C, id: string) => visibleWorkflow(c.env, c.get("owner"), id)
const workflow = async (c: C, id: string) =>
  workflowFor(c.env, c.get("owner"), await visible(c, id))
async function startAll(c: C, ids: string[]) {
  await Promise.all(ids.map((id) => runnerOf(id).start(id)))
  return summaries(c.env, c.get("owner"), ids)
}
const stillRunning = () =>
  new Refusal(409, "still_running", "This run has not ended yet.")
/** Only lower case letters and digits, because email addresses do not keep upper case. */
const emailToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("")

export default { fetch: app.fetch, email } satisfies ExportedHandler<Env>
