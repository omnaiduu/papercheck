/**
 * Shared helpers, and the SEAMS the tests rely on. docs/CONTRACT.md leaves the items below open; the tests fix them so.
 *
 * worker/model.ts
 *   type Image = { mime: string; bytes: Uint8Array }
 *   type ModelRequest = { prompt: string; images: Image[]; schema: object; maxTokens: number; tag: string }
 *   interface Model { complete(r: ModelRequest): Promise<{ text: string; finish: string }> }
 *   modelFor(env): Model
 *   setModelForTests(model | null): void   modelFor returns this model while it is set.
 *   Tags: "sort", "read:<document key>", "match:<from table>:<to table>", "ask:<id>", "chat", "explain".
 *
 * JSON the model answers with (the schema sent with the request must describe exactly this):
 *   sort     { cues: string[], class: "<document key>" | "not_sure" }          one request per file
 *   read     { fields: { "<field name>": Cell }, tables: { "<field name>": Table } }     one request per page
 *            Table = { rows: { "<column>": Cell }[], doubt: string, status: "found" | "missing" | "unreadable" }
 *            Cell = { status: "found" | "missing" | "unreadable" | "ambiguous", value: string | null }
 *            Field names are full names ("form.total"). `fields` and `tables` are always there, even when empty.
 *   match    { matches: { from: number, to: number[], sure: boolean }[] }      numbered from 1
 *            Nothing matches: an entry with an empty `to`. A row the model leaves out stays out (it is unknown).
 *   ask      { evidence: string, reason: string, answer: "yes" | "no" | "not_sure" }
 *   chat     { kind: "question" | "draft" | "cannot", message: string, draft: WorkflowDefinition | null }
 *   explain  { summary: string, suggestion: string }                           the kind is found by code
 *
 * worker/reader.ts (an error thrown by the model is passed on, so that the run step can be tried again)
 *   sortDocuments(model, documents: DocumentKind[], files: Image[][]): Promise<(string | null)[]>
 *   readPage(model, def, { document: string, page: number, image: Image }): Promise<PageReading>
 *   mergePages(def, pages: PageReading[]): Readings   PageReading is private: the tests only pass it on. A document
 *            with no page at all was not sent.
 *   matchRows(model, { from, to, fromNames: string[], toNames: string[] }): Promise<MatchSet>   rows from 0
 *   answerAsk(model, { id, documents, question }, images: Image[]): Promise<AskAnswer>
 *
 * worker/chat.ts   chat(model, messages, current?): Promise<ChatReply>
 *
 * worker/actions.ts
 *   setFetchForTests(f | null)   f(input, init?) stands in for the fetch of every outgoing webhook.
 *   setEmailForTests(s | null)   s.send(builder) stands in for env.EMAIL.send, for actions and for email replies.
 *   checkWebhookAddress(url: string): string | null   null when allowed, else a plain reason.
 *   The signing secret is the settings row `webhook_secret`, "whsec_" + base64 (made on first use if it is not there).
 *
 * worker/run.ts   The object of a run is `RunRunner.getByName(runId)`. Gaps between tries are alarms, never sleeps: the
 *   tests skip them with runDurableObjectAlarm. An alarm or a second start(runId) must never do the same work twice.
 *
 * Settings and usage: `approved_senders` is a JSON list of addresses. `usage.day` is YYYY-MM-DD in UTC.
 * Login tries are counted per CF-Connecting-IP, so a stranger cannot lock the owner out.
 */
import { runDurableObjectAlarm } from "cloudflare:test"
import { env as rawEnv, exports } from "cloudflare:workers"
import { expect, vi } from "vitest"
import type { AnyTRPCProcedure } from "@trpc/server"
import type {
  Action,
  CellStatus,
  Delivery,
  Expr,
  RunDetail,
  RunStatus,
  RunSummary,
  Workflow,
  WorkflowDefinition,
} from "../../shared/types"
import { setEmailForTests, setFetchForTests } from "../../worker/actions"
import { setModelForTests, type Model } from "../../worker/model"
import type { AppRouter } from "../../worker/trpc/router"

vi.setConfig({ testTimeout: 30_000 })

export const env = rawEnv as unknown as Env
export const ORIGIN = "https://papercheck.test"
export const today = () => new Date().toISOString().slice(0, 10)

// ---------------------------------------------------------------- requests
type Init = Omit<RequestInit, "body"> & {
  json?: unknown
  body?: BodyInit
  cookie?: string
  ip?: string
}
export async function call(
  path: string,
  { json, cookie, ip, ...init }: Init = {}
): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set("CF-Connecting-IP", ip ?? "198.51.100.1")
  if (cookie) headers.set("Cookie", cookie)
  if (json !== undefined) {
    headers.set("Content-Type", "application/json")
    init.body = JSON.stringify(json)
    init.method ??= "POST"
  }
  const r = await exports.default.fetch(
    new Request(ORIGIN + path, { ...init, headers })
  )
  if (!r.ok || !path.startsWith("/api/trpc/")) return r
  // Good answers of tRPC come in an envelope with nothing else in it. Refusals stay as they are
  const { result, ...more } = (await r.json()) as { result: { data: unknown } }
  expect([Object.keys(more), Object.keys(result ?? {})]).toEqual([
    [],
    result.data === undefined ? [] : ["data"],
  ])
  const data = result.data === undefined ? null : JSON.stringify(result.data)
  return new Response(data, r)
}
type NamesOf<R> = {
  [K in keyof R & string]: R[K] extends AnyTRPCProcedure
    ? K
    : `${K}.${NamesOf<R[K]>}`
}[keyof R & string]
type Name = NamesOf<AppRouter["_def"]["record"]>
/** The address of something the website reads. The input is not typed: many tests send a wrong one. */
export const query = (name: Name, input?: unknown) =>
  `/api/trpc/${name}${input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`}`
/** The address and the request of something the website changes: `call(...mutate("workflows.delete", { id }))`. */
export const mutate = (
  name: Name,
  input?: unknown,
  { headers, ...init }: Init = {}
): [string, Init] => [
  `/api/trpc/${name}`,
  {
    ...init,
    method: "POST",
    json: input,
    headers: { "Content-Type": "application/json", ...headers },
  },
]
let ownerCookie: string | undefined
/** Logs in once per test file and returns the Cookie header value. */
export async function login(): Promise<string> {
  if (ownerCookie) return ownerCookie
  const r = await call(...mutate("session.signIn", { key: "test-owner-key" }))
  expect(r.status, "the owner can log in").toBe(200)
  ownerCookie = r.headers.get("Set-Cookie")!.split(";")[0]
  return ownerCookie
}
export async function asOwner(
  path: string,
  init: Init = {}
): Promise<Response> {
  return call(path, { ...init, cookie: await login() })
}
export async function expectError(
  r: Response,
  ...status: number[]
): Promise<{ code: string; message: string }> {
  expect(status).toContain(r.status)
  const { error } = (await r.json()) as {
    error: { code: unknown; message: string; data?: { code: string } }
  }
  // tRPC has a number of its own in `code`, and ours in `data`
  const code = error.data?.code ?? error.code
  expect(code).toMatch(/\S/)
  expect(error.message).toMatch(/\S/)
  return { code: code as string, message: error.message }
}

// ---------------------------------------------------------------- files
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const base64 = (b: Uint8Array) =>
  btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""))
const int32 = (n: number) => [
  n >>> 24,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
]
function crc32(bytes: number[]) {
  let c = ~0
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}
/** A valid PNG of one pixel. Another seed gives another picture. */
export function png(seed = 1): Uint8Array<ArrayBuffer> {
  const raw = [0, seed & 255, (seed >> 8) & 255, 7]
  let a = 1
  let b = 0
  for (const x of raw) {
    a = (a + x) % 65521
    b = (b + a) % 65521
  }
  const chunk = (name: string, data: number[]) => {
    const body = [...name].map((c) => c.charCodeAt(0)).concat(data)
    return [...int32(data.length), ...body, ...int32(crc32(body))]
  }
  return new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk("IHDR", [...int32(1), ...int32(1), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", [
      0x78,
      1,
      1,
      4,
      0,
      251,
      255,
      ...raw,
      ...int32(((b << 16) | a) >>> 0),
    ]),
    ...chunk("IEND", []),
  ])
}
export const JPG = b64(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/2wBDARweHigjKE4rK06kbl1upKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKT/wAARCAAEAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCaAMtv/9k="
)
export const WEBP = b64(
  "UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoEAAQABABoJaACdLoAA5gA/u0HLrvFpRr/5Kf4u+83doAA"
)
export const text = (s: string) => new TextEncoder().encode(s)
export const image = (seed = 1) => ({ mime: "image/png", bytes: png(seed) })

// ---------------------------------------------------------------- definitions
/** One paper: signed, and a total of at most 100. */
export function formDef(
  over: Partial<WorkflowDefinition> = {}
): WorkflowDefinition {
  return {
    name: "Form check",
    sentence: "The form must be signed and the total must be 100 or less.",
    documents: [
      {
        key: "form",
        label: "Form",
        description: "An application form with a signature box",
      },
    ],
    fields: [
      {
        name: "form.signed",
        type: "boolean",
        description: "whether the form is signed",
      },
      {
        name: "form.total",
        type: "money",
        description: "the total on the form",
      },
    ],
    formula: {
      and: [
        { is_true: { field: "form.signed" } },
        { le: [{ field: "form.total" }, { const: 100 }] },
      ],
    },
    actions: [],
    ...over,
  }
}
/** Two papers with tables: nothing may be billed that was not delivered. */
export function billDef(
  over: Partial<WorkflowDefinition> = {}
): WorkflowDefinition {
  const items = (key: string, what: string) => ({
    name: `${key}.items`,
    type: "table" as const,
    description: `item rows of the ${key}`,
    itemColumn: "item",
    columns: [
      { name: "item", type: "text" as const, description: "name of the item" },
      { name: "qty", type: "number" as const, description: what },
    ],
  })
  return {
    name: "Bill against delivery",
    sentence: "Every billed quantity must be at most the delivered quantity.",
    documents: [
      { key: "bill", label: "Bill", description: "A bill that asks for money" },
      {
        key: "note",
        label: "Delivery note",
        description: "A list of goods handed over",
      },
    ],
    fields: [items("bill", "billed"), items("note", "delivered")],
    formula: {
      every: {
        table: "bill.items",
        check: {
          le: [
            { col: "qty" },
            { matched: { table: "note.items", col: "qty" } },
          ],
        },
      },
    },
    actions: [],
    ...over,
  }
}
/** The form check with one question for the model. */
export function askDef(
  over: Partial<WorkflowDefinition> = {}
): WorkflowDefinition {
  const ask: Expr = {
    ask: {
      id: "polite",
      documents: ["form"],
      question: "Is the remark on the form polite?",
    },
  }
  return formDef({
    formula: { and: [{ is_true: { field: "form.signed" } }, ask] },
    fields: [
      {
        name: "form.signed",
        type: "boolean",
        description: "whether the form is signed",
      },
    ],
    ...over,
  })
}
export const webhook = (over: Partial<Action> = {}): Action => ({
  id: "hook",
  when: ["pass", "problem", "not_sure"],
  type: "webhook",
  target: "https://hooks.example.com/secret-path-123",
  ...over,
})

// ---------------------------------------------------------------- scripted model
export type Kind = "sort" | "read" | "match" | "ask" | "chat" | "explain"
export type ModelRequest = Parameters<Model["complete"]>[0]
/** Sent back as it is, for cut-off or broken answers. */
export class Raw {
  text: string
  finish: string
  constructor(answer: unknown, finish = "stop") {
    this.text = typeof answer === "string" ? answer : JSON.stringify(answer)
    this.finish = finish
  }
}
/** Answers by the first part of the tag. A handler gets the request and how many of its kind came before it. */
export function scripted(
  handlers: Partial<Record<Kind, (r: ModelRequest, before: number) => unknown>>
) {
  const calls: ModelRequest[] = []
  const of = (kind: Kind) => calls.filter((c) => c.tag.split(":")[0] === kind)
  return {
    calls,
    of,
    async complete(r: ModelRequest) {
      const kind = r.tag.split(":")[0] as Kind
      const before = of(kind).length
      calls.push(r)
      const handler = handlers[kind]
      if (!handler) throw new Error(`the test has no answer for tag ${r.tag}`)
      const answer = handler(r, before)
      const { text, finish } = answer instanceof Raw ? answer : new Raw(answer)
      // Free, so that long tests do not use up the day
      return { text, finish, usage: { input: 0, output: 0 } }
    },
  } satisfies Model & Record<string, unknown>
}
/** What a cell says: printed text, null for missing, or another status. */
export type Printed = string | null | { is: Exclude<CellStatus, "found"> }
const cell = (p: Printed): { status: string; value: string | null } =>
  typeof p === "string"
    ? { status: "found", value: p }
    : { status: p === null ? "missing" : p.is, value: null }
const cells = (o: Record<string, Printed>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, cell(v)]))
export function page(
  fields: Record<string, Printed>,
  tables: Record<string, Record<string, Printed>[]> = {},
  /** The status of every table. By itself: found with rows, missing without. */
  status?: "found" | "missing" | "unreadable",
  doubt = ""
) {
  return {
    fields: cells(fields),
    tables: Object.fromEntries(
      Object.entries(tables).map(([k, rows]) => [
        k,
        {
          rows: rows.map(cells),
          doubt,
          status: status ?? (rows.length ? "found" : "missing"),
        },
      ])
    ),
  }
}
export const goodForm = () =>
  page({ "form.signed": "yes", "form.total": "90.00" })
export const badForm = () =>
  page({ "form.signed": "yes", "form.total": "250.00" })
export const blurredForm = () =>
  page({ "form.signed": "yes", "form.total": { is: "unreadable" } })

// ---------------------------------------------------------------- outgoing traffic
export interface Sent {
  url: string
  method: string
  redirect: string
  headers: Headers
  body: string
}
/** Records every webhook. `answer` gets the number of earlier requests. */
export function catchWebhooks(
  answer: (before: number) => Response = () => new Response("ok")
): Sent[] {
  const sent: Sent[] = []
  setFetchForTests(async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = new Request(input, init)
    const before = sent.length
    sent.push({
      url: r.url,
      method: r.method,
      redirect: r.redirect,
      headers: r.headers,
      body: await r.text(),
    })
    return answer(before)
  })
  return sent
}
export type Mail = {
  to?: unknown
  cc?: unknown
  bcc?: unknown
  from?: unknown
  subject?: string
  text?: string
  html?: string
}
export function catchMail(): Mail[] {
  const sent: Mail[] = []
  setEmailForTests({
    async send(m: unknown) {
      sent.push(m as Mail)
      return { messageId: `<sent-${sent.length}@example.test>` }
    },
  })
  return sent
}
/** Every address a message goes to, in lower case. */
export function recipients(m: Mail): string[] {
  return [m.to, m.cc, m.bcc]
    .flat()
    .filter(Boolean)
    .map((a) =>
      (typeof a === "string" ? a : (a as { email: string }).email).toLowerCase()
    )
}
/** Call before each test: no overrides, nothing used today, and nothing can leave by accident. */
export async function fresh() {
  setModelForTests(null)
  setFetchForTests(async () => {
    throw new Error("no webhook expected in this test")
  })
  catchMail()
  await env.DB.batch(
    ["usage", "day_use"].map((t) => env.DB.prepare(`DELETE FROM ${t}`))
  )
}
export async function setting(key: string, value: string) {
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2"
  )
    .bind(key, value)
    .run()
}

// ---------------------------------------------------------------- workflows and runs
export async function newWorkflow(
  definition = formDef(),
  status: "draft" | "live" | "paused" = "live",
  shown = false
): Promise<Workflow> {
  const r = await asOwner(
    ...mutate("workflows.create", { definition, public: shown })
  )
  expect(r.status, await r.clone().text()).toBe(200)
  const made = (await r.json()) as Workflow
  if (status === "draft") return made
  const s = await asOwner(
    ...mutate("workflows.setStatus", { id: made.id, status })
  )
  expect(s.status, await s.clone().text()).toBe(200)
  return (await s.json()) as Workflow
}
export interface Upload {
  bytes?: Uint8Array<ArrayBuffer>
  name?: string
  mime?: string
  document?: string | null
}
export function uploadForm(
  files: Upload[],
  extra: Record<string, string> = {}
): FormData {
  const f = new FormData()
  files.forEach((u, i) =>
    f.append(
      "files[]",
      new File([u.bytes ?? png(i + 1)], u.name ?? `paper-${i + 1}.png`, {
        type: u.mime ?? "image/png",
      })
    )
  )
  f.append("documents", JSON.stringify(files.map((u) => u.document ?? null)))
  for (const [k, v] of Object.entries(extra)) f.append(k, v)
  return f
}
export function upload(
  workflowId: string,
  files: Upload[],
  extra: Record<string, string> = { mode: "live" }
) {
  return asOwner(`/api/workflows/${workflowId}/runs`, {
    method: "POST",
    body: uploadForm(files, extra),
  })
}
export async function getRun(id: string): Promise<RunDetail> {
  const r = await asOwner(query("runs.get", { id }))
  expect(r.status).toBe(200)
  return (await r.json()) as RunDetail
}
export function runner(runId: string) {
  return (
    exports as unknown as { RunRunner: DurableObjectNamespace }
  ).RunRunner.getByName(runId)
}
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Polls a run. When nothing moves for a moment, the next alarm is run early, so the gaps between tries cost no time. */
async function until(
  runId: string,
  ready: (r: RunDetail) => boolean,
  what: string
): Promise<RunDetail> {
  let last = ""
  let still = 0
  for (const end = Date.now() + 20_000; Date.now() < end; await pause(25)) {
    const run = await getRun(runId)
    if (ready(run)) return run
    const now = JSON.stringify([run.status, run.steps, run.deliveries])
    still = now === last ? still + 1 : 0
    last = now
    if (still >= 4) {
      await runDurableObjectAlarm(runner(runId))
      still = 0
    }
  }
  throw new Error(`run ${runId} never got to: ${what}. Last seen: ${last}`)
}
export const ended = (s: RunStatus) => s === "done" || s === "failed"
export const finished = (runId: string) =>
  until(runId, (r) => ended(r.status), "done or failed")
/** Waits until the run has ended and none of its deliveries is waiting any more. */
export async function delivered(
  runId: string
): Promise<{ run: RunDetail; delivery: Delivery }> {
  const settled = (r: RunDetail) =>
    r.deliveries.length > 0 && r.deliveries.every((d) => d.status !== "pending")
  const run = await until(
    runId,
    (r) => ended(r.status) && settled(r),
    "all deliveries sent or failed"
  )
  return { run, delivery: run.deliveries[0] }
}
/** Uploads and waits for the end. */
export async function runToEnd(
  workflowId: string,
  files: Upload[],
  extra?: Record<string, string>
): Promise<RunDetail> {
  const r = await upload(workflowId, files, extra)
  expect(r.status, await r.clone().text()).toBe(202)
  return finished(((await r.json()) as RunSummary).id)
}
export async function newKey(workflowId: string): Promise<string> {
  const r = await asOwner(...mutate("workflows.createKey", { id: workflowId }))
  expect([200, 201]).toContain(r.status)
  return ((await r.json()) as { key: string }).key
}
