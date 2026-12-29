import { defineConfig } from "drizzle-kit"

/** Only for writing new migration files (`npm run db:generate`). `cf d1 migrations apply` stays the one thing that runs them. */
export default defineConfig({
  dialect: "sqlite",
  schema: "./worker/schema.ts",
  out: "./migrations",
})
