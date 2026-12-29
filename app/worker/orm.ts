/**
 * The way to the database. End every query with .run(), .all() or .get(), or give it to batch(), and await it: a query
 * that is only built is never sent, and nothing says so. That also goes for orm(env).run(sql`…`).
 */
import { eq, isNull, sql, type SQL } from "drizzle-orm"
import { drizzle } from "drizzle-orm/d1"
import {
  getTableConfig,
  SQLitePreparedQuery,
  type SQLiteColumn,
  type SQLiteTable,
} from "drizzle-orm/sqlite-core"

/** Drizzle puts the values of a failed query into its error, and errors are logged. We keep the error of D1, without them. */
Object.assign(SQLitePreparedQuery.prototype, {
  queryWithCache: (_sql: string, _values: unknown[], send: () => unknown) =>
    send(),
})

export const orm = (env: Pick<Env, "DB">) => drizzle(env.DB)

/**
 * A statement in words, for .run() or batch(). Drizzle cannot put one that has values into a batch by itself: it looks
 * for a prepared statement and finds none.
 */
export function statement(env: Pick<Env, "DB">, query: SQL) {
  const raw = orm(env).run(query)
  return Object.assign(raw, { stmt: env.DB.prepare(raw.getQuery().sql) })
}

/** `column = NULL` is never true. */
export const isValue = (column: SQLiteColumn, value: string | null) =>
  value === null ? isNull(column) : eq(column, value)
/** For `IN (…)` with any number of values: D1 takes at most 100 in one query, and this is one. */
export const listed = (values: string[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`

/** `json_each` for a stored list: one row that is not JSON would otherwise fail the whole query. */
export const eachIn = (column: SQLiteColumn | SQL) =>
  sql`json_each(CASE WHEN json_valid(${column}) THEN ${column} ELSE '[]' END)`

/** Any number of rows in one statement with one value, for the same reason. Every row has the same keys. */
export function insertRows<T extends SQLiteTable>(
  env: Pick<Env, "DB">,
  table: T,
  rows: T["$inferInsert"][],
  /** What to do with a row that is there already. */
  existing: "fail" | "skip" = "fail"
) {
  const used = getTableConfig(table).columns.filter((c) =>
    rows.some((row) => c.name in row)
  )
  const stored = rows.map((row) =>
    used.map((c) => {
      const value = (row as Record<string, unknown>)[c.name] ?? null
      return value === null ? null : c.mapToDriverValue(value)
    })
  )
  const names = sql.join(
    used.map((c) => sql.identifier(c.name)),
    sql`, `
  )
  const values = used.map((_, i): SQL => sql.raw(`value ->> ${i}`))
  return statement(
    env,
    sql`INSERT INTO ${table} (${names}) SELECT ${sql.join(values, sql`, `)} FROM json_each(${JSON.stringify(stored)}) WHERE true${
      existing === "skip" ? sql` ON CONFLICT DO NOTHING` : undefined
    }`
  )
}
