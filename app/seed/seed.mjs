/**
 * Loads the four demo workflows and their tests through the public API. Safe to run again: it adds only what is missing.
 * Usage: npm run seed -- --url http://localhost:5173 --key <owner key>   (or set OWNER_KEY)
 */
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const { values } = parseArgs({
  options: { url: { type: "string" }, key: { type: "string" } },
})
const url = (values.url ?? "http://localhost:5173").replace(/\/+$/, "")
const key = values.key ?? process.env.OWNER_KEY
let cookie = ""

async function api(method, path, body) {
  const isForm = body instanceof FormData
  const r = await fetch(url + path, {
    method,
    headers: {
      Origin: new URL(url).origin,
      ...(cookie && { Cookie: cookie }),
      ...(body && !isForm && { "Content-Type": "application/json" }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  })
  const text = await r.text()
  if (!r.ok)
    throw new Error(
      `${method} ${path} answered ${r.status}: ${text.slice(0, 500)}`
    )
  cookie ||= r.headers.getSetCookie()[0]?.split(";")[0] ?? ""
  return text && JSON.parse(text)
}

async function testForm({ name, expected, files }) {
  const form = new FormData()
  for (const file of Object.keys(files)) {
    const bytes = await readFile(
      new URL(`../public/samples/${file}`, import.meta.url)
    )
    form.append("files[]", new Blob([bytes], { type: "image/png" }), file)
  }
  form.append("documents", JSON.stringify(Object.values(files)))
  form.append("name", name)
  form.append("expected", expected)
  return form
}

async function seed() {
  if (!key) throw new Error("Give the owner key with --key or OWNER_KEY.")
  const { workflows } = JSON.parse(
    await readFile(new URL("samples.json", import.meta.url), "utf8")
  )
  await api("POST", "/api/session", { key })
  const existing = await api("GET", "/api/workflows")
  for (const { definition, tests } of workflows) {
    const workflow =
      existing.find((w) => w.name === definition.name) ??
      (await api("POST", "/api/workflows", { definition }))
    // Visitors may see the demo and try it with the sample papers
    if (workflow.status === "draft" || !workflow.public)
      await api("POST", `/api/workflows/${workflow.id}/status`, {
        status: workflow.status === "draft" ? "live" : workflow.status,
        public: true,
      })
    const path = `/api/workflows/${workflow.id}/tests`
    const have = new Set((await api("GET", path)).map((t) => t.name))
    const missing = tests.filter((t) => !have.has(t.name))
    for (const test of missing) await api("POST", path, await testForm(test))
    console.log(`${definition.name}: ${missing.length} tests added`)
  }
}

seed().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
