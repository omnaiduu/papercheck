/** What we rely on Drizzle for, and how stored rows that do not fit are met. */
import { eq, sql } from "drizzle-orm"
import { afterEach, expect, it, vi } from "vitest"
import { orm } from "../../worker/orm"
import * as t from "../../worker/schema"
import { env, formDef } from "./helpers"

const db = orm(env)
const at = "2026-12-29T00:00:00.000Z"
const workflow = (id: string) => ({
  id,
  definition: formDef(),
  email_token: `token-${id}`,
  created_at: at,
  updated_at: at,
})
afterEach(async () => {
  vi.restoreAllMocks()
  // Every test starts with an empty table
  // oxlint-disable-next-line drizzle/enforce-delete-with-where
  await db.delete(t.workflows).run()
})

it("does not compile with a wrong name or value", () => {
  // @ts-expect-error "finished" is no status
  const status = eq(t.runs.status, "finished")
  // @ts-expect-error the column is workflow_id
  const column = t.runs.workflowId as unknown
  // @ts-expect-error "titel"
  const row: typeof t.workflows.$inferInsert = { ...workflow("x"), titel: "" }
  expect([status, column, row]).toHaveLength(3)
})
it("never puts the values of a failed query into the error", async () => {
  const secret = { ...workflow("a"), email_token: "secret-token" }
  await db.insert(t.workflows).values(secret).run()
  for (const again of [
    db.insert(t.workflows).values(secret).run(),
    db.batch([db.insert(t.workflows).values(secret)]),
  ]) {
    const error: Error = await again.then(
      () => expect.fail("it was saved twice"),
      (e: Error) => e
    )
    expect(`${error.stack} ${String(error.cause)}`).toContain("UNIQUE")
    expect(`${error.stack} ${String(error.cause)}`).not.toContain("secret")
  }
})
it("undoes a whole batch when one part fails", async () => {
  const { email_token } = workflow("a")
  await expect(
    db.batch([
      db.insert(t.workflows).values(workflow("a")),
      db.insert(t.workflows).values({ ...workflow("b"), email_token }),
    ])
  ).rejects.toThrow()
  expect(await db.select().from(t.workflows).all()).toEqual([])
})
it("refuses a stored row that does not fit, without telling what is in it", async () => {
  await db.insert(t.workflows).values(workflow("a")).run()
  const read = () => db.select().from(t.workflows).get()
  expect((await read())?.definition).toEqual(formDef())
  for (const bad of ['{"name":"secret"}', "secret, not JSON"]) {
    await db.run(sql`UPDATE workflows SET definition = ${bad}`)
    const error: Error = await read().then(
      () => expect.fail("it was read"),
      (e: Error) => e
    )
    expect(error).toBeInstanceOf(t.StoredError)
    expect(error.message).toContain("workflows.definition")
    expect(error.message).not.toContain("secret")
  }
})
