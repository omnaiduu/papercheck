import { env } from "cloudflare:workers"
import { and, desc, eq, exists, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/d1"
import { alias } from "drizzle-orm/sqlite-core"
import { expect, it } from "vitest"
import * as s from "../../worker/db2/schema"
const DB = (env as unknown as Env).DB
const db = drizzle(DB, { schema: s })
const at = "2026-12-29T00:00:00.000Z"
const wf = (id: string) => ({ id, definition: '{"name":"N","actions":[]}', email_token: "t" + id, created_at: at, updated_at: at })

it("batch is one transaction: a failing second statement undoes the first", async () => {
  await expect(db.batch([db.insert(s.workflows).values(wf("a")), db.insert(s.workflows).values({ ...wf("b"), email_token: "ta" })])).rejects.toThrow()
  expect(await db.select().from(s.workflows)).toHaveLength(0)
})
it("PUT workflow: update then insert-select in a batch, typed changes", async () => {
  await db.insert(s.workflows).values(wf("p"))
  const [changed] = await db.batch([
    db.update(s.workflows).set({ version: sql`${s.workflows.version} + 1`, status: "draft" }).where(eq(s.workflows.id, "p")).returning({ v: s.workflows.version }),
    db.insert(s.workflow_versions).select(db.select({ workflow_id: s.workflows.id, version: s.workflows.version, definition: s.workflows.definition, created_at: s.workflows.updated_at }).from(s.workflows).where(eq(s.workflows.id, "p"))),
  ])
  expect(changed).toEqual([{ v: 2 }])
  expect((await db.select().from(s.workflow_versions))[0]).toMatchObject({ workflow_id: "p", version: 2 })
})
it("conditional upsert: the daily counter never passes its limit under parallel use", async () => {
  const take = (n: number, most: number) => db.insert(s.usage).select(sql`SELECT ${"d"}, ${n} WHERE ${n} <= ${most}`)
    .onConflictDoUpdate({ target: s.usage.day, set: { pages: sql`${s.usage.pages} + excluded.pages` }, setWhere: sql`${s.usage.pages} + excluded.pages <= ${most}` }).returning({ pages: s.usage.pages })
  const r = await Promise.all(Array.from({ length: 20 }, () => take(3, 10)))
  expect(r.filter((x) => x.length).length).toBe(3)
  expect((await db.select().from(s.usage))[0]!.pages).toBe(9)
})
it("json column is validated on read, boolean and enum are typed, NULL stays null", async () => {
  await db.insert(s.workflows).values(wf("j"))
  await db.insert(s.runs).values({ id: "r1", workflow_id: "j", version: 1, mode: "test", source: "website", created_at: at, counted: { guest: "g", network: "n" } })
  await db.insert(s.runs).values({ id: "r2", workflow_id: "j", version: 1, mode: "test", source: "website", created_at: at })
  const rows = await db.select().from(s.runs).orderBy(s.runs.id)
  expect(rows.map((r) => [r.counted, r.needs_review])).toEqual([[{ guest: "g", network: "n" }, false], [null, false]])
  await DB.prepare("UPDATE runs SET counted = '{\"guest\":5}' WHERE id = 'r1'").run()
  await expect(db.select().from(s.runs)).rejects.toThrow()
  // a bad row on the OLD code passes silently
  expect((await DB.prepare("SELECT counted FROM runs WHERE id='r1'").first<{ counted: string }>())!.counted).toBe('{"guest":5}')
  await expect(DB.prepare("INSERT INTO runs (id, workflow_id, version, mode, source, created_at) VALUES ('r9','j',1,'tset','website','x')").run()).resolves.toBeTruthy()
})
it("self exclusive exists, json_extract, joins and raw fragments compose", async () => {
  await db.insert(s.workflows).values(wf("e"))
  await db.insert(s.workflow_versions).values({ workflow_id: "e", version: 1, definition: '{"name":"Named"}', created_at: at })
  await db.insert(s.runs).values({ id: "x", workflow_id: "e", version: 1, mode: "live", source: "api", created_at: at })
  const v = alias(s.workflow_versions, "v")
  const q = db.select({ id: s.runs.id, name: sql<string>`json_extract(${v.definition}, '$.name')` }).from(s.runs)
    .innerJoin(v, and(eq(v.workflow_id, s.runs.workflow_id), eq(v.version, s.runs.version)))
    .where(exists(db.select({ one: sql`1` }).from(s.workflows).where(eq(s.workflows.id, s.runs.workflow_id)))).orderBy(desc(s.runs.created_at)).limit(50)
  console.log(q.toSQL().sql)
  expect(await q).toEqual([{ id: "x", name: "Named" }])
})
it("time per query, built vs raw", async () => {
  await db.insert(s.workflows).values(wf("t"))
  const N = 300
  const t0 = performance.now(); for (let i = 0; i < N; i++) db.select().from(s.runs).where(and(eq(s.runs.workflow_id, "t"), eq(s.runs.mode, "live"))).orderBy(desc(s.runs.created_at)).limit(50).toSQL()
  console.log("build ms/query", (performance.now() - t0) / N)
})
it("a forgotten await means the query is never sent", async () => {
  await db.insert(s.workflows).values(wf("na"))
  db.update(s.workflows).set({ status: "live" }).where(eq(s.workflows.id, "na"))
  await new Promise((r) => setTimeout(r, 200))
  expect((await db.select().from(s.workflows))[0]!.status).toBe("draft")
  void DB.prepare("UPDATE workflows SET status = 'live' WHERE id = 'na'").run()
  await new Promise((r) => setTimeout(r, 200))
  expect((await db.select().from(s.workflows))[0]!.status).toBe("live")
})
it("8 runs with 15 columns in one insert is past the limit of D1", async () => {
  await db.insert(s.workflows).values(wf("many"))
  const rows = Array.from({ length: 8 }, (_, i) => ({ id: "m" + i, workflow_id: "many", version: 1, mode: "test" as const, source: "website" as const, expected: "pass" as const, test_case_id: "t", test_round: "r", dedupe_key: "k" + i, pages: 1, chain: "[]", guest: "g", counted: { guest: "g", network: "n" }, created_at: at, reason: "x" }))
  console.log("params", db.insert(s.runs).values(rows).toSQL().params.length)
  console.log("result", await db.insert(s.runs).values(rows).then(() => "ok", (e: Error) => String(e.cause ?? e).slice(0, 200)))
})
