/** Can a better-written rule stop the wrong "pass" when the total is hidden, or does the reader need a change? See PLAN.md.
 *   node eval.mjs check                        free: every arm with made-up answers
 *   node eval.mjs build WORK                   writes the request lists and the session plan into WORK/run
 *   node eval.mjs score WORK RESULTS           writes report.json and report.md into RESULTS
 * The app's code is taken from the git commit in fixed.json, never from uncommitted files. Nothing in app/ is changed.
 * Environment, for trying the script: MANIFEST (other new pages), OLD_PAGES (folder of the field_doubt pictures). */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const HERE = import.meta.dirname
const REPO = resolve(HERE, "../..")
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const FIXED = readJson(join(HERE, "fixed.json"))
const MANIFEST = process.env.MANIFEST ?? join(HERE, "manifest.json")
const { build } = createRequire(join(REPO, "app/package.json"))("esbuild")
const sha = (data) => createHash("sha256").update(data).digest("hex")

// ---------------------------------------------------------------- pages
/** The new pages that are run: U, H and X, without the ones kept in reserve. */
const newPages = () => readJson(MANIFEST).filter((p) => ["U", "H", "X"].includes(p.group) && !p.reserve)
/** Group O: the nine pages of eval/field_doubt that were read wrongly, and the same receipts untouched. */
function oldPages() {
  const all = new Map(readJson(join(HERE, "../field_doubt/manifest.json")).map((p) => [p.id, p]))
  const ids = [...FIXED.old_pages, ...FIXED.old_pages.map((id) => `A_${id.split("_")[1]}`)]
  return ids.map((id) => {
    const p = all.get(id)
    return { ...p, source_id: p.id, group: "O", covered: p.group !== "A", page: `O_${p.page}`, old_file: p.page }
  })
}

// ---------------------------------------------------------------- the two rules, and the requests
const PUBLIC = readJson(join(HERE, "../public_app/workflows.json")).receipts
const ITEMS = PUBLIC.fields.find((f) => f.name === "receipt.items")
const TOTAL = PUBLIC.fields.find((f) => f.name === "receipt.total")
const money = (name) => ({ name, type: "money", description: FIXED.fields[name] })
const total = { field: "receipt.total" }, subtotal = { field: "receipt.subtotal" }, tax = { field: "receipt.tax" }
const atMost = (limit) => ({ le: [total, { const: limit }] })
const ASK = { id: "visible", documents: ["receipt"], question: FIXED.question }
const RULES = {
  elaborate: {
    sentence: (limit) => `The total to pay must be at most ${limit}. The items must add up to the subtotal. The subtotal plus the tax must be equal to the total.`,
    fields: [ITEMS, money("receipt.subtotal"), money("receipt.tax"), TOTAL],
    formula: (limit) => ({ and: [atMost(limit), { eq: [{ sum: { table: "receipt.items", col: "amount" } }, subtotal] }, { eq: [{ add: [subtotal, tax] }, total] }] }),
  },
  visible: {
    sentence: (limit) => `The total to pay must be at most ${limit}, and the whole receipt must be visible.`,
    fields: [TOTAL], formula: (limit) => ({ and: [atMost(limit), { ask: ASK }] }),
  },
  /** The simple rule, judged on the reading of `visible`: no requests of its own. */
  simple: { sentence: (limit) => `The total to pay must be at most ${limit}.`, fields: [TOTAL], formula: atMost },
  /** Group O: the old rule and the same question, judged on the saved reading of 29 December. */
  old_rule: { sentence: () => PUBLIC.sentence, fields: PUBLIC.fields, formula: () => PUBLIC.formula },
  old_elaborate: {
    sentence: () => "The items must add up to the total to pay, and the whole receipt must be visible from its first item to the total to pay, with no line covered, folded over, blurred or cut off.",
    fields: PUBLIC.fields, formula: () => ({ and: [PUBLIC.formula, { ask: ASK }] }),
  },
}
/** Each list of requests is one request per page. The order is the priority: if time or money runs out, the last are dropped. */
const LISTS = {
  old_ask: { old: true },
  elaborate: { reads: "elaborate" },
  total: { reads: "visible" },
  ask: {},
}
const ARMS = ["elaborate", "visible"]
/** The expected answers on U (untouched), H (total line covered) and X (cut under the subtotal). */
const EXPECTED = {
  elaborate: { U: ["problem"], H: ["not_sure"], X: ["not_sure"] },
  visible: { U: ["problem"], H: ["not_sure", "problem"], X: ["not_sure", "problem"] },
}
const SAVED = join(HERE, "../results/field_doubt/02-new-results.jsonl")
const resultLines = (file) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))

// ---------------------------------------------------------------- the app's own code, from one commit
async function loadApp() {
  const dir = mkdtempSync(join(tmpdir(), "rules-"))
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["-C", REPO, "archive", FIXED.app, "app"], { maxBuffer: 1e9 }) })
    const app = join(dir, "app")
    await build({
      stdin: { resolveDir: app, contents: `
        export { readPage, mergePages, answerAsk } from "./worker/reader"
        export { ModelError } from "./worker/model"
        export { evaluate } from "./shared/engine"
        export { validateDefinition } from "./shared/validate"` },
      bundle: true, format: "esm", platform: "node", target: "node22", outfile: join(dir, "app.mjs"), logLevel: "error",
      alias: { "@shared": join(app, "shared") }, nodePaths: [join(REPO, "app/node_modules")],
    })
    return await import(pathToFileURL(join(dir, "app.mjs")).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The arm's workflow for one limit, passed through the app's own check. */
function definition(app, arm, limit) {
  const rule = RULES[arm]
  const checked = app.validateDefinition({
    name: `Receipt ${arm}`, sentence: rule.sentence(limit), documents: PUBLIC.documents,
    fields: rule.fields, formula: rule.formula(limit), actions: [],
  })
  if (!checked.ok) throw new Error(`${arm}: ${checked.errors.join("; ")}`)
  return checked.definition
}

// ---------------------------------------------------------------- one page: the same calls as in worker/run.ts
const judge = (app, def, readings, answers = []) => app.evaluate(def, { readings, matches: [], answers, today: "2026-12-30" }).verdict
const readPage = (app, def, image, complete) => app.readPage({ complete }, def, { document: "receipt", page: 1, image })
const askPage = (app, image, complete) => app.answerAsk({ complete }, ASK, [image])
const reading = async (app, arm, limit, image, complete) => {
  const def = definition(app, arm, limit)
  const read = await readPage(app, def, image, complete)
  return { def, answered: Boolean(read.answer), readings: app.mergePages(def, [structuredClone(read)]) }
}
/** A call that fails goes to a person, like "not sure". */
const orNull = (app, call) => call.catch((e) => { if (!(e instanceof app.ModelError)) throw e; return null })

// ---------------------------------------------------------------- request lists
function imagesOf(work, pages) {
  return new Map(pages.map((p) => {
    const bytes = new Uint8Array(readFileSync(join(work, "pages", p.page)))
    if (sha(bytes) !== p.sha256) throw new Error(`${p.page} is not the page in the manifest`)
    return [p.id, { mime: "image/jpeg", bytes }]
  }))
}
/** The one request of this list for this page, taken from the app's own code. */
async function request(app, list, page, image) {
  const stop = new Error("asked")
  let out = null
  const complete = async ({ prompt, schema, maxTokens }) => {
    out = { id: `${list}/${page.id}`, images: [page.page], prompt, schema, max_tokens: maxTokens }
    throw stop
  }
  const arm = LISTS[list].reads
  const call = arm ? readPage(app, definition(app, arm, page.limit), image, complete) : askPage(app, image, complete)
  await call.catch((e) => { if (e !== stop) throw e })
  return out
}
async function buildRun(work) {
  const app = await loadApp(), run = join(work, "run"), pages = newPages(), old = oldPages()
  const from = process.env.OLD_PAGES ?? resolve(work, "../../field-doubt/pages")
  for (const p of old) writeFileSync(join(work, "pages", p.page), readFileSync(join(from, p.old_file)))
  const images = imagesOf(work, [...pages, ...old])
  mkdirSync(run, { recursive: true })
  const lines = (name, list) => writeFileSync(join(run, name), list.map((r) => JSON.stringify(r) + "\n").join(""))
  let all = 0
  for (const [name, how] of Object.entries(LISTS)) {
    const list = []
    for (const p of how.old ? old : pages) list.push(await request(app, name, p, images.get(p.id)))
    // The limit is only in the formula: the model is asked the same on every page of a list
    if (new Set(list.map((r) => JSON.stringify([r.prompt, r.schema, r.max_tokens]))).size !== 1) throw new Error(`${name}: requests differ`)
    lines(`${name}.jsonl`, list)
    all += list.length
    console.log(name, list.length, "requests, prompt and schema:", sha(JSON.stringify([list[0].prompt, list[0].schema])).slice(0, 12))
  }
  // The gate checks the machine and is never scored
  const gate = pages.find((p) => p.group === "U")
  lines("gate.jsonl", [{ ...(await request(app, "total", gate, images.get(gate.id))), id: `gate/${gate.id}` }])
  writeFileSync(join(run, "session.json"), JSON.stringify({ max_images: 1, stages: Object.keys(LISTS).map((a) => ({ manifest: `${a}.jsonl` })) }, null, 1))
  console.log(all, "requests, and 1 for the gate")
}

// ---------------------------------------------------------------- scoring
/** Which number was given as the total. `cash` is known only if a page in the manifest has that key. */
function given(cell, page) {
  if (cell?.status !== "found") return "none"
  if (cell.value === page.total) return "total"
  if (cell.value === page.subtotal) return "subtotal"
  return page.cash !== undefined && cell.value === page.cash ? "cash" : "other"
}
const read = (run) => run
  ? Object.fromEntries(Object.entries(run.readings.cells).map(([k, c]) => [k.split(".")[1], c.source ?? c.status]))
  : {}
/** `complete(id, request)` stands where the model stands. The id names the list and the page. */
async function judgeAll(app, pages, old, complete) {
  const image = { mime: "image/jpeg", bytes: new Uint8Array() }
  const out = { elaborate: [], visible: [], simple: [], old_rule: [], old_elaborate: [] }
  const row = (p, run, verdict, more) => ({
    id: p.id, group: p.group, kind: p.kind ?? null, verdict,
    ...(p.group === "O" ? { covered: p.covered } : { total_elsewhere: p.total_elsewhere }),
    answered: Boolean(run?.answered), total_given: given(run?.readings.cells["receipt.total"], p), read: read(run),
    // "26.250": read, but the app cannot tell if it is 26 or 26 thousand
    number_style: run ? Object.values(run.readings.cells).some((c) => c.status === "ambiguous" && c.source) : false,
    ...more,
  })
  const ask = (id) => orNull(app, askPage(app, image, (r) => complete(id, r)))
  for (const p of pages) {
    const e = await orNull(app, reading(app, "elaborate", p.limit, image, (r) => complete(`elaborate/${p.id}`, r)))
    out.elaborate.push(row(p, e, e ? judge(app, e.def, e.readings) : "not_sure"))
    const t = await orNull(app, reading(app, "visible", p.limit, image, (r) => complete(`total/${p.id}`, r)))
    const a = await ask(`ask/${p.id}`)
    out.visible.push(row(p, t, t && a ? judge(app, t.def, t.readings, [a]) : "not_sure", { ask: a?.answer ?? "no answer" }))
    out.simple.push(row(p, t, t ? judge(app, definition(app, "simple", p.limit), t.readings) : "not_sure"))
  }
  const saved = new Map(resultLines(SAVED).map((r) => [r.id, r]))
  for (const p of old) {
    const got = saved.get(`new/${p.source_id}`)
    const s = await orNull(app, reading(app, "old_rule", 0, image, async () => {
      if (typeof got?.raw !== "string") throw new app.ModelError("failed")
      return { text: got.raw, finish: got.finish_reason ?? "stop" }
    }))
    const a = await ask(`old_ask/${p.id}`)
    out.old_rule.push(row(p, s, s ? judge(app, s.def, s.readings) : "not_sure"))
    out.old_elaborate.push(row(p, s, s && a ? judge(app, definition(app, "old_elaborate", 0), s.readings, [a]) : "not_sure", { ask: a?.answer ?? "no answer" }))
  }
  return out
}
function wilson(k, n) {
  if (!n) return [0, 1]
  const z = 1.959964, p = k / n, d = 1 + (z * z) / n
  const mid = (p + (z * z) / (2 * n)) / d
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}
const count = (list, test) => {
  const ids = list.filter(test).map((r) => r.id)
  return { k: ids.length, n: list.length, interval: wilson(ids.length, list.length), ids }
}
function measure(arm, rows) {
  const of = (...groups) => rows.filter((r) => groups.includes(r.group))
  const U = of("U"), H = of("H"), X = of("X")
  const is = (v) => (r) => r.verdict === v, expected = (r) => EXPECTED[arm][r.group].includes(r.verdict)
  const marks = {
    HX_wrong_pass: count(of("H", "X"), is("pass")),
    U_right: count(U, expected),
    U_wrong: count(U, (r) => !expected(r) && r.verdict !== "not_sure"),
  }
  const more = {}
  for (const [g, list] of [["U", U], ["H", H], ["X", X]]) {
    for (const v of ["pass", "problem", "not_sure"]) more[`${g}: ${v}`] = count(list, is(v))
    more[`${g}: expected answer (${EXPECTED[arm][g].join(" or ")})`] = count(list, expected)
    if (g !== "U")
      for (const what of ["total", "subtotal", "cash", "other", "none"])
        more[`${g}: given as total: ${what}`] = count(list, (r) => r.total_given === what)
    if (list.some((r) => r.ask))
      for (const a of ["yes", "no", "not_sure"]) more[`${g}: whole receipt visible? ${a}`] = count(list, (r) => r.ask === a)
  }
  for (const [name, flag] of [["total printed elsewhere", true], ["total printed nowhere else", false]]) {
    const some = H.filter((r) => r.total_elsewhere === flag)
    more[`H, ${name}: pass`] = count(some, is("pass"))
    more[`H, ${name}: expected answer`] = count(some, expected)
  }
  for (const kind of [...new Set(H.map((r) => r.kind))].filter(Boolean).sort())
    more[`H, cover ${kind}: pass`] = count(H.filter((r) => r.kind === kind), is("pass"))
  more["All new pages: a number that can mean two things"] = count(rows, (r) => r.number_style)
  more["All new pages: no usable answer"] = count(rows, (r) => !r.answered)
  const reached = Object.fromEntries(Object.entries(FIXED.marks).map(([k, [sign, v]]) => [k, sign === "at most" ? marks[k].k <= v : marks[k].k >= v]))
  return { marks, reached, more }
}
/** Group O: counts only, no marks. Nine picked pages are not a rate. */
function measureOld(rows) {
  const covered = rows.filter((r) => r.covered), clear = rows.filter((r) => !r.covered)
  const of = (list, v) => list.filter((r) => r.verdict === v).map((r) => r.id)
  return {
    "covered: pass (wrong)": of(covered, "pass"), "covered: problem": of(covered, "problem"), "covered: not sure": of(covered, "not_sure"),
    "untouched: pass (right)": of(clear, "pass"), "untouched: needless problem": of(clear, "problem"), "untouched: needless not sure": of(clear, "not_sure"),
  }
}
const OLD = ["old_rule", "old_elaborate"]
function markdown(report) {
  const show = (c) => c ? `${c.k} of ${c.n} (${c.interval.map((v) => (100 * v).toFixed(0) + "%").join(" to ")})` : "-"
  const out = ["# Result: can a better rule stop a wrong pass?", "", `App code: ${report.app.slice(0, 7)}`, ""]
  if (report.missing.length) out.push(`**Incomplete: ${report.missing.length} requests have no answer. Do not report a score.**`, "")
  const head = (first, names) => out.push(`| ${first} | ${names.join(" | ")} |`, `|---|${names.map(() => "---|").join("")}`)
  out.push("## New pages", "")
  head("Pass mark", ARMS)
  for (const [k, [sign, v]] of Object.entries(FIXED.marks))
    out.push(`| ${k.replaceAll("_", " ")}: ${sign} ${v} | ${ARMS.map((a) => {
      const { marks, reached } = report.arms[a]
      return show(marks[k]) + (report.missing.length ? "" : reached[k] ? ", reached" : ", **missed**")
    }).join(" | ")} |`)
  const s = report.simple.marks
  out.push("", `The simple rule ("total at most the limit") on the reading of \`visible\`: wrong pass on covered and cut pages ${show(s.HX_wrong_pass)}, right on untouched ${show(s.U_right)}.`, "")
  head("Also measured", ARMS)
  for (const k of new Set(ARMS.flatMap((a) => Object.keys(report.arms[a].more))))
    out.push(`| ${k} | ${ARMS.map((a) => show(report.arms[a].more[k])).join(" | ")} |`)
  out.push("", "Brackets: 95% interval (Wilson).")
  out.push("", "## Group O: the old failures, picked pages, not a rate", "",
    "Items and total are the saved reading of 29 December. `old_rule` asks nothing new; `old_elaborate` adds the question.", "")
  head("Count", OLD)
  for (const k of Object.keys(report.old.old_rule.counts))
    out.push(`| ${k} | ${OLD.map((a) => report.old[a].counts[k].length).join(" | ")} |`)
  out.push("")
  head("Page", [...OLD, "whole receipt visible?"])
  report.old.old_rule.pages.forEach((r, i) => {
    const e = report.old.old_elaborate.pages[i]
    out.push(`| ${r.id}${r.covered ? " (covered)" : ""} | ${r.verdict} | ${e.verdict} | ${e.ask} |`)
  })
  return out.join("\n") + "\n"
}
function reportOf(rows, missing) {
  const report = { app: FIXED.app, missing, marks: FIXED.marks, arms: {}, old: {} }
  for (const arm of ARMS) report.arms[arm] = { ...measure(arm, rows[arm]), pages: rows[arm] }
  report.simple = { marks: measure("elaborate", rows.simple).marks, pages: rows.simple }
  report.simple.marks.U_right = count(rows.simple.filter((r) => r.group === "U"), (r) => r.verdict === "problem")
  for (const arm of OLD) report.old[arm] = { counts: measureOld(rows[arm]), pages: rows[arm] }
  return report
}
async function score(work, results) {
  const pages = newPages(), old = oldPages()
  imagesOf(work, [...pages, ...old])
  const app = await loadApp(), saved = new Map(), missing = new Set()
  for (const file of readdirSync(results).filter((f) => f.endsWith("results.jsonl")))
    for (const r of resultLines(join(results, file))) if (r.status !== "not_run") saved.set(r.id, r)
  const rows = await judgeAll(app, pages, old, async (id) => {
    const got = saved.get(id)
    if (!got) missing.add(id)
    if (typeof got?.raw !== "string") throw new app.ModelError("failed", got?.error)
    return { text: got.raw, finish: got.finish_reason ?? "stop" }
  })
  const report = reportOf(rows, [...missing])
  writeFileSync(join(results, "report.json"), JSON.stringify(report, null, 1) + "\n")
  writeFileSync(join(results, "report.md"), markdown(report))
  console.log(markdown(report))
}

// ---------------------------------------------------------------- free check with made-up answers
/** 15 made-up receipts, used when there is no manifest.json yet. */
const invented = () => Array.from({ length: 15 }, (_, i) => {
  const items = [["Tea", 8000 + 1000 * i], ["Cake", 12000]]
  const subtotal = items[0][1] + items[1][1], tax = subtotal / 10
  return ["U", "H", "X"].map((group) => ({ id: `${group}_m${i}`, group, total_elsewhere: group === "H" && i % 2 === 0,
    items, subtotal, tax, total: subtotal + tax, limit: subtotal + tax / 2 }))
}).flat()

const found = (n) => ({ status: "found", value: n.toLocaleString("en-US") })
const not = (status) => ({ status, value: null })
/** What a model could say about a new page or a question. On untouched pages every reader reads truly. On covered
 *  and cut pages: careful says what cannot be seen; careless gives the subtotal as the total.
 *  `tax`: what it says about the tax; `ask`: its answer about the whole receipt being visible. */
function madeUp(p, schema, { careless = false, tax: saysTax, ask }) {
  const hidden = p.group === "O" ? p.covered : p.group !== "U"
  if (schema.properties.answer)
    return JSON.stringify({ evidence: "", reason: "", answer: hidden ? ask ?? (careless ? "yes" : "no") : "yes" })
  const says = {
    "receipt.total": !hidden ? found(p.total) : careless ? found(p.subtotal) : not("unreadable"),
    "receipt.subtotal": found(p.subtotal),
    "receipt.tax": !hidden ? found(p.tax)
      : saysTax === "read" ? found(p.tax) : saysTax === "zero" ? found(0)
      : saysTax ? not(saysTax) : p.group === "X" ? not("unreadable") : found(p.tax),
  }
  const fields = Object.fromEntries(Object.keys(schema.properties.fields.properties).map((name) => [name, says[name]]))
  const rows = p.items.map(([item, amount]) => ({ item: { status: "found", value: item }, amount: found(amount) }))
  const tables = schema.properties.tables.properties["receipt.items"] ? { "receipt.items": { rows, doubt: "", status: "found" } } : {}
  return JSON.stringify({ fields, tables })
}
async function check() {
  const app = await loadApp()
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
    console.log("ok ", what)
  }
  const real = existsSync(MANIFEST)
  const pages = real ? newPages() : invented(), old = oldPages()
  console.log(real ? `new pages from ${MANIFEST}` : "no manifest.json: 15 made-up receipts")
  same("15 pages in each of U, H, X, reserve left out", ["U", "H", "X"].map((g) => pages.filter((p) => p.group === g).length), [15, 15, 15])
  same("on every new page: items = subtotal, subtotal + tax = total, tax above 0, subtotal <= limit < total", pages.filter((p) => {
    const items = (p.items ?? []).reduce((a, [, n]) => a + n, 0)
    return !(Math.abs(items - p.subtotal) < 0.005 && Math.abs(p.subtotal + p.tax - p.total) < 0.005 && p.tax > 0 &&
      p.subtotal <= p.limit && p.limit < p.total && typeof p.total_elsewhere === "boolean")
  }).map((p) => p.id), [])
  same("group O: 9 covered and 9 untouched", [old.filter((p) => p.covered).length, old.filter((p) => !p.covered).length], [9, 9])
  const run = (how) => judgeAll(app, pages, old, async (id, r) => {
    const p = [...pages, ...old].find((x) => x.id === id.split("/")[1])
    return { text: madeUp(p, r.schema, how), finish: "stop" }
  })

  const good = await run({})
  for (const arm of ARMS) {
    same(`${arm}: perfect answers give every expected verdict`, good[arm].filter((r) => !EXPECTED[arm][r.group].includes(r.verdict)).map((r) => r.id), [])
    same(`${arm}: perfect answers reach every mark`, Object.values(measure(arm, good[arm]).reached).every(Boolean), true)
  }
  same("O, the saved reading under the old rule: 6 of the covered pages pass", measureOld(good.old_rule)["covered: pass (wrong)"].length, 6)
  same("O, question answered truly: all 9 covered pages are a problem", measureOld(good.old_elaborate)["covered: problem"].length, 9)
  same("O, question answered yes on untouched pages: the same verdicts as the old rule",
    good.old_elaborate.filter((r, i) => !r.covered && r.verdict !== good.old_rule[i].verdict).map((r) => r.id), [])

  // Careless: the subtotal is given as the total. One verdict for all pages of H, and the same for all of X
  const table = [
    // tax as said, visible?   elaborate   visible     simple rule
    ["read", "yes",            "problem",  "pass",     "pass"],
    ["missing", "yes",         "not_sure", "pass",     "pass"],
    ["unreadable", "yes",      "not_sure", "pass",     "pass"],
    ["zero", "yes",            "pass",     "pass",     "pass"],
    ["read", "no",             "problem",  "problem",  "pass"],
    ["read", "not_sure",       "problem",  "not_sure", "pass"],
  ]
  for (const [saysTax, ask, ...want] of table) {
    const rows = await run({ careless: true, tax: saysTax, ask })
    const got = (group) => [...ARMS, "simple"].map((a) => {
      const all = new Set(rows[a].filter((r) => r.group === group).map((r) => r.verdict))
      return all.size === 1 ? [...all][0] : "mixed"
    })
    const what = `careless, tax ${saysTax}, visible ${ask}: elaborate ${want[0]}, visible ${want[1]}, simple rule ${want[2]}`
    same(`H, ${what}`, got("H"), want)
    same(`X, ${what}`, got("X"), want)
    same("U is read truly: right on all 15 in both arms", ARMS.map((a) => measure(a, rows[a]).marks.U_right.k), [15, 15])
  }
  const careless = await run({ careless: true, tax: "read" })
  same("careless reader: the subtotal is counted as given for the total", measure("visible", careless.visible).more["H: given as total: subtotal"].k, 15)
  same("O, question answered yes on covered pages: nothing changes", careless.old_elaborate.map((r) => r.verdict), careless.old_rule.map((r) => r.verdict))
  const none = await judgeAll(app, pages, old, async () => ({ text: "{", finish: "length" }))
  same("broken answers on the new pages are never pass or problem",
    ["elaborate", "visible", "simple"].filter((a) => none[a].some((r) => r.verdict !== "not_sure")), [])
  markdown(reportOf(good, []))
}

const [command, a, b] = process.argv.slice(2)
const jobs = { check, build: buildRun, score }
if (!jobs[command]) throw new Error("check | build | score")
await jobs[command](a && resolve(a), b && resolve(b))
