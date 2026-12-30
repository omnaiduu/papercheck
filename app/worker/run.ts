/** One Durable Object for each run. It works through the steps, and everything it finished survives a restart. */
import { and, eq, notInArray, sql } from "drizzle-orm"
import { insertRows, orm } from "./orm"
import { deliveries, run_files, run_steps, runs } from "./schema"
import { DurableObject, exports } from "cloudflare:workers"
import { nanoid } from "nanoid"
import { asksNeeded, matchesNeeded } from "../shared/derive"
import { evaluate } from "../shared/engine"
import type {
  AskAnswer,
  Evaluation,
  MatchSet,
  Readings,
  RunSource,
  StepKind,
  TableField,
  TestCase,
  WorkflowDefinition,
} from "../shared/types"
import { deliver, sendEmail } from "./actions"
import {
  filesOfRun,
  findRun,
  getWorkflow,
  hasEnded,
  now,
  todayOf,
  type RunFileRow,
  type RunResult,
  type RunRow,
  type StoredWorkflow,
} from "./db"
import { asRefusal, type Refusal } from "./errors"
import { nameAmounts, trySamples } from "./helper"
import type { ExtraAmount } from "../shared/helper-types"
import {
  createRun,
  createTest,
  papersFromJson,
  wishesOf,
  type NewRun,
} from "./intake"
import { ModelError, type Model } from "./model"
import {
  makePages,
  MAX_PAGES,
  papersOf,
  readForm,
  readPageImage,
  type Paper,
  type Upload,
} from "./papers"
import { PdfError } from "./pdf"
import {
  answerAsk,
  matchRows,
  mergePages,
  readPage,
  sortDocuments,
} from "./reader"
import { reservePages } from "./settings"
import { modelOf, type Counted } from "./limits"
import { papersFromEmail } from "./mail-papers"
import { mayRetryReply, saveReply, type Answer } from "./mailbox"

const STEPS: Record<StepKind, { seq: number; title: string; failed: string }> =
  {
    prepare: {
      seq: 1,
      title: "Prepare the pages",
      failed: "The papers could not be opened.",
    },
    sort: {
      seq: 2,
      title: "Sort the papers",
      failed: "The app could not tell which paper is which.",
    },
    read: {
      seq: 3,
      title: "Read the papers",
      failed: "The papers could not be read.",
    },
    match: {
      seq: 4,
      title: "Match the items",
      failed: "The items on the papers could not be compared.",
    },
    ask: {
      seq: 5,
      title: "Ask the AI question",
      failed: "A question about the papers could not be answered.",
    },
    decide: {
      seq: 6,
      title: "Apply the rule",
      failed: "The rule could not be applied.",
    },
    act: {
      seq: 7,
      title: "Send the result",
      failed: "The result could not be sent.",
    },
  }
const TRIES = 3
const TRY_AGAIN_MS = [3_000, 12_000]
const DELIVER_AGAIN_MS = [30_000, 120_000, 600_000, 3_600_000]
/** For when this object stops between storing a run and starting it. Storing the papers takes a few seconds at most. */
const START_ANYWAY_MS = 60_000
/** When the database itself does not answer. */
const TROUBLE_MS = 30_000
const MAX_TROUBLE = 10
/** Enough to be quick, few enough to keep the images in memory. */
const AT_ONCE = 3
const SYSTEM =
  "The check stopped because of a technical fault. Run it again in a few minutes."

/** Ends the run. The message is shown to people. */
class Stop extends Error {}
/** Try the step again after a pause. */
class Again extends Error {
  readonly wait: number
  constructor(wait: number) {
    super("try again")
    this.wait = wait
  }
}

/** Classes do not survive the way back to the caller. */
export type Refused = {
  refused: Pick<Refusal, "status" | "code" | "message">
}
export type Taken = { runId: string } | Refused
type Ask = {
  id: string
  workflowId: string
  source: RunSource
  by?: Counted | null
  timeZone?: string | null
}
type Saved<T> = {
  tries: number
  done?: { value: T; ms: number; detail: string | null }
}
type Sheet = { file: RunFileRow; page: number }

export const runnerOf = (runId: string) =>
  (
    exports as unknown as { RunRunner: DurableObjectNamespace<RunRunner> }
  ).RunRunner.getByName(runId)

export class RunRunner extends DurableObject<Env> {
  #busy = false
  #ended = false
  #waiting = new Set<() => void>()

  /** Safe to call again: a run that has ended is left alone. */
  async start(runId: string): Promise<void> {
    const { kv } = this.ctx.storage
    kv.put("run", runId)
    // An alarm that is there may be the pause before another try. Only the one of `#take` is brought forward.
    if (kv.delete("held") || (await this.ctx.storage.getAlarm()) === null)
      await this.ctx.storage.setAlarm(Date.now())
  }
  /** Sends pending deliveries now instead of at the next pause. */
  async sendNow(runId: string): Promise<void> {
    this.ctx.storage.kv.put("run", runId)
    await this.ctx.storage.setAlarm(Date.now())
  }
  /** Returns when the run has ended, or after `ms`. */
  async ended(runId: string, ms: number): Promise<void> {
    const run = await findRun(this.env, runId)
    if (this.#ended || !run || hasEnded(run.status)) return
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.#waiting.delete(done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.#waiting.add(done)
    })
  }

  // -------------------------------------------------------------- bodies too heavy for a normal request
  takeRequest(upload: Upload, o: Ask & Pick<NewRun, "dedupeKey">) {
    return this.#take(o, async (workflow) => {
      const { source, by, dedupeKey } = o
      if (source === "api" && !/^multipart\/form-data/i.test(upload.type))
        return { papers: await papersFromJson(upload.body), dedupeKey }
      const form = await readForm(upload)
      return {
        papers: papersOf(form),
        dedupeKey,
        ...(source === "website" &&
          wishesOf(form, Boolean(by && !workflow.guest))),
      }
    })
  }
  takeEmail(
    raw: ReadableStream<Uint8Array>,
    /** The answer goes to the sender. Papers of a guest are answered in the app only. */
    o: Omit<Ask, "source"> & { sender?: string }
  ) {
    return this.#take({ ...o, source: "email" }, async () => {
      const { papers, messageId } = await papersFromEmail(raw)
      return { papers, dedupeKey: messageId, replyTo: o.sender }
    })
  }
  async #take(
    { id, workflowId, source, by, timeZone }: Ask,
    open: (
      workflow: StoredWorkflow
    ) => Promise<Partial<NewRun> & { papers: Paper[] }>
  ): Promise<Taken> {
    try {
      const workflow = await getWorkflow(this.env, workflowId)
      const { papers, ...rest } = await open(workflow)
      this.ctx.storage.kv.put("run", id)
      this.ctx.storage.kv.put("held", true)
      await this.ctx.storage.setAlarm(Date.now() + START_ANYWAY_MS)
      const runId = await createRun(this.env, papers, {
        id,
        workflow,
        mode: "live",
        source,
        by,
        timeZone,
        ...rest,
      })
      // Also when it is the first run of this key again: that one may have been cut off before its start
      if (runId === id) await this.start(id)
      else {
        await this.ctx.storage.deleteAll()
        await runnerOf(runId).start(runId)
      }
      return { runId }
    } catch (error) {
      const refused = refusedFor(error)
      // Nothing was stored, so there is nothing to start
      await this.ctx.storage.deleteAll()
      return refused
    }
  }
  /** Papers to keep as a test. Nothing runs, and this object keeps nothing. */
  async takeTest(
    upload: Upload,
    workflowId: string,
    by: Counted | null
  ): Promise<{ test: TestCase } | Refused> {
    try {
      const workflow = await getWorkflow(this.env, workflowId)
      const form = await readForm(upload)
      return { test: await createTest(this.env, workflow, form, by) }
    } catch (error) {
      return refusedFor(error)
    }
  }

  /** The rule helper names the amounts on the example papers. Here, because only here may pictures be handled. */
  async look(
    workflowId: string,
    testIds: string[],
    by: Counted | null
  ): Promise<{ extras: ExtraAmount[] } | Refused> {
    try {
      const workflow = await getWorkflow(this.env, workflowId)
      return await nameAmounts(this.env, workflow, testIds, by)
    } catch (error) {
      return refusedFor(error)
    }
  }

  /** The sample receipts for one person. Here, because copying and working them out is too heavy for a request. */
  async trySamples(
    by: Counted | null,
    zone: string | null
  ): Promise<{ workflowId: string } | Refused> {
    try {
      return await trySamples(this.env, by, zone)
    } catch (error) {
      return refusedFor(error)
    }
  }

  // -------------------------------------------------------------- the answer to an email whose papers were refused
  async sendAnswer(answer: Answer): Promise<void> {
    this.ctx.storage.kv.put("answer", answer)
    // In case this object stops while it sends
    await this.ctx.storage.setAlarm(Date.now() + DELIVER_AGAIN_MS[0])
    await this.#answer(answer)
  }
  /** Like a delivery: the try is counted before it is made, and a sent email is never sent again. */
  async #answer({ id, to, subject, text }: Answer) {
    const { kv } = this.ctx.storage
    const sent = kv.get<boolean>("answered") ?? false
    const tries = (kv.get<number>("tries") ?? 0) + (sent ? 0 : 1)
    kv.put("tries", tries)
    const outcome = sent
      ? { ok: true, response: "Sent." }
      : await sendEmail(this.env, to, subject, text)
    if (outcome.ok) kv.put("answered", true)
    const again = !outcome.ok && !outcome.final && mayRetryReply(tries)
    const status = outcome.ok ? "sent" : again ? "pending" : "failed"
    await saveReply(this.env, id, status, tries, outcome.response)
    if (again)
      await this.ctx.storage.setAlarm(Date.now() + DELIVER_AGAIN_MS[tries - 1])
    else await this.ctx.storage.deleteAll()
  }

  // -------------------------------------------------------------- the work
  async alarm(): Promise<void> {
    const { kv } = this.ctx.storage
    const answer = kv.get<Answer>("answer")
    if (answer) return this.#answer(answer)
    const runId = kv.get<string>("run")
    if (!runId || this.#busy) return
    this.#busy = true
    kv.delete("held")
    try {
      await this.#work(runId)
    } catch (error) {
      console.error("run", runId, error)
      const trouble = (kv.get<number>("trouble") ?? 0) + 1
      kv.put("trouble", trouble)
      // Goes on after the run was given up, so that the sender of an email hears about it
      if (trouble < 2 * MAX_TROUBLE)
        await this.ctx.storage.setAlarm(Date.now() + TROUBLE_MS)
      if (trouble >= MAX_TROUBLE)
        await this.#finish(runId, { status: "failed", error: SYSTEM })
    } finally {
      this.#busy = false
    }
  }

  async #work(runId: string) {
    const run = await findRun(this.env, runId)
    // The workflow was deleted
    if (!run) return this.ctx.storage.deleteAll()
    if (!hasEnded(run.status)) {
      try {
        const { verdict, reason } = await this.#check(run)
        await this.#finish(runId, {
          status: "done",
          verdict,
          reason,
          needsReview: verdict === "not_sure",
        })
      } catch (error) {
        if (error instanceof Again)
          return this.ctx.storage.setAlarm(Date.now() + error.wait)
        if (!(error instanceof Stop)) throw error
        await this.#finish(runId, { status: "failed", error: error.message })
      }
      this.#ended = true
      for (const done of this.#waiting) done()
      // Sending gets a turn of its own: the free plan allows 50 queries and 50 outgoing requests in each
      return this.ctx.storage.setAlarm(Date.now())
    }
    await this.#send(run)
  }

  async #check(run: RunRow): Promise<Evaluation> {
    const { env } = this
    const def = run.definition
    const model = modelOf(env, run.counted)
    await orm(env)
      .update(runs)
      .set({ status: "running" })
      .where(and(eq(runs.id, run.id), eq(runs.status, "queued")))
      .run()

    let files = await this.#step(run, "prepare", () => this.#prepare(run))
    // Also with one kind: papers from another workflow may be of no kind that this one knows
    if (files.some((f) => f.document === null))
      files = await this.#step(run, "sort", () =>
        this.#sort(run, def, model, files)
      )
    const sheets = files.flatMap((file) =>
      Array.from({ length: file.pages ?? 0 }, (_, i): Sheet => ({
        file,
        page: i + 1,
      }))
    )
    const image = ({ file, page }: Sheet) => readPageImage(env, file.id, page)
    const of = (document: string) =>
      sheets.filter((s) => s.file.document === document)

    const also = run.also_read?.map((e) => e.field)
    const readings = await this.#step(run, "read", async () => {
      const known = def.documents.flatMap(({ key }) =>
        of(key).map((sheet, i) => ({ sheet, document: key, page: i + 1 }))
      )
      const pages = await inParallel(known, ({ sheet, document, page }) =>
        this.#once(`page:${sheet.file.id}:${sheet.page}`, async () =>
          readPage(model, def, {
            document,
            page,
            image: await image(sheet),
            also,
          })
        )
      )
      return [mergePages(def, pages, also), plural(pages.length, "page")]
    })

    const pairs = matchesNeeded(def)
    const matches = pairs.length
      ? await this.#step(run, "match", async () => {
          const sets = await inParallel(pairs, (pair) =>
            this.#once(`match:${pair.from}:${pair.to}`, () =>
              matchTables(model, def, readings, pair)
            )
          )
          return [sets, null]
        })
      : []

    // A question about a paper that was not sent stays open, which means not sure
    const asks = asksNeeded(def).filter((a) =>
      a.documents.every((d) => of(d).length)
    )
    const answers = asks.length
      ? await this.#step(run, "ask", async () => {
          const list = await inParallel(asks, (ask) =>
            this.#once(`ask:${ask.id}`, async () =>
              answerAsk(
                model,
                ask,
                await Promise.all(ask.documents.flatMap(of).map(image))
              )
            )
          )
          return [list, plural(list.length, "question")]
        })
      : []

    const evaluation = await this.#step(run, "decide", async () => {
      const today = todayOf(run)
      const result = evaluate(def, { readings, matches, answers, today })
      return [withStrangers(result, readings, files, def), null]
    })
    const actions = def.actions.filter((a) =>
      a.when.includes(evaluation.verdict)
    )
    if (actions.length)
      await this.#step(run, "act", async () => {
        const status = run.mode === "test" ? "skipped_test" : "pending"
        const at = now()
        await insertRows(
          env,
          deliveries,
          actions.map((a) => ({
            id: nanoid(),
            run_id: run.id,
            action_id: a.id,
            type: a.type,
            target: a.target,
            status,
            updated_at: at,
          })),
          "skip"
        )
        return [
          null,
          run.mode === "test"
            ? "Not sent: this is a test."
            : plural(actions.length, "action"),
        ]
      })
    return evaluation
  }

  async #prepare(run: RunRow): Promise<[RunFileRow[], string]> {
    const files = await filesOfRun(this.env, run.id)
    let total = 0
    for (const file of files) {
      file.pages ??= await makePages(this.env, file)
      total += file.pages
      if (total > MAX_PAGES)
        throw new Stop(
          `These papers have more than ${MAX_PAGES} pages. Send fewer at once.`
        )
    }
    // One page for each file was counted at the start. The pages inside a PDF are known only now.
    if (total > run.pages)
      await this.#once(
        "counted",
        async () => (
          await reservePages(this.env, total - run.pages, run.counted),
          true
        )
      )
    return [files, plural(total, "page")]
  }

  async #sort(
    run: RunRow,
    def: WorkflowDefinition,
    model: Model,
    files: RunFileRow[]
  ): Promise<[RunFileRow[], null]> {
    const open = files.filter((f) => f.document === null)
    const first = await Promise.all(
      open.map(async (f) => [await readPageImage(this.env, f.id, 1)])
    )
    const found = await sortDocuments(model, def.documents, first)
    const sorted = JSON.stringify(
      open.map((f, i) => ({ id: f.id, document: found[i] }))
    )
    await orm(this.env).run(
      sql`UPDATE ${run_files} SET document = s.value ->> 'document' FROM json_each(${sorted}) s
        WHERE run_id = ${run.id} AND file_id = s.value ->> 'id'`
    )
    return [
      files.map((f) =>
        f.document === null ? { ...f, document: found[open.indexOf(f)] } : f
      ),
      null,
    ]
  }

  /** Does the work of a step once, whatever happens in between. A try is counted before it starts, so a crash counts too. */
  async #step<T>(
    run: RunRow,
    kind: StepKind,
    work: () => Promise<[value: T, detail: string | null]>
  ): Promise<T> {
    const { kv } = this.ctx.storage
    const key = `step:${kind}`
    const saved = kv.get<Saved<T>>(key) ?? { tries: 0 }
    const { seq, title, failed } = STEPS[kind]
    const show = (
      status: (typeof run_steps.$inferInsert)["status"],
      ms: number | null = null,
      detail: string | null = null
    ) =>
      orm(this.env)
        .insert(run_steps)
        .values({ run_id: run.id, seq, kind, title, status, ms, detail })
        .onConflictDoUpdate({
          target: [run_steps.run_id, run_steps.seq],
          set: { status, ms, detail },
        })
        .run()
    if (saved.done) {
      await show("done", saved.done.ms, saved.done.detail)
      return saved.done.value
    }

    const tries = saved.tries + 1
    const stop = async (message: string) => {
      await show("failed", null, message)
      return new Stop(message)
    }
    if (tries > TRIES) throw await stop(failed)
    await show("running")
    kv.put<Saved<T>>(key, { tries })
    const began = Date.now()
    try {
      const [value, detail] = await work()
      kv.put<Saved<T>>(key, {
        tries,
        done: { value, ms: Date.now() - began, detail },
      })
    } catch (error) {
      if (error instanceof Stop || error instanceof PdfError)
        throw await stop(error.message)
      if (asRefusal(error)?.code === "daily_limit")
        throw await stop(asRefusal(error)!.message)
      console.error("run", run.id, kind, "try", tries, error)
      if (tries >= TRIES)
        throw await stop(
          error instanceof ModelError ? `${failed} ${error.message}` : failed
        )
      throw new Again(TRY_AGAIN_MS[tries - 1])
    }
    return this.#step(run, kind, work)
  }

  /** Remembers one answer inside a step, so that another try does not ask for it again. */
  async #once<T>(key: string, work: () => Promise<T>): Promise<T> {
    const { kv } = this.ctx.storage
    const known = kv.get<T>(key)
    if (known !== undefined) return known
    const value = await work()
    kv.put(key, value)
    return value
  }

  async #finish(
    runId: string,
    end:
      | {
          status: "done"
          verdict: Evaluation["verdict"]
          reason: string
          needsReview: boolean
        }
      | { status: "failed"; error: string }
  ) {
    const done = end.status === "done" ? end : null
    const at = Date.now()
    const late = !done || done.needsReview ? 1 : 0
    // One statement: a run that has ended already is left as it is
    await orm(this.env)
      .update(runs)
      .set({
        status: end.status,
        verdict: done?.verdict ?? null,
        reason: done?.reason ?? null,
        error: end.status === "failed" ? end.error : null,
        result: this.#result(),
        needs_review: sql`(${runs.mode} = 'live' AND ${late})`,
        finished_at: new Date(at).toISOString(),
        duration_ms: sql`max(0, ${at} - CAST(round((julianday(${runs.created_at}) - 2440587.5) * 86400000) AS INTEGER))`,
      })
      .where(
        and(eq(runs.id, runId), notInArray(runs.status, ["done", "failed"]))
      )
      .run()
  }
  /** What is known so far: after a failure people still see what was read. */
  #result(): RunResult {
    const value = <T>(kind: StepKind) =>
      this.ctx.storage.kv.get<Saved<T>>(`step:${kind}`)?.done?.value
    return {
      readings: value<Readings>("read") ?? null,
      matches: value<MatchSet[]>("match") ?? [],
      answers: value<AskAnswer[]>("ask") ?? [],
      evaluation: value<Evaluation>("decide") ?? null,
    }
  }

  async #send(run: RunRow) {
    const { kv } = this.ctx.storage
    const sentBefore = {
      has: (id: string) => kv.get(`sent:${id}`) === true,
      add: (id: string) => kv.put(`sent:${id}`, true),
    }
    const results = await orm(this.env)
      .select()
      .from(deliveries)
      .where(
        and(eq(deliveries.run_id, run.id), eq(deliveries.status, "pending"))
      )
      .all()
    const sent = await inParallel(results, (d) =>
      deliver(this.env, run, d, sentBefore)
    )
    // The owner asked to send something again meanwhile: that alarm looks at everything once more
    if ((await this.ctx.storage.getAlarm()) !== null) return
    const open = sent
      .filter((s) => s.again)
      .map((s) => DELIVER_AGAIN_MS[s.tries - 1])
    if (open.length)
      await this.ctx.storage.setAlarm(Date.now() + Math.min(...open))
    else await this.ctx.storage.deleteAll()
  }
}

// ---------------------------------------------------------------- small helpers
/** Throws what is not a refusal. */
function refusedFor(error: unknown): Refused {
  const refusal = asRefusal(error)
  if (!refusal) throw error
  const { status, code, message } = refusal
  return { refused: { status, code, message } }
}
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`

/** A few at a time. After an error nothing new is begun, but what runs may finish and be remembered. */
async function inParallel<T, R>(
  items: T[],
  work: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = []
  const errors: unknown[] = []
  const queue = items.entries()
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const [i, item] of queue) {
        if (errors.length) return
        try {
          results[i] = await work(item)
        } catch (error) {
          errors.push(error)
        }
      }
    })
  )
  if (errors.length)
    throw errors.find((e) => asRefusal(e)?.code === "daily_limit") ?? errors[0]
  return results
}

async function matchTables(
  model: Model,
  def: WorkflowDefinition,
  readings: Readings,
  { from, to }: { from: string; to: string }
): Promise<MatchSet> {
  const names = (table: string) => {
    const column = def.fields.find(
      (f): f is TableField => f.name === table && f.type === "table"
    )?.itemColumn
    return (readings.tables[table]?.rows ?? []).map((row) => {
      const cell = column === undefined ? undefined : row[column]
      return cell?.status === "found"
        ? (cell.source ?? String(cell.value))
        : null
    })
  }
  const [mine, theirs] = [names(from), names(to)]
  const shown = (list: (string | null)[]) =>
    list.map((name) => name ?? "(cannot be read)")
  const set = await matchRows(model, {
    from,
    to,
    fromNames: shown(mine),
    toNames: shown(theirs),
  })
  // A name nobody could read proves nothing, whatever the model says
  const pairs = set.pairs.filter(
    (p) => mine[p.from] !== null && p.to.every((i) => theirs[i] !== null)
  )
  return { ...set, pairs }
}

/** A paper nobody could recognise may be the one that seems to be missing, so it can never lead to a sure answer. */
function withStrangers(
  result: Evaluation,
  readings: Readings,
  files: RunFileRow[],
  { documents }: WorkflowDefinition
): Evaluation {
  const stranger = files.find((f) => f.document === null)
  if (
    !stranger ||
    (result.verdict === "problem" && !readings.missingDocuments.length)
  )
    return result
  const text =
    documents.length > 1
      ? `It is not clear what kind of paper "${stranger.name}" is.`
      : `"${stranger.name}" could not be recognised as "${documents[0].label}", the only kind of paper this workflow checks, so it was not read.`
  return {
    verdict: "not_sure",
    reason: text,
    findings: [{ verdict: "not_sure", text, refs: [] }, ...result.findings],
  }
}
