import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"
import { nanoid } from "nanoid"
import { z } from "zod"
import { dayIn, isZone } from "../shared/day"
import { applyCorrections } from "../shared/engine"
import type {
  Action,
  ChatReply,
  RunMode,
  Session,
  TestCase,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { explain } from "../shared/explain"
import { checkWebhookAddress } from "./actions"
import { analytics } from "./analytics"
import {
  countTry,
  logIn,
  logOut,
  ownerOnly,
  readSession,
  sameOrigin,
  sha256,
  type App,
  type Viewer,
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
  mayEdit,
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
  type StoredWorkflow,
  type RunFilter,
  type TestRow,
} from "./db"
import { email } from "./email"
import {
  asRefusal,
  choice,
  invalid,
  notFound,
  Refusal,
  VERDICTS,
} from "./errors"
import { expireGuests } from "./expire"
import { explainRun } from "./explain-run"
import { idempotencyKey, runFromOutside, takeUpload } from "./external"
import { failureKind } from "./failure"
import {
  emailToken,
  giveAddress,
  guestToken,
  keyHolder,
  notYours,
  saveGuestKey,
  writer,
} from "./guests"
import { createTestRuns } from "./intake"
import {
  GUEST_CHAT_CHARS,
  GUEST_RULE_CHARS,
  modelOf,
  reserveForGuest,
} from "./limits"
import { emailLog } from "./mailbox"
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
import { isLate, startForgotten, startRuns } from "./starter"
import {
  approvedSenders,
  browserZone,
  ownZone,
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
  c.json({
    owner,
    pagesLeft: owner ? await pagesLeft(c.env) : null,
  } satisfies Session)
app.get("/api/session", (c) => session(c, c.get("viewer").owner))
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
  c.json(await listWorkflows(c.env, c.get("viewer")))
)
app.post("/api/workflows", JSON_LIMIT, async (c) => {
  const by = await writer(c)
  const read = await definitionIn(c, { guest: by?.guest ?? null })
  if (by && read.public) throw notInDemo("Only the owner can do that.")
  if (by) await reserveForGuest(c.env, "saves", 1, by)
  const definition = JSON.stringify(read.definition)
  const id = nanoid()
  const at = now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO workflows (id, public, definition, email_token, guest, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      id,
      Number(read.public),
      definition,
      emailToken(),
      by?.guest ?? null,
      at,
      at
    ),
    c.env.DB.prepare(
      "INSERT INTO workflow_versions (workflow_id, version, definition, created_at) VALUES (?, 1, ?, ?)"
    ).bind(id, definition, at),
  ])
  return c.json(await workflow(c, id), 201)
})
app.get("/api/workflows/:id", async (c) =>
  c.json(await workflow(c, c.req.param("id")))
)
app.put("/api/workflows/:id", JSON_LIMIT, async (c) => {
  const id = c.req.param("id")
  const found = await editable(c, id)
  const by = await writer(c)
  const definition = JSON.stringify((await definitionIn(c, found)).definition)
  if (by) await reserveForGuest(c.env, "saves", 1, by)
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
app.delete("/api/workflows/:id", async (c) => {
  const { id } = await editable(c, c.req.param("id"))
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
app.post("/api/workflows/:id/status", async (c) => {
  const { id, guest } = await editable(c, c.req.param("id"))
  const read = await body(
    c,
    z.object({
      status: z.enum(["draft", "live", "paused"]),
      public: z.boolean().optional(),
    })
  )
  if (guest && read.public)
    throw notInDemo("Everyone can already see this workflow.")
  await c.env.DB.prepare(
    "UPDATE workflows SET status = ?, public = coalesce(?, public), updated_at = ? WHERE id = ?"
  )
    .bind(
      read.status,
      read.public === undefined ? null : Number(read.public),
      now(),
      id
    )
    .run()
  return c.json(await workflow(c, id))
})
app.post("/api/workflows/:id/key", async (c) => {
  const { id } = await visible(c, c.req.param("id"))
  const key = `pc_${nanoid(40)}`
  const by = await writer(c)
  if (by) {
    await saveGuestKey(c.env, id, by, await sha256(key))
    return c.json({ key })
  }
  await c.env.DB.prepare("UPDATE workflows SET api_key_hash = ? WHERE id = ?")
    .bind(await sha256(key), id)
    .run()
  return c.json({ key })
})
app.post("/api/workflows/:id/address", async (c) => {
  const { id } = await visible(c, c.req.param("id"))
  const by = await writer(c)
  if (by && c.env.EMAIL_DOMAIN) await giveAddress(c.env, id, by)
  return c.json(await workflow(c, id))
})
app.get("/api/workflows/:id/analytics", async (c) => {
  const found = await visible(c, c.req.param("id"))
  const days = Number(c.req.query("days") ?? 30)
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw invalid("Choose between 1 and 365 days.")
  return c.json(await analytics(c.env, c.get("viewer"), found, days))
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
app.post("/api/chat", JSON_LIMIT, async (c) => {
  const { messages, workflowId, draft } = await body(c, Talk)
  const stored = workflowId ? await editable(c, workflowId) : undefined
  const by = await writer(c)
  if (
    by &&
    (messages.reduce((n, m) => n + m.content.length, 0) > GUEST_CHAT_CHARS ||
      (JSON.stringify(draft) ?? "").length > GUEST_RULE_CHARS)
  )
    throw new Refusal(
      413,
      "too_large",
      "This chat is too long for the demo. Start again with a shorter rule."
    )
  const shown = validateDefinition(draft)
  const current = shown.ok ? shown.definition : stored?.definition
  const guest = stored ? stored.guest : (by?.guest ?? null)
  const others = (await workflowNames(c.env, guest)).filter(
    (w) => w.id !== workflowId
  )
  const model = modelOf(c.env, by)
  const today = dayIn(browserZone(c) ?? (await ownZone(c.env)), now())
  const reply = await chat(model, messages, current, others, today)
  return c.json(guest ? withoutSending(reply) : reply)
})
/** A guest workflow cannot send emails or call webhooks, so its draft does not promise it. */
function withoutSending(reply: ChatReply): ChatReply {
  const { draft } = reply
  const actions = draft?.actions.filter((a) => a.type === "workflow")
  if (!draft || !actions || actions.length === draft.actions.length)
    return reply
  const definition = { ...draft, actions }
  return {
    ...reply,
    message: `${reply.message} I left out the email or webhook: this demo cannot send them. You see the result in the app.`,
    draft: definition,
    explanation: explain(definition),
  }
}

// ---------------------------------------------------------------- runs
app.get("/api/runs", async (c) =>
  c.json(await listRuns(c.env, c.get("viewer"), filterIn(c)))
)
app.get("/api/workflows/:id/runs", async (c) => {
  const { id, guest } = await visible(c, c.req.param("id"))
  const filter = filterIn(c)
  return c.json(
    await listRuns(c.env, c.get("viewer"), {
      ...filter,
      workflowId: id,
      guests: filter.guests || (guest ? "all" : false),
    })
  )
})
app.post("/api/workflows/:id/runs", async (c) => {
  const found = await visible(c, c.req.param("id"))
  const dedupeKey = idempotencyKey(c)
  if (!c.get("viewer").owner) await countTry(c, "run")
  const by = await writer(c)
  const id = await takeUpload(c, {
    workflowId: found.id,
    source: "website",
    by,
    dedupeKey,
    timeZone: browserZone(c),
  })
  return c.json((await summaries(c.env, c.get("viewer"), [id]))[0], 202)
})
app.get("/api/runs/:id", async (c) => {
  const id = c.req.param("id")
  const viewer = c.get("viewer")
  const access = await runAccess(c.env, viewer, id)
  if (!access?.shown) {
    // A program that got no answer in time comes back here with the key it used
    const holder =
      access &&
      (await keyHolder(c, await getWorkflow(c.env, access.workflow_id)))
    if (!holder || (holder.by?.guest ?? null) !== access.guest)
      throw notFound("run")
  }
  const run = await runDetail(c.env, viewer, id)
  // Somebody is waiting for it, so it does not wait for the timer
  if (isLate(run)) c.executionCtx.waitUntil(startRuns([id]))
  return c.json(run)
})
app.post("/api/runs/:id/explain", async (c) => {
  const id = await editableRun(c, c.req.param("id"))
  const by = await writer(c)
  const run = await runDetail(c.env, c.get("viewer"), id)
  if (!hasEnded(run.status)) throw stillRunning()
  const explanation = await explainRun(
    modelOf(c.env, by),
    failureKind(run),
    run
  )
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
app.post("/api/runs/:id/review", JSON_LIMIT, async (c) => {
  const id = await editableRun(c, c.req.param("id"))
  const { verdict, note, corrections = {} } = await body(c, ReviewIn)
  const run = await getRun(c.env, id)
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
  return c.json(await runDetail(c.env, c.get("viewer"), run.id))
})
app.get("/api/files/:id/:page", async (c) => {
  const { id, page } = c.req.param()
  if (!(await fileShown(c.env, c.get("viewer"), id))) throw notFound("page")
  return servePage(c.env, id, page)
})

// ---------------------------------------------------------------- test papers
app.get("/api/workflows/:id/tests", async (c) => {
  const { id } = await visible(c, c.req.param("id"))
  return c.json(await listTests(c.env, c.get("viewer"), id))
})
app.post("/api/workflows/:id/tests", async (c) => {
  const { id: workflowId, definition } = await editable(c, c.req.param("id"))
  const by = await writer(c)
  if (by) await countTry(c, "run")
  const form = await readForm(uploadOf(c))
  const name = form.get("name")
  if (typeof name !== "string" || !name.trim() || name.length > 200)
    throw invalid("Give the test a short name.")
  const expected = choice(form.get("expected"), VERDICTS, "expected")
  const papers = await checkPapers(definition, papersOf(form))
  if (by) await reserveForGuest(c.env, "tests", papers.length, by)
  const files = await storePapers(c.env, papers)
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
app.delete("/api/tests/:id", async (c) => {
  const test = await editableTest(c, c.req.param("id"))
  await c.env.DB.prepare("DELETE FROM test_cases WHERE id = ?")
    .bind(test.id)
    .run()
  await dropPapers(
    c.env,
    testFiles(test).map((f) => f.id)
  )
  return c.body(null, 204)
})
app.post("/api/tests/:id/run", async (c) => {
  const test = await editableTest(c, c.req.param("id"))
  return c.json((await runTests(c, test.workflow_id, [test], false))[0], 202)
})
app.post("/api/workflows/:id/tests/run", async (c) => {
  const { id } = await editable(c, c.req.param("id"))
  const tests = await testRows(c.env, c.get("viewer"), id)
  return c.json(await runTests(c, id, tests, true), 202)
})
async function runTests(
  c: C,
  workflowId: string,
  tests: TestRow[],
  asRound: boolean
) {
  const found = await getWorkflow(c.env, workflowId)
  const by = await writer(c)
  const zone = browserZone(c)
  return startAll(
    c,
    await createTestRuns(c.env, found, tests, asRound, by, zone)
  )
}

// ---------------------------------------------------------------- deliveries and settings
app.post("/api/deliveries/:id/retry", async (c) => {
  const id = c.req.param("id")
  const of = await c.env.DB.prepare(
    "SELECT run_id FROM deliveries WHERE id = ?"
  )
    .bind(id)
    .first<string>("run_id")
  if (!of) throw notFound("delivery")
  await editableRun(c, of)
  const delivery = await c.env.DB.prepare(
    `UPDATE deliveries SET status = 'pending', attempts = 0, updated_at = ?
     WHERE id = ? AND status = 'failed' RETURNING *`
  )
    .bind(now(), id)
    .first<DeliveryRow>()
  if (!delivery)
    throw new Refusal(
      409,
      "not_failed",
      "Only a delivery that failed can be sent again."
    )
  await runnerOf(delivery.run_id).sendNow(delivery.run_id)
  const { workflow_guest } = await getRun(c.env, of)
  return c.json(deliveryFor(mayEdit(c.get("viewer"), workflow_guest), delivery))
})

const settings = async (env: Env) => ({
  approvedSenders: await approvedSenders(env),
  webhookSecret: await webhookSecret(env),
  emailDomain: env.EMAIL_DOMAIN,
  timeZone: await ownZone(env),
})
app.get("/api/settings", ownerOnly, async (c) => c.json(await settings(c.env)))
app.put("/api/settings", ownerOnly, JSON_LIMIT, async (c) => {
  const { approvedSenders: list, timeZone } = await body(
    c,
    z.object({
      approvedSenders: z.array(z.string()).max(100).optional(),
      timeZone: z.string().optional(),
    })
  )
  const senders = list && [...new Set(list.map((s) => s.trim().toLowerCase()))]
  const bad = senders?.find((s) => !z.email().safeParse(s).success)
  if (bad !== undefined)
    throw invalid(`"${bad.slice(0, 100)}" is not an email address.`)
  if (timeZone !== undefined && !isZone(timeZone))
    throw invalid("This is not a time zone. Write a name such as Asia/Kolkata.")
  if (senders)
    await saveSetting(c.env, "approved_senders", JSON.stringify(senders))
  if (timeZone) await saveSetting(c.env, "time_zone", timeZone)
  return c.json(await settings(c.env))
})

app.get("/api/emails", async (c) =>
  c.json(await emailLog(c.env, c.get("viewer")))
)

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
  /** The workflow that is changed, or who makes a new one. */
  { id, guest }: { id?: string; guest: string | null }
): Promise<{ definition: WorkflowDefinition; public: boolean }> {
  const { definition, ...rest } = await body(
    c,
    z.object({ definition: z.unknown(), public: z.boolean().default(false) })
  )
  if (guest && JSON.stringify(definition ?? null).length > GUEST_RULE_CHARS)
    throw new Refusal(413, "too_large", "This rule is too long for the demo.")
  const checked = validateDefinition(definition)
  if (!checked.ok) throw invalid(checked.errors.join(" "))
  for (const a of checked.definition.actions) {
    if (guest && a.type !== "workflow")
      throw notInDemo("This demo cannot send emails or call webhooks.")
    const refused = a.type === "webhook" && checkWebhookAddress(a.target)
    if (refused) throw invalid(refused)
  }
  // Each needs up to three queries, and the free plan allows 50 in one go
  if (checked.definition.actions.length > MAX_ACTIONS)
    throw invalid(`One workflow can send at most ${MAX_ACTIONS} messages.`)
  const actions = await withNames(c.env, checked.definition.actions, guest, id)
  return { definition: { ...checked.definition, actions }, ...rest }
}
/** Checks which workflows come next, and keeps their names: visitors must not read them in the rule. */
async function withNames(
  env: Env,
  actions: Action[],
  guest: string | null,
  self?: string
) {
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
    (await workflowNames(env, guest)).map((w) => [w.id, w.name] as const)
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
  const { mode, verdict, review, before, guests } = c.req.query()
  return {
    mode: mode ? choice<RunMode>(mode, ["test", "live"], "mode") : undefined,
    verdict: verdict
      ? choice<Verdict>(verdict, VERDICTS, "verdict")
      : undefined,
    review: review === "1",
    before,
    guests: guests === "1",
  }
}

const visible = (c: C, id: string) =>
  visibleWorkflow(c.env, c.get("viewer"), id)
/** The workflow, for its maker or the owner. Others learn that it exists only when they can see it anyway. */
async function editable(c: C, id: string): Promise<StoredWorkflow> {
  const found = await visible(c, id)
  if (!mayEdit(c.get("viewer"), found.guest)) throw notYours()
  return found
}
async function editableRun(c: C, id: string): Promise<string> {
  const viewer = c.get("viewer")
  const access = await runAccess(c.env, viewer, id)
  if (!access?.shown) throw notFound("run")
  if (!mayEdit(viewer, access.guest)) throw notYours()
  return id
}
async function editableTest(c: C, id: string): Promise<TestRow> {
  const viewer = c.get("viewer")
  const test = await getTest(c.env, id)
  const { guest } = await getWorkflow(c.env, test.workflow_id)
  if (mayEdit(viewer, guest)) return test
  const seen = await testRows(c.env, viewer, test.workflow_id)
  throw seen.some((t) => t.id === id) ? notYours() : notFound("test")
}
const notInDemo = (message: string) => new Refusal(403, "not_in_demo", message)
async function workflow(c: C, id: string) {
  const viewer: Viewer = c.get("viewer")
  const found = await visible(c, id)
  const token = viewer.guest && (await guestToken(c.env, id, viewer.guest))
  return workflowFor(c.env, viewer, found, token)
}
async function startAll(c: C, ids: string[]) {
  await startRuns(ids)
  return summaries(c.env, c.get("viewer"), ids)
}
const stillRunning = () =>
  new Refusal(409, "still_running", "This run has not ended yet.")
export default {
  fetch: app.fetch,
  email,
  // In this order: what is a day old is deleted and not started
  scheduled: (_, env) => expireGuests(env).finally(() => startForgotten(env)),
} satisfies ExportedHandler<Env>
