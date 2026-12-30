import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { countTry, readSession, sameOrigin, type App } from "./auth"
import { serveChat } from "./chat-route"
import { fileShown, getWorkflow, runAccess, runDetail, summaries } from "./db"
import { email } from "./email"
import { asRefusal, notFound, Refusal } from "./errors"
import { expireGuests } from "./expire"
import {
  idempotencyKey,
  runFromOutside,
  takeTest,
  takeUpload,
} from "./external"
import { keyHolder, writer } from "./guests"
import { servePage } from "./papers"
import { browserZone } from "./settings"
import { isLate, startForgotten, startRuns } from "./starter"
import { editable, visible } from "./trpc/access"
import { serveTrpc, TRPC } from "./trpc/serve"

export { RunRunner } from "./run"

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
// What the website asks, without files. The rest here is for files and for other programs
app.use(`${TRPC}/session.signIn`, atMost(4_000))
app.all(`${TRPC}/*`, atMost(1_000_000), serveTrpc)
app.post("/api/chat", atMost(1_000_000), serveChat)

app.get("/api/health", (c) =>
  c.json({ ok: true, fake: c.env.MODEL === "fake" })
)

// ---------------------------------------------------------------- runs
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
/** For programs only: one that got no answer in time comes back here with the key it used. */
app.get("/api/runs/:id", async (c) => {
  const id = c.req.param("id")
  const viewer = c.get("viewer")
  const access = await runAccess(c.env, viewer, id)
  const holder =
    access && (await keyHolder(c, await getWorkflow(c.env, access.workflow_id)))
  if (!holder || (!access.shown && (holder.by?.guest ?? null) !== access.guest))
    throw notFound("run")
  const run = await runDetail(c.env, viewer, id)
  // Somebody is waiting for it, so it does not wait for the timer
  if (isLate(run)) c.executionCtx.waitUntil(startRuns([id]))
  return c.json(run)
})
app.get("/api/files/:id/:page", async (c) => {
  const { id, page } = c.req.param()
  if (!(await fileShown(c.env, c.get("viewer"), id))) throw notFound("page")
  return servePage(c.env, id, page)
})

// ---------------------------------------------------------------- test papers
app.post("/api/workflows/:id/tests", async (c) => {
  const { id: workflowId } = await editable(c, c.req.param("id"))
  const by = await writer(c)
  if (by) await countTry(c, "run")
  return c.json(await takeTest(c, workflowId, by), 201)
})

export default {
  fetch: app.fetch,
  email,
  // In this order: what is a day old is deleted and not started
  scheduled: (_, env) => expireGuests(env).finally(() => startForgotten(env)),
} satisfies ExportedHandler<Env>
