/** The public-paper test. See PLAN.md.
 *   node eval.mjs draw READY PAGES       turns the prepared files into page images, with the app's own code
 *   node eval.mjs build WORK             writes the request lists and the session plan into WORK/run
 *   node eval.mjs next WORK RESULTS      (called by the runner) writes the requests that depend on the readings
 *   node eval.mjs score WORK RESULTS     writes report.json and report.md into RESULTS
 */
import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { extname, join, parse, resolve } from "node:path"
import { loadApp } from "./app.mjs"

const HERE = import.meta.dirname
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
const sha = (data) => createHash("sha256").update(data).digest("hex")
const app = await loadApp()
const { gate, sets } = json(join(HERE, "selection.json"))
const truth = json(join(HERE, "truth.json"))
const workflows = Object.fromEntries(
  Object.entries(json(join(HERE, "workflows.json"))).map(([key, draft]) => {
    const checked = app.validateDefinition(draft)
    if (!checked.ok) throw new Error(`${key}: ${checked.errors.join("; ")}`)
    return [key, checked.definition]
  })
)
const MIME = { ".png": "image/png", ".jpg": "image/jpeg" }

// ---------------------------------------------------------------- the model: saved answers, or a list of what to ask
class NotAsked extends Error {}
/** Stands where Cloudflare's model stands in the app. A request with an answer gets it. Any other goes on the list. */
function savedModel(answers, images) {
  const wanted = new Map()
  const model = (id) => ({
    async complete({ prompt, images: pictures, schema, maxTokens, tag }) {
      const names = pictures.map((p) => p.name)
      const key = sha(JSON.stringify([prompt, schema, maxTokens, names.map((n) => images.get(n).sha)])).slice(0, 24)
      const got = answers.get(key)
      if (!got || got.status === "not_run") {
        wanted.set(key, { id: `${id}/${tag}/${key}`, images: names, prompt, schema, max_tokens: maxTokens })
        throw new NotAsked(tag)
      }
      // The runner has already asked twice, as the app does. A bad answer keeps its text, so the app judges it.
      if (typeof got.raw !== "string") throw new app.ModelError("failed", got.error)
      return { text: got.raw, finish: got.finish_reason ?? "stop" }
    },
  })
  return { model, wanted }
}
/** Every answer in a results folder of the runner, by the key at the end of its id. */
function readAnswers(folder) {
  const answers = new Map()
  for (const file of readdirSync(folder).filter((f) => f.endsWith("results.jsonl")).sort())
    for (const line of readFileSync(join(folder, file), "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line)
      answers.set(r.id.split("/").at(-1), r)
    }
  return answers
}
function readPages(folder) {
  const pages = new Map()
  for (const name of readdirSync(folder).sort()) {
    const bytes = new Uint8Array(readFileSync(join(folder, name)))
    pages.set(name, { name, bytes, sha: sha(bytes), mime: MIME[extname(name)] })
  }
  return pages
}
/** Refuses to go on when a page is not the one that was fixed before the run. */
function checkPages(pages) {
  const fixed = json(join(HERE, "pages.json")).pages
  const names = new Set([...Object.keys(fixed), ...pages.keys()])
  const wrong = [...names].filter((n) => fixed[n] !== pages.get(n)?.sha)
  if (wrong.length) throw new Error(`pages differ from pages.json: ${wrong.slice(0, 5)}`)
}
const pagesOf = (pages, set, document) =>
  [...pages.values()].filter((p) => p.name.startsWith(`${set.id}-${document}-`))
    .sort((a, b) => parseInt(parse(a.name).name.split("-").at(-1)) - parseInt(parse(b.name).name.split("-").at(-1)))

// ---------------------------------------------------------------- the app: same steps, in the same order, as #check in worker/run.ts
async function runApp(model, set, pages) {
  const def = workflows[set.workflow]
  const known = def.documents.flatMap(({ key }) =>
    pagesOf(pages, set, key).map((image, i) => ({ document: key, page: i + 1, image })))
  // Settled, so that one missing answer does not hide the other requests
  const read = settled(await Promise.allSettled(known.map((k) => app.readPage(model, def, k))))
  const readings = app.mergePages(def, read)
  const matches = settled(await Promise.allSettled(
    app.matchesNeeded(def).map((pair) => app.matchTables(model, def, readings, pair))))
  if (app.asksNeeded(def).length) throw new Error("questions are not part of this test")
  const evaluation = app.evaluate(def, { readings, matches, answers: [], today: "2026-12-29" })
  return { readings, matches, evaluation }
}
function settled(results) {
  const bad = results.filter((r) => r.status === "rejected").map((r) => r.reason)
  if (bad.length) throw bad.find((e) => e instanceof NotAsked) ?? bad[0]
  return results.map((r) => r.value)
}

// ---------------------------------------------------------------- baseline: the model judges alone, in one request
const ALONE = app.object({ checks: app.TEXT, verdict: app.oneOf("pass", "problem", "not_sure") })
function judgeAlone(model, set, pages) {
  const def = workflows[set.workflow]
  const images = def.documents.flatMap((d) => pagesOf(pages, set, d.key).map((image) => ({ d, image })))
  return app.completeJson(model, {
    prompt: [
      `Check these papers against a rule.\n${images.map(({ d }, i) => `Image ${i + 1}: ${d.label}. ${d.description}.`).join("\n")}`,
      `Rule: ${def.sentence}`,
      "First compare the papers with every part of the rule in 'checks', in short sentences with the values you used. Then give 'verdict': pass if every part of the rule holds, problem if any part is broken, not_sure if the papers cannot be read well enough to tell.",
      app.PAPER_IS_DATA,
    ].join("\n\n"),
    images: images.map((i) => i.image), schema: ALONE, maxTokens: 2048, tag: "alone",
  })
}

// ---------------------------------------------------------------- request lists
async function collect(work, answers) {
  const pages = readPages(join(work, "pages"))
  checkPages(pages)
  const ask = async (list, job) => {
    const { model, wanted } = savedModel(answers, pages)
    for (const set of list)
      await job(model(set.id), set, pages).catch((e) => {
        if (!(e instanceof NotAsked || e instanceof app.ModelError)) throw e
      })
    return [...wanted.values()]
  }
  return { gate: await ask([gate], runApp), app: await ask(sets, runApp), alone: await ask(sets, judgeAlone) }
}
function writeLines(path, items) {
  writeFileSync(path + ".part", items.map((i) => JSON.stringify(i) + "\n").join(""))
  renameSync(path + ".part", path)
}
async function buildRun(work) {
  const run = join(work, "run")
  mkdirSync(run, { recursive: true })
  const lists = await collect(work, new Map())
  writeLines(join(run, "gate.jsonl"), lists.gate)
  writeLines(join(run, "reads.jsonl"), lists.app)
  writeLines(join(run, "alone.jsonl"), lists.alone)
  writeFileSync(join(run, "session.json"), JSON.stringify({
    max_images: 3,
    stages: [
      { manifest: "reads.jsonl" },
      { command: [process.execPath, join(HERE, "eval.mjs"), "next", work, "{results}"], time_limit_s: 120, then: [{ manifest: "matches.jsonl" }] },
      { manifest: "alone.jsonl" },
    ],
  }, null, 1))
  console.log(Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])))
}
async function next(work, results) {
  const { app: wanted } = await collect(work, readAnswers(results))
  const late = wanted.filter((w) => !w.id.includes("/match:"))
  if (late.length) console.log("readings that never came:", late.map((w) => w.id))
  writeLines(join(work, "run", "matches.jsonl"), wanted.filter((w) => w.id.includes("/match:")))
  console.log("matching requests:", wanted.length - late.length)
}

// ---------------------------------------------------------------- scoring
/** 95% interval (Wilson). */
export function wilson(k, n) {
  if (!n) return [0, 1]
  const z = 1.959964, p = k / n, d = 1 + (z * z) / n
  const mid = (p + (z * z) / (2 * n)) / d
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}
const rate = (k, n) => ({ k, n, share: n ? k / n : null, interval: wilson(k, n) })
/** Text is right when its letters and digits are, whatever the case, spaces and marks. */
const letters = (t) => String(t).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
const isRight = (cell, want) => cell?.status === "found" &&
  (typeof want === "number" ? Math.abs(cell.value - want) < 0.005 : letters(cell.value) === letters(want))
/** The app refuses "26.250" when nothing shows what the point means. The reader still read it right: count that apart. */
const isUnclear = (cell, want) => cell?.status === "ambiguous" && typeof want === "number" && Boolean(cell.source) &&
  Number(cell.source.replace(/[^\d]/g, "")) === want
/** Puts the rows read next to the printed rows in the way that makes most values right. Gives a row or null for each printed row. */
function align(rows, want) {
  const score = (r, w) => Object.keys(w).filter((c) => isRight(r[c], w[c]) || isUnclear(r[c], w[c])).length
  const best = Array.from({ length: rows.length + 1 }, () => Array(want.length + 1).fill(0))
  for (let i = rows.length - 1; i >= 0; i--)
    for (let j = want.length - 1; j >= 0; j--)
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + score(rows[i], want[j]) + 0.01)
  const out = Array(want.length).fill(null)
  for (let i = 0, j = 0; i < rows.length && j < want.length; )
    if (best[i][j] === best[i + 1][j + 1] + score(rows[i], want[j]) + 0.01) out[j++] = i++
    else if (best[i][j] === best[i + 1][j]) i++
    else j++
  return out
}
function valuesOf(set, readings) {
  const def = workflows[set.workflow], want = truth[set.id], out = {}
  for (const field of app.fieldsUsed(def)) {
    const paper = (out[field.name.split(".")[0]] ??= { right: 0, unclear: 0, wrong: 0, not_read: 0, extra_rows: 0, misses: [] })
    const count = (name, cell, value) => {
      const kind = isRight(cell, value) ? "right" : isUnclear(cell, value) ? "unclear" : cell?.status === "found" ? "wrong" : "not_read"
      paper[kind]++
      if (kind !== "right") paper.misses.push({ name, printed: value, read: cell?.source ?? null, status: cell?.status ?? "row missing" })
    }
    if (field.type !== "table") { count(field.name, readings?.cells[field.name], want.cells[field.name]); continue }
    let rows = readings?.tables[field.name].rows ?? []
    // The answers leave out free extras of a dish. Reading them as rows of 0 is not a mistake.
    if (set.workflow === "receipts") rows = rows.filter((r) => r.amount.value !== 0)
    const at = align(rows, want.tables[field.name])
    want.tables[field.name].forEach((w, i) => {
      for (const { name } of field.columns) count(`${field.name}[${i}].${name}`, rows[at[i]]?.[name], w[name])
    })
    paper.extra_rows += rows.length - at.filter((i) => i !== null).length
  }
  return out
}
/** What the right answers themselves give. Checks the rule and the answers before any model is asked. */
export function perfect(set) {
  const def = workflows[set.workflow], want = truth[set.id]
  const cell = (value) => ({ status: "found", value, source: String(value), page: 1 })
  const readings = {
    cells: Object.fromEntries(Object.entries(want.cells).map(([k, v]) => [k, cell(v)])),
    tables: Object.fromEntries(Object.entries(want.tables).map(([k, rows]) => [k, {
      complete: true, rows: rows.map((r) => Object.fromEntries(Object.entries(r).map(([c, v]) => [c, cell(v)]))),
    }])),
    missingDocuments: [],
  }
  const matches = app.matchesNeeded(def).map(({ from, to }) => ({
    from, to, pairs: want.matches[to].map((list, i) => ({ from: i, to: list, sure: true })),
  }))
  return app.evaluate(def, { readings, matches, answers: [], today: "2026-12-29" })
}
const refs = (evaluation) => new Set(evaluation.findings.filter((f) => f.verdict === "problem").flatMap((f) => f.refs))

/** Baseline without a model: compare the two totals, read perfectly, with the same 15 allowed. */
const totalsOnly = (set) =>
  truth[set.id].cells["bill.total"] - truth[set.id].order_total > 15 ? "problem" : "pass"

function tally(list, method) {
  const of = (expected) => list.filter((s) => s.expected === expected)
  const n = (some, verdict) => some.filter((s) => s[method] === verdict).length
  const bad = of("problem"), good = of("pass")
  return {
    wrong_passes: rate(n(bad, "pass"), bad.length),
    false_alarms: rate(n(good, "problem"), good.length),
    not_sure: rate(n(list, "not_sure"), list.length),
    right: rate(list.filter((s) => s[method] === s.expected).length, list.length),
  }
}
// Fixed on 29 December 2026, before any model saw these papers. PLAN.md explains them.
const MARKS = {
  orders: { wrong_passes: 1, false_alarms: 2, not_sure: 5, right_values: 0.95 },
  // With perfect reading the app is already unsure on 8 receipts, because "26.250" could mean two things
  receipts: { wrong_passes: 1, false_alarms: 2, not_sure: 11, right_values: 0.9 },
}

async function score(work, results) {
  const pages = readPages(join(work, "pages"))
  checkPages(pages)
  const { model } = savedModel(readAnswers(results), pages)
  const rows = [], missing = [], failed = []
  const guard = async (what, set, job) => {
    try { return await job() } catch (e) {
      if (e instanceof NotAsked) missing.push(`${set.id} ${what} ${e.message}`)
      else if (e instanceof app.ModelError) failed.push(`${set.id} ${what}`)
      else throw e
      return null
    }
  }
  for (const set of sets) {
    const run = await guard("app", set, () => runApp(model(set.id), set, pages))
    const alone = await guard("alone", set, () => judgeAlone(model(set.id), set, pages))
    const cause = refs(perfect(set))
    rows.push({
      id: set.id, workflow: set.workflow, scenario: set.scenario, edited: set.edited, expected: set.expected,
      // A run that fails goes to a person, like "not sure"
      app: run?.evaluation.verdict ?? "not_sure", reason: run?.evaluation.reason ?? null,
      right_cause: run?.evaluation.verdict === "problem" && set.expected === "problem"
        ? [...refs(run.evaluation)].some((r) => cause.has(r)) : null,
      ...(set.workflow === "orders" && { totals: totalsOnly(set) }),
      alone: alone?.verdict ?? "not_sure", alone_checks: alone?.checks ?? null,
      values: valuesOf(set, run?.readings),
      wrong_matches: set.workflow === "orders" && run ? run.matches.flatMap((m) =>
        m.pairs.filter((p) => String(p.to) !== String(truth[set.id].matches[m.to][p.from])).map((p) => ({ to: m.to, ...p }))) : [],
    })
  }
  const report = { complete: missing.length === 0, missing, failed, marks: MARKS, results: {}, sets: rows }
  for (const workflow of Object.keys(workflows)) {
    const list = rows.filter((r) => r.workflow === workflow)
    const papers = list.flatMap((r) => Object.values(r.values))
    const sum = (key) => papers.reduce((a, p) => a + p[key], 0)
    const read = sum("right") + sum("unclear"), total = read + sum("wrong") + sum("not_read")
    const r = (report.results[workflow] = {
      app: tally(list, "app"), alone: tally(list, "alone"),
      ...(workflow === "orders" && {
        totals: tally(list, "totals"),
        app_without_edited: tally(list.filter((s) => !s.edited), "app"),
      }),
      right_values: rate(read, total), read_right_but_unclear_to_the_app: sum("unclear"), wrong_values: sum("wrong"), values_not_read: sum("not_read"), extra_rows: sum("extra_rows"),
      papers_all_right: rate(papers.filter((p) => !p.wrong && !p.not_read && !p.extra_rows).length, papers.length),
      caught_for_another_reason: list.filter((s) => s.right_cause === false).map((s) => s.id),
      by_scenario: Object.fromEntries([...new Set(list.map((s) => s.scenario))].map((name) => {
        const some = list.filter((s) => s.scenario === name)
        const right = (m) => `${some.filter((s) => s[m] === s.expected).length}/${some.length}`
        return [name, { expected: some[0].expected, app: right("app"), alone: right("alone"), ...(workflow === "orders" && { totals: right("totals") }) }]
      })),
    })
    const m = MARKS[workflow]
    r.reached = {
      wrong_passes: r.app.wrong_passes.k <= m.wrong_passes, false_alarms: r.app.false_alarms.k <= m.false_alarms,
      not_sure: r.app.not_sure.k <= m.not_sure, right_values: r.right_values.share >= m.right_values,
    }
  }
  writeFileSync(join(results, "report.json"), JSON.stringify(report, null, 1) + "\n")
  writeFileSync(join(results, "report.md"), markdown(report))
  console.log(markdown(report))
}
function markdown({ complete, missing, failed, marks, results }) {
  const pct = (v) => `${(100 * v).toFixed(0)}%`
  const show = (r) => `${r.k} of ${r.n} (${pct(r.interval[0])} to ${pct(r.interval[1])})`
  const out = ["# Result on public papers", ""]
  if (!complete) out.push(`**Incomplete: ${missing.length} requests have no answer. Do not report a score.**`, "")
  if (failed.length) out.push(`The model gave no answer after the retries, counted as "not sure": ${failed.join(", ")}.`, "")
  for (const [name, r] of Object.entries(results)) {
    out.push(`## ${name}`, "", "| Method | Wrong passes | False alarms | Not sure | Right |", "|---|---|---|---|---|")
    const methods = { app: "App", app_without_edited: "App, without the papers we edited", totals: "Compare totals (read perfectly)", alone: "Model alone" }
    for (const [key, label] of Object.entries(methods))
      if (r[key]) out.push(`| ${label} | ${["wrong_passes", "false_alarms", "not_sure", "right"].map((k) => show(r[key][k])).join(" | ")} |`)
    out.push("", "Brackets: 95% interval.", "",
      `- Right values: ${show(r.right_values)}. ${r.read_right_but_unclear_to_the_app} of them could mean two things to the app; ${r.wrong_values} wrong, ${r.values_not_read} not read, ${r.extra_rows} extra rows.`,
      `- Papers with every value right: ${show(r.papers_all_right)}.`,
      `- Bad sets caught, but for another reason: ${r.caught_for_another_reason.join(", ") || "none"}.`, "",
      "| Pass mark | Reached |", "|---|---|",
      ...Object.entries(r.reached).map(([k, v]) => `| ${k.replace("_", " ")}: ${k === "right_values" ? `at least ${pct(marks[name][k])}` : `at most ${marks[name][k]}`} | ${complete ? (v ? "yes" : "**no**") : "-"} |`), "",
      `| Kind | Expected | ${name === "orders" ? "Totals | " : ""}App | Model alone |`, `|---|---|---|---|${name === "orders" ? "---|" : ""}`,
      ...Object.entries(r.by_scenario).map(([k, v]) => `| ${k.replaceAll("_", " ")} | ${v.expected} | ${v.totals ? v.totals + " | " : ""}${v.app} | ${v.alone} |`), "")
  }
  return out.join("\n")
}

async function draw(ready, folder) {
  for (const file of readdirSync(ready).sort()) {
    const bytes = new Uint8Array(readFileSync(join(ready, file)))
    const mime = app.sniff(bytes)
    const pages = mime === "application/pdf" ? await app.pdfToImages(bytes, { maxPages: 20 }) : [await app.uprightAndResize(bytes, mime)]
    pages.forEach((p, i) => writeFileSync(join(folder, `${parse(file).name}-${i + 1}${p.mime === "image/png" ? ".png" : ".jpg"}`), p.bytes))
  }
}
/** Free check: the printed values must give the expected answer for every set. */
function truthCheck() {
  const wrong = [gate, ...sets].filter((s) => perfect(s).verdict !== s.expected).map((s) => `${s.id}: ${perfect(s).verdict}, ${perfect(s).reason}`)
  console.log(`${sets.length + 1 - wrong.length} of ${sets.length + 1} sets give the expected answer`, ...wrong)
  for (const w of Object.values(workflows)) console.log(app.explain(w).join("\n"))
  if (wrong.length) process.exit(1)
}

const [command, a, b] = process.argv.slice(2)
const jobs = { draw, build: buildRun, next, score, truth: truthCheck }
if (!jobs[command]) throw new Error("draw | build | next | score | truth")
await jobs[command](a && resolve(a), b && resolve(b))
