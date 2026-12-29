/**
 * The way to the database. End every query with .run(), .all() or .get(), or give it to batch(): a query that is only
 * built is never sent, and nothing says so.
 */
import { drizzle } from "drizzle-orm/d1"
import { SQLitePreparedQuery } from "drizzle-orm/sqlite-core"

/** Drizzle puts the values of a failed query into its error, and errors are logged. We keep the error of D1, without them. */
Object.assign(SQLitePreparedQuery.prototype, {
  queryWithCache: (_sql: string, _values: unknown[], send: () => unknown) =>
    send(),
})

export const orm = (env: Pick<Env, "DB">) => drizzle(env.DB)
