/** worker/schema.ts is written by hand. This keeps it the same as the tables that the migrations really make. */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  generateSQLiteDrizzleJson,
  generateSQLiteMigration,
  type DrizzleSQLiteSnapshotJSON,
} from "drizzle-kit/api"
import { expect, it } from "vitest"
import * as schema from "../../worker/schema"

const folder = join(import.meta.dirname, "../../migrations")
const names = readdirSync(folder)
  .filter((n) => n.endsWith(".sql"))
  .sort()
const read = (name: string) => readFileSync(join(folder, name), "utf8")

type Row = Record<string, string | number | null>
function database(statements: string[]) {
  const db = new DatabaseSync(":memory:")
  for (const s of statements) db.exec(s)
  return (query: string) => db.prepare(query).all() as Row[]
}
/** Everything about the tables that a query can notice, in an order that does not depend on how they were made. */
function tablesOf(all: (query: string) => Row[]) {
  const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).sort()
  const tables = all(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  )
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      {
        columns: sorted(
          all(`PRAGMA table_xinfo(${name})`).map((c) => ({
            name: c.name,
            type: String(c.type).toUpperCase(),
            // Drizzle also writes NOT NULL on a primary key, where every row has a value anyway
            notNull: Boolean(c.notnull || c.pk),
            default: c.dflt_value === "false" ? "0" : c.dflt_value,
            key: c.pk,
          }))
        ),
        references: sorted(
          all(`PRAGMA foreign_key_list(${name})`).map((f) => [
            f.from,
            f.table,
            f.to,
            f.on_delete,
            f.on_update,
          ])
        ),
        indexes: sorted(
          all(`PRAGMA index_list(${name})`).map((i) => {
            const [made] = all(
              `SELECT sql FROM sqlite_master WHERE name = '${i.name}'`
            )
            const where = / WHERE (.*)$/is.exec(String(made?.sql ?? ""))?.[1]
            return {
              // SQLite makes up the names of UNIQUE columns
              name: i.unique ? "unique" : i.name,
              columns: all(`PRAGMA index_xinfo('${i.name}')`)
                .filter((c) => c.key)
                .map((c) => `${c.name}${c.desc ? " desc" : ""}`),
              where: where?.replace(/["`]|\w+["`]?\./g, "").toLowerCase(),
            }
          })
        ),
      },
    ])
  )
}

it("describes the tables that the migrations make", async () => {
  const none = await generateSQLiteDrizzleJson({})
  const written = await generateSQLiteDrizzleJson(schema)
  const fromSchema = tablesOf(
    database(await generateSQLiteMigration(none, written))
  )
  const real = tablesOf(database(names.map(read)))
  expect(Object.keys(real)).toHaveLength(16)
  expect(fromSchema).toEqual(real)
})

it("has a migration file for every change", async () => {
  const last = names.at(-1)!.slice(0, 4)
  const saved = JSON.parse(
    read(`meta/${last}_snapshot.json`)
  ) as DrizzleSQLiteSnapshotJSON
  const written = await generateSQLiteDrizzleJson(schema)
  // Otherwise: npm run db:generate
  expect(await generateSQLiteMigration(saved, written)).toEqual([])
})

it("knows every migration file, so that the next one gets the next number", () => {
  const { entries } = JSON.parse(read("meta/_journal.json")) as {
    entries: { idx: number; tag: string }[]
  }
  expect(entries.map((e) => `${e.tag}.sql`)).toEqual(names)
  expect(entries.map((e) => e.idx)).toEqual(
    names.map((n) => Number(n.slice(0, 4)))
  )
})
