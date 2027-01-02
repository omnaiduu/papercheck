// Creates the tables in the local database of a running `npm run dev`. Usage: npm run db:local
import { readFile, readdir } from "node:fs/promises"

const base = `${process.argv[2] ?? "http://localhost:5173"}/cdn-cgi/local/explorer/api/d1/database`
const { result } = await (await fetch(base)).json()
const id = result[0].uuid
const sql = async (text) => {
  const r = await fetch(`${base}/${id}/raw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql: text }),
  })
  const body = await r.json()
  if (!body.success) throw new Error(JSON.stringify(body.errors))
  return body.result
}

await sql("CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)")
const done = JSON.stringify(await sql("SELECT name FROM local_migrations"))
const folder = new URL("../migrations/", import.meta.url)
for (const name of (await readdir(folder))
  .filter((n) => n.endsWith(".sql"))
  .sort()) {
  if (done.includes(name)) continue
  await sql(await readFile(new URL(name, folder), "utf8"))
  await sql(`INSERT INTO local_migrations VALUES ('${name}')`)
  console.log("applied", name)
}
