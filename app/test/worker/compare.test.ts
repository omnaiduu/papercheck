/**
 * The code before Drizzle (worker/old) and the code now, on the same rows, seen by four people. They must agree.
 * Temporary: it goes together with worker/old.
 */
import { beforeAll, describe, expect, it } from "vitest"
import samples from "../../seed/samples.json"
import type { Action, WorkflowDefinition } from "../../shared/types"
import * as analyticsNow from "../../worker/analytics"
import type { Viewer } from "../../worker/auth"
import * as now from "../../worker/db"
import * as expireNow from "../../worker/expire"
import * as analyticsOld from "../../worker/old/analytics"
import * as old from "../../worker/old/db"
import * as expireOld from "../../worker/old/expire"
import { appRouter } from "../../worker/trpc/router"
import { env, formDef, webhook } from "./helpers"

// ---------------------------------------------------------------- the people
const A = "a".repeat(64)
const B = "b".repeat(64)
const VIEWERS: [string, Viewer][] = [
  ["the owner", { owner: true, guest: null }],
  ["the maker", { owner: false, guest: A }],
  ["another visitor", { owner: false, guest: B }],
  ["a stranger", { owner: false, guest: null }],
]

// ---------------------------------------------------------------- the rows
const HASHES = Object.values(samples.files).map((f) => f.sha256)
const FILES: [string, string][] = [
  ["sample-one-00", HASHES[0]],
  ["sample-two-00", HASHES[1]],
  ["private-one-0", "1".repeat(64)],
  ["private-two-0", "2".repeat(64)],
  ["private-test-", "3".repeat(64)],
  ["unused-old-00", "4".repeat(64)],
]
const PAPERS: Record<string, string[]> = {
  sample: ["sample-one-00"],
  private: ["private-one-0"],
  mixed: ["sample-two-00", "private-two-0"],
  shared: ["private-test-"],
  none: [],
}
const WORKFLOWS = [
  { id: "own-hidden", public: 0, guest: null },
  { id: "own-shown", public: 1, guest: null },
  { id: "of-a", public: 0, guest: A },
  { id: "of-b", public: 0, guest: B },
  // Never made by the app, so that "public" alone is not enough
  { id: "of-a-marked", public: 1, guest: A },
]
const NEXT = "Secret follow up"
const actions: Action[] = [
  webhook(),
  { id: "next", when: ["pass"], type: "workflow", target: "of-x", name: NEXT },
]
const definition = (id: string, version: number): WorkflowDefinition =>
  formDef({
    name: `${id} v${version}`,
    sentence: `Sign it, tell https://hooks.example.com/secret-path-123 and start ${NEXT}.`,
    actions,
  })
const at = (hoursAgo: number) =>
  new Date(
    Date.parse("2026-12-29T12:00:00.000Z") - hoursAgo * 3_600_000
  ).toISOString()

type Values = (string | number | null)[]
const insert = (table: string, row: Record<string, string | number | null>) =>
  env.DB.prepare(
    `INSERT INTO ${table} (${Object.keys(row).join()}) VALUES (${Object.keys(
      row
    )
      .map(() => "?")
      .join()})`
  ).bind(...(Object.values(row) as Values))

const RUNS: string[] = []
const TESTS: string[] = []
function rows(): D1PreparedStatement[] {
  RUNS.length = TESTS.length = 0
  const out = FILES.map(([id, sha256]) =>
    insert("files", {
      id,
      sha256,
      name: `${id}.png`,
      mime: "image/png",
      size: 1,
      pages: 1,
      created_at: at(48),
    })
  )
  let n = 0
  for (const [w, { id, public: shown, guest }] of WORKFLOWS.entries()) {
    const age = guest === A ? 30 : 2
    out.push(
      insert("workflows", {
        id,
        public: shown,
        guest,
        status: "live",
        version: 2,
        definition: JSON.stringify(definition(id, 2)),
        email_token: `token-${id}`,
        api_key_hash: `key-${id}`,
        created_at: at(age),
        updated_at: at(age - w / 10),
      }),
      ...[1, 2].map((version) =>
        insert("workflow_versions", {
          workflow_id: id,
          version,
          definition: JSON.stringify(definition(id, version)),
          created_at: at(age),
        })
      )
    )
    for (const [kind, ids] of Object.entries({
      sample: PAPERS.sample,
      private: PAPERS.private,
      mixed: PAPERS.mixed,
      shared: PAPERS.shared,
      gone: ["no-such-file"],
    })) {
      const test = `test-${id}-${kind}`
      TESTS.push(test)
      out.push(
        insert("test_cases", {
          id: test,
          workflow_id: id,
          name: test,
          expected: "pass",
          files: JSON.stringify(
            ids.map((f) => ({ id: f, name: `${f}.png`, document: "form" }))
          ),
          created_at: at(age),
        })
      )
    }
    for (const sender of [null, A, B])
      for (const [kind, ids] of Object.entries(PAPERS)) {
        n++
        const run = `run-${n}`
        const tested = n % 3 === 0
        const failed = n % 7 === 0
        const queued = n % 11 === 0
        const verdict =
          failed || queued
            ? null
            : (["pass", "problem", "not_sure"] as const)[
                n % 3 === 1 ? 1 : (n % 2) * 2
              ]
        RUNS.push(run)
        out.push(
          insert("runs", {
            id: run,
            workflow_id: id,
            version: 1 + (n % 2),
            mode: tested || n % 5 === 0 ? "test" : "live",
            source: (["website", "email", "api", "workflow"] as const)[n % 4],
            status: queued ? "queued" : failed ? "failed" : "done",
            verdict,
            reason:
              verdict &&
              `Reason ${n % 4} about ${NEXT} at hooks.example.com/secret-path-123`,
            expected: tested ? "pass" : null,
            test_case_id: tested
              ? `test-${id}-${kind === "none" ? "sample" : kind}`
              : null,
            test_round: tested ? `round-${n % 2}` : null,
            needs_review: n % 4 === 1 ? 1 : 0,
            guest: sender,
            counted:
              sender && JSON.stringify({ guest: sender, network: "net" }),
            started_by: n % 4 === 2 ? `run-${n - 1}` : null,
            chain: "[]",
            result:
              verdict &&
              JSON.stringify({
                readings: null,
                matches: [],
                answers: [],
                evaluation: { verdict, reason: "r", findings: [] },
              }),
            review:
              n % 5 === 1
                ? JSON.stringify({ verdict: "pass", note: NEXT, at: at(1) })
                : null,
            explanation:
              n % 5 === 2
                ? JSON.stringify({
                    kind: "rule",
                    summary: NEXT,
                    suggestion: "s",
                  })
                : null,
            error: failed ? "It failed." : null,
            today: n % 2 ? "2026-12-28" : null,
            time_zone: n % 2 ? "Asia/Kolkata" : null,
            duration_ms: 100 * n,
            pages: ids.length,
            // The owner's own runs stay, however old
            created_at: at(!sender && kind === "sample" ? 40 : (n % 40) + 1),
            finished_at: queued ? null : at(n % 40),
          }),
          ...ids.map((file_id, position) =>
            insert("run_files", {
              run_id: run,
              file_id,
              position,
              document: "form",
            })
          ),
          insert("run_steps", {
            run_id: run,
            seq: 1,
            kind: "read",
            title: "Read",
            status: "done",
            ms: 5,
            detail: NEXT,
          }),
          insert("deliveries", {
            id: `d-${n}`,
            run_id: run,
            action_id: "hook",
            type: "webhook",
            target: actions[0].target,
            status: "sent",
            attempts: 1,
            response: "200",
            reply: "ok",
            updated_at: at(1),
          })
        )
      }
  }
  out.push(
    insert("guest_access", {
      workflow_id: "own-shown",
      guest: A,
      counted: JSON.stringify({ guest: A, network: "net" }),
      api_key_hash: "old-key",
      created_at: at(30),
    }),
    insert("guest_access", {
      workflow_id: "own-shown",
      guest: B,
      counted: JSON.stringify({ guest: B, network: "net" }),
      email_token: "new-token",
      created_at: at(2),
    }),
    insert("emails", {
      id: "mail-old",
      workflow_id: "own-shown",
      guest: A,
      created_at: at(30),
    }),
    insert("emails", {
      id: "mail-new",
      workflow_id: "own-shown",
      guest: null,
      created_at: at(30),
    }),
    insert("day_use", {
      day: "2026-12-20",
      kind: "saves",
      who: "guests",
      used: 1,
    }),
    insert("day_use", {
      day: "2026-12-29",
      kind: "saves",
      who: "guests",
      used: 1,
    }),
    insert("login_tries", { address: "old", started_at: 1, tries: 1 }),
    insert("trash", { id: "left-over-00" })
  )
  return out
}
const TABLES = [
  "workflows",
  "workflow_versions",
  "guest_access",
  "test_cases",
  "files",
  "trash",
  "runs",
  "run_files",
  "run_steps",
  "deliveries",
  "emails",
  "email_counts",
  "day_use",
  "usage",
  "login_tries",
  "settings",
]
async function seed() {
  await env.DB.batch(
    TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)).reverse()
  )
  const all = rows()
  for (let i = 0; i < all.length; i += 100)
    await env.DB.batch(all.slice(i, i + 100))
}

// ---------------------------------------------------------------- comparing
/** What the caller gets: the value as it would be sent, or the refusal. */
async function outcome(work: () => unknown): Promise<unknown> {
  try {
    const value = await work()
    return {
      ok:
        value === undefined
          ? null
          : (JSON.parse(JSON.stringify(value)) as unknown),
    }
  } catch (error) {
    const { status, code, message } = error as Record<string, unknown>
    return { refused: status ? { status, code, message } : "crash" }
  }
}
async function same(what: string, before: () => unknown, after: () => unknown) {
  const was = await outcome(before)
  expect(was, `${what}: the old code ran`).not.toEqual({ refused: "crash" })
  expect(await outcome(after), what).toEqual(was)
  return was
}

describe.each(VIEWERS)("%s sees the same as before", (_, viewer) => {
  beforeAll(seed)

  it("in the lists of workflows and runs", async () => {
    await same(
      "workflows",
      () => old.listWorkflows(env, viewer),
      () => now.listWorkflows(env, viewer)
    )
    let listed = 0
    for (const workflowId of [undefined, ...WORKFLOWS.map((w) => w.id)])
      for (const more of [
        {},
        { mode: "live" as const },
        { mode: "test" as const },
        { verdict: "problem" as const },
        { review: true },
        { before: at(10) },
      ])
        for (const guests of [false, true, "all" as const]) {
          const filter = { workflowId, ...more, guests }
          const was = await same(
            JSON.stringify(filter),
            () => old.listRuns(env, viewer, filter),
            () => now.listRuns(env, viewer, filter)
          )
          listed += (was as { ok: unknown[] }).ok.length
        }
    expect(listed).toBeGreaterThan(20)
    const ids = [...RUNS].reverse()
    await same(
      "summaries",
      () => old.summaries(env, viewer, ids),
      () => now.summaries(env, viewer, ids)
    )
  })
  it("in each workflow", async () => {
    for (const { id } of [...WORKFLOWS, { id: "no-such" }]) {
      await same(
        id,
        async () =>
          old.workflowFor(
            env,
            viewer,
            await old.visibleWorkflow(env, viewer, id),
            "tok"
          ),
        async () =>
          now.workflowFor(
            env,
            viewer,
            await now.visibleWorkflow(env, viewer, id),
            "tok"
          )
      )
      await same(
        `names ${id}`,
        () => old.workflowNames(env, viewer.guest),
        () => now.workflowNames(env, viewer.guest)
      )
    }
  })
  it("in each run", async () => {
    for (const id of [...RUNS, "no-such"]) {
      await same(
        id,
        () => old.runDetail(env, viewer, id),
        () => now.runDetail(env, viewer, id)
      )
      await same(
        `access ${id}`,
        async () => {
          const a = await old.runAccess(env, viewer, id)
          return a && { ...a, shown: Boolean(a.shown) }
        },
        async () => {
          const a = await now.runAccess(env, viewer, id)
          return a && { ...a, shown: Boolean(a.shown) }
        }
      )
    }
  })
  it("of files", async () => {
    for (const [id] of [...FILES, ["no-such-file"]])
      await same(
        id,
        () => old.fileShown(env, viewer, id),
        () => now.fileShown(env, viewer, id)
      )
  })
  it("in tests and numbers", async () => {
    for (const { id } of WORKFLOWS) {
      await same(
        `tests ${id}`,
        () => old.listTests(env, viewer, id),
        () => now.listTests(env, viewer, id)
      )
      await same(
        `rows ${id}`,
        async () =>
          (await old.testRows(env, viewer, id)).map((t) => [
            t.id,
            old.testFiles(t),
          ]),
        async () =>
          (await now.testRows(env, viewer, id)).map((t) => [
            t.id,
            now.testFiles(t),
          ])
      )
      for (const days of [1, 30])
        await same(
          `analytics ${id}`,
          async () =>
            analyticsOld.analytics(
              env,
              viewer,
              await old.getWorkflow(env, id),
              days
            ),
          async () =>
            analyticsNow.analytics(
              env,
              viewer,
              await now.getWorkflow(env, id),
              days
            )
        )
    }
  })
})

describe.each(VIEWERS)("%s gets the same through the website", (_, viewer) => {
  beforeAll(seed)
  const c = {
    env,
    get: () => viewer,
    executionCtx: { waitUntil: () => {} },
    req: { header: () => undefined },
  }
  const call = () => appRouter.createCaller({ c } as never)
  /** What the call gives, or "no" for a refusal of any kind. */
  async function answer(work: () => unknown) {
    const result = (await outcome(work)) as { ok?: unknown }
    return "ok" in result ? result.ok : "no"
  }
  const agree = async (what: string, was: () => unknown, is: () => unknown) =>
    expect(await answer(is), what).toEqual(await answer(was))

  it("in lists, workflows, runs, tests and numbers", async () => {
    await agree(
      "workflows",
      () => old.listWorkflows(env, viewer),
      () => call().workflows.list()
    )
    for (const { id, guest } of [
      ...WORKFLOWS,
      { id: "no-such", guest: null },
    ]) {
      const found = () => old.visibleWorkflow(env, viewer, id)
      await agree(
        id,
        async () =>
          old.workflowFor(
            env,
            viewer,
            await found(),
            viewer.guest === B && id === "own-shown" ? "new-token" : null
          ),
        () => call().workflows.get({ id })
      )
      for (const review of [false, true])
        await agree(
          `runs ${id}`,
          async () => {
            await found()
            return old.listRuns(env, viewer, {
              workflowId: id,
              review,
              guests: guest ? "all" : false,
            })
          },
          () => call().runs.list({ workflowId: id, review })
        )
      await agree(
        `tests ${id}`,
        async () => old.listTests(env, viewer, (await found()).id),
        () => call().tests.list({ workflowId: id })
      )
      await agree(
        `numbers ${id}`,
        async () => analyticsOld.analytics(env, viewer, await found(), 30),
        () => call().workflows.analytics({ id })
      )
    }
    for (const guests of [false, true])
      await agree(
        "all runs",
        () => old.listRuns(env, viewer, { guests }),
        () => call().runs.list({ guests })
      )
    let opened = 0
    for (const id of [...RUNS, "no-such"]) {
      const was = async () => {
        if (!(await old.runAccess(env, viewer, id))?.shown)
          throw new Error("no")
        return old.runDetail(env, viewer, id)
      }
      if ((await answer(was)) !== "no") opened++
      await agree(id, was, () => call().runs.get({ id }))
    }
    expect(opened).toBeGreaterThan(1)
  })
})

describe("expiring", () => {
  /** Every row and every stored object that is left. */
  async function left(expire: (env: Env, at: number) => Promise<void>) {
    await seed()
    const stored = await env.FILES.list()
    if (stored.objects.length)
      await env.FILES.delete(stored.objects.map((o) => o.key))
    for (const [id] of FILES) {
      await env.FILES.put(`papers/${id}`, "x")
      await env.FILES.put(`pages/${id}/1`, "x")
    }
    await expire(env, Date.parse(at(0)))
    const tables: Record<string, string[]> = {}
    for (const table of TABLES)
      tables[table] = (
        await env.DB.prepare(`SELECT * FROM ${table}`).all()
      ).results
        .map((r) => JSON.stringify(r))
        .sort()
    return {
      tables,
      objects: (await env.FILES.list()).objects.map((o) => o.key).sort(),
    }
  }
  it("leaves the same rows and the same files", async () => {
    const was = await left(expireOld.expireGuests)
    expect(was.tables.runs.length).toBeGreaterThan(0)
    expect(was.tables.runs.length).toBeLessThan(RUNS.length)
    expect(was.objects.length).toBeLessThan(FILES.length * 2)
    expect(await left(expireNow.expireGuests)).toEqual(was)
  })
})

describe("rows that are broken", () => {
  const BREAK = [
    "UPDATE workflows SET definition = '{}' WHERE id = 'own-shown'",
    "UPDATE workflow_versions SET definition = 'not JSON' WHERE workflow_id = 'of-a'",
    "UPDATE workflow_versions SET definition = '{}' WHERE workflow_id = 'own-hidden' AND version = 2",
    "UPDATE test_cases SET files = 'not JSON' WHERE id = 'test-own-shown-private'",
    "UPDATE test_cases SET files = '{}' WHERE id = 'test-of-a-sample'",
    "UPDATE runs SET result = '{}' WHERE id IN ('run-1', 'run-17', 'run-31')",
  ]
  const ids = (list: unknown) => (list as { id: string }[]).map((x) => x.id)

  it.each(VIEWERS)(
    "never show %s more than sound ones did",
    async (_, viewer) => {
      await seed()
      const lists = (db: typeof old) => [
        () => db.listWorkflows(env, viewer),
        () => db.listRuns(env, viewer, { guests: "all" }),
        () => db.summaries(env, viewer, RUNS),
        ...WORKFLOWS.map((w) => () => db.listTests(env, viewer, w.id)),
      ]
      const sound: string[][] = []
      for (const list of lists(old)) sound.push(ids(await list()))
      const seen = new Set<string>()
      for (const [id] of FILES)
        if (await old.fileShown(env, viewer, id)) seen.add(id)
      const details = new Set<string>()
      for (const id of RUNS)
        if ((await old.runAccess(env, viewer, id))?.shown) details.add(id)

      await env.DB.batch(BREAK.map((q) => env.DB.prepare(q)))
      for (const [i, list] of lists(now as unknown as typeof old).entries())
        for (const id of ids(await list())) expect(sound[i]).toContain(id)
      for (const [id] of FILES)
        if (await now.fileShown(env, viewer, id)) expect(seen).toContain(id)
      for (const id of RUNS)
        if ((await now.runAccess(env, viewer, id))?.shown)
          expect(details).toContain(id)
    }
  )
})
