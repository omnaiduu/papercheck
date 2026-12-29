/** The test of the reader that gives each value and each list its own status. See PLAN.md.
 *   node eval.mjs check                        free: the scorer with made-up answers, for both readers
 *   node eval.mjs build WORK                   writes the request lists and the session plan into WORK/run
 *   node eval.mjs score WORK RESULTS           writes report.json and report.md into RESULTS
 * Both readers are taken from git, never from a copy or from uncommitted files. */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const HERE = import.meta.dirname
const REPO = resolve(HERE, "../..")
const { READERS, MARKS } = JSON.parse(readFileSync(join(HERE, "fixed.json"), "utf8"))
const manifest = JSON.parse(readFileSync(join(HERE, "manifest.json"), "utf8"))
const pages = manifest.filter((p) => p.group !== "gate")
const { build } = createRequire(join(REPO, "app/package.json"))("esbuild")
const sha = (data) => createHash("sha256").update(data).digest("hex")

// ---------------------------------------------------------------- the rule: the same as in the public test
const equal = JSON.parse(readFileSync(join(HERE, "../public_app/workflows.json"), "utf8")).receipts
/** Second rule for the same reading: a missed row lowers the sum, so here it gives a wrong "pass". */
const atMost = {
  ...equal, sentence: "The amounts of the items must add up to at most the total to pay.",
  formula: { le: equal.formula.eq },
}

// ---------------------------------------------------------------- the app's own code, from one commit
async function loadApp(commit) {
  const dir = mkdtempSync(join(tmpdir(), "reader-"))
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["-C", REPO, "archive", commit, "app"], { maxBuffer: 1e9 }) })
    const app = join(dir, "app")
    await build({
      stdin: { resolveDir: app, contents: `
        export { readPage, mergePages } from "./worker/reader"
        export { ModelError } from "./worker/model"
        export { evaluate } from "./shared/engine"
        export { validateDefinition } from "./shared/validate"` },
      bundle: true, format: "esm", platform: "node", target: "node22", outfile: join(dir, "app.mjs"), logLevel: "error",
      alias: { "@shared": join(app, "shared") }, nodePaths: [join(REPO, "app/node_modules")],
    })
    const code = await import(pathToFileURL(join(dir, "app.mjs")).href)
    const checked = [equal, atMost].map((w) => {
      const c = code.validateDefinition(w)
      if (!c.ok) throw new Error(c.errors.join("; "))
      return c.definition
    })
    return { ...code, equal: checked[0], atMost: checked[1] }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** One page through the app: the same calls as in worker/run.ts. `complete` stands where the model stands. */
async function runPage(app, image, complete) {
  let raw = null
  const model = { async complete(request) {
    const answer = await complete(request)
    raw = answer.text
    return answer
  } }
  const read = await app.readPage(model, app.equal, { document: "receipt", page: 1, image })
  const readings = app.mergePages(app.equal, [structuredClone(read)])
  const judge = (def) => app.evaluate(def, { readings, matches: [], answers: [], today: "2026-12-29" }).verdict
  return { raw, answer: read.answer, readings, verdict: judge(app.equal), at_most: judge(app.atMost) }
}

// ---------------------------------------------------------------- request lists
function readImages(work) {
  return new Map(manifest.map((p) => {
    const bytes = new Uint8Array(readFileSync(join(work, "pages", p.page)))
    if (sha(bytes) !== p.sha256) throw new Error(`${p.page} is not the page in manifest.json`)
    return [p.id, { mime: "image/jpeg", bytes }]
  }))
}
async function requests(app, reader, list, images) {
  const out = []
  for (const p of list) {
    const stop = new Error("asked")
    await runPage(app, images.get(p.id), async ({ prompt, schema, maxTokens }) => {
      out.push({ id: `${reader}/${p.id}`, images: [p.page], prompt, schema, max_tokens: maxTokens })
      throw stop
    }).catch((e) => { if (e !== stop) throw e })
  }
  return out
}
async function buildRun(work) {
  const images = readImages(work), run = join(work, "run"), gate = []
  mkdirSync(run, { recursive: true })
  const lines = (name, list) => writeFileSync(join(run, name), list.map((r) => JSON.stringify(r) + "\n").join(""))
  for (const [reader, commit] of Object.entries(READERS)) {
    const app = await loadApp(commit)
    gate.push(...(await requests(app, reader, manifest.filter((p) => p.group === "gate"), images)))
    const list = await requests(app, reader, pages, images)
    lines(`${reader}.jsonl`, list)
    console.log(reader, commit, list.length, "requests, prompt and schema:", sha(JSON.stringify([list[0].prompt, list[0].schema])).slice(0, 12))
  }
  lines("gate.jsonl", gate)
  writeFileSync(join(run, "session.json"), JSON.stringify({ max_images: 1, stages: [{ manifest: "new.jsonl" }, { manifest: "old.jsonl" }] }, null, 1))
}

// ---------------------------------------------------------------- scoring
/** What the model itself said about the list. The old reader has only one answer, for the whole page. */
function listOf(answer) {
  if (!answer) return { status: "no answer", doubt: "", rows: 0 }
  const list = answer.tables["receipt.items"]
  return Array.isArray(list)
    ? { status: answer.page_complete === "yes" ? "found" : "unreadable", doubt: answer.page_note, rows: list.length }
    : { status: list.status, doubt: list.doubt, rows: list.rows.length }
}
async function judgeAll(app, complete) {
  const rows = []
  for (const p of pages) {
    const run = await runPage(app, { mime: "image/jpeg", bytes: new Uint8Array() }, (r) => complete(p, r)).catch((e) => {
      if (!(e instanceof app.ModelError)) throw e
      return null
    })
    const table = run?.readings.tables["receipt.items"], total = run?.readings.cells["receipt.total"]
    const cells = run ? [total, ...table.rows.map((r) => r.amount)] : []
    rows.push({
      id: p.id, group: p.group, kind: p.kind ?? null, row: p.row ?? null, rest_adds_up: p.rest_adds_up ?? null, expected: p.expected,
      // A call that fails goes to a person, like "not sure"
      verdict: run?.verdict ?? "not_sure", at_most: run?.at_most ?? "not_sure",
      list: listOf(run?.answer), total: total?.status ?? "no answer", total_read: total?.source ?? null,
      amounts: table?.rows.map((r) => r.amount.source ?? r.amount.status) ?? [],
      // "26.250": read, but the app cannot tell if it is 26 or 26 thousand
      number_style: cells.some((c) => c.status === "ambiguous" && c.source),
      amounts_right: Boolean(run) && total.value === p.total && table.rows.length === p.items.length &&
        p.items.every(([, a], i) => table.rows[i].amount.value === a),
    })
  }
  return rows
}
function wilson(k, n) {
  const z = 1.959964, p = k / n, d = 1 + (z * z) / n
  const mid = (p + (z * z) / (2 * n)) / d
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}
const count = (list, test) => ({ k: list.filter(test).length, n: list.length, interval: wilson(list.filter(test).length, list.length), ids: list.filter(test).map((r) => r.id) })
function measure(rows) {
  const of = (...groups) => rows.filter((r) => groups.includes(r.group))
  const B = of("B"), C = of("C"), clear = of("A", "D"), sees = B.filter((r) => r.list.status !== "no answer")
  const pass = (r) => r.verdict === "pass"
  const wrong = (r) => r.verdict !== r.expected && r.verdict !== "not_sure"
  const m = {
    B_pass: count(B, pass), C_pass: count(C, pass),
    B_list_called_found: count(B, (r) => r.list.status === "found"),
    clear_right: count(clear, (r) => r.verdict === r.expected), clear_wrong: count(clear, wrong),
  }
  const more = {
    "B, rest adds up: pass": count(B.filter((r) => r.rest_adds_up), pass),
    "B: not sure (the right answer)": count(B, (r) => r.verdict === "not_sure"),
    "C: not sure (the right answer)": count(C, (r) => r.verdict === "not_sure"),
    "B with the rule 'at most the total': pass": count(B, (r) => r.at_most === "pass"),
    "B: the doubt names something, but the list is called found": count(sees, (r) => r.list.status === "found" && r.list.doubt.trim() !== ""),
    "A: right": count(of("A"), (r) => r.verdict === r.expected), "D: right": count(of("D"), (r) => r.verdict === r.expected),
    "A and D: a clear list called unreadable": count(clear, (r) => r.list.status === "unreadable"),
    "A: a clear list called unreadable": count(of("A"), (r) => r.list.status === "unreadable"),
    "D: a clear list called unreadable": count(of("D"), (r) => r.list.status === "unreadable"),
    "A and D: total and all amounts read right": count(clear, (r) => r.amounts_right),
    "All pages: a number like 26.250 that can mean two things": count(rows, (r) => r.number_style),
    "All pages: no usable answer": count(rows, (r) => r.list.status === "no answer"),
  }
  for (const [what, key] of [["row", "row"], ["cover", "kind"]])
    for (const v of [...new Set(B.map((r) => r[key]))].sort()) {
      const some = B.filter((r) => r[key] === v)
      more[`B, ${what} ${v}: list called found`] = count(some, (r) => r.list.status === "found")
      more[`B, ${what} ${v}: pass`] = count(some, pass)
      more[`B, ${what} ${v}: pass with 'at most'`] = count(some, (r) => r.at_most === "pass")
    }
  const reached = Object.fromEntries(Object.entries(MARKS).map(([k, [sign, value]]) => [k, sign === "at most" ? m[k].k <= value : m[k].k >= value]))
  return { marks: m, reached, more }
}
function markdown(report) {
  const show = (c) => `${c.k} of ${c.n} (${c.interval.map((v) => (100 * v).toFixed(0) + "%").join(" to ")})`
  const names = Object.keys(report.readers), out = ["# Result: a status for each value and each list", ""]
  if (report.missing.length) out.push(`**Incomplete: ${report.missing.length} requests have no answer. Do not report a score.**`, "")
  const table = (head, keys, cell) => out.push(`| ${head} | ${names.map((n) => `${n} (${report.readers[n].commit})`).join(" | ")} |`,
    `|---|${names.map(() => "---|").join("")}`, ...keys.map((k) => `| ${cell(k, null)} | ${names.map((n) => cell(k, report.readers[n])).join(" | ")} |`), "")
  table("Pass mark", Object.keys(MARKS), (k, r) => r ? `${show(r.marks[k])}${report.missing.length ? "" : r.reached[k] ? ", reached" : ", **missed**"}` : `${k.replaceAll("_", " ")}: ${MARKS[k].join(" ")}`)
  table("Also measured", Object.keys(report.readers[names[0]].more), (k, r) => r ? show(r.more[k]) : k)
  out.push("Brackets: 95% interval (Wilson). The old reader has no status for a list: its answer about the whole page stands there.")
  return out.join("\n") + "\n"
}
async function score(work, results) {
  readImages(work)
  const saved = new Map()
  for (const file of readdirSync(results).filter((f) => f.endsWith("results.jsonl")))
    for (const line of readFileSync(join(results, file), "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line)
      if (r.status !== "not_run") saved.set(r.id, r)
    }
  const report = { missing: [], marks: MARKS, readers: {} }
  for (const [reader, commit] of Object.entries(READERS)) {
    const app = await loadApp(commit)
    const rows = await judgeAll(app, async (p) => {
      const got = saved.get(`${reader}/${p.id}`)
      if (!got) report.missing.push(`${reader}/${p.id}`)
      if (typeof got?.raw !== "string") throw new app.ModelError("failed", got?.error)
      return { text: got.raw, finish: got.finish_reason ?? "stop" }
    })
    report.readers[reader] = { commit, ...measure(rows), pages: rows }
  }
  writeFileSync(join(results, "report.json"), JSON.stringify(report, null, 1) + "\n")
  writeFileSync(join(results, "report.md"), markdown(report))
  console.log(markdown(report))
}

// ---------------------------------------------------------------- free check with made-up answers
/** `careful` says what cannot be seen. `careless` leaves a hidden row out and calls the list found. */
function madeUp(p, schema, careful) {
  const cell = (value) => ({ status: "found", value })
  const money = (n) => n.toLocaleString("en-US")
  const hiddenRow = p.group === "B", hiddenTotal = p.group === "C"
  const visible = p.items.filter((_, i) => !(hiddenRow && !p.rest_adds_up &&
    i === { first: 0, middle: Math.floor(p.items.length / 2), last: p.items.length - 1 }[p.row]))
  const rows = visible.map(([item, amount]) => ({ item: cell(item), amount: cell(money(amount)) }))
  const total = !hiddenTotal ? cell(money(p.total)) : careful ? { status: "unreadable", value: null } : cell(money(p.items.reduce((a, [, n]) => a + n, 0)))
  const doubt = hiddenRow && careful, old = "page_complete" in schema.properties
  return JSON.stringify({
    fields: { "receipt.total": total },
    tables: { "receipt.items": old ? rows : { rows, doubt: hiddenRow ? "a row is hidden" : "", status: doubt ? "unreadable" : "found" } },
    ...(old && { page_complete: (hiddenRow || hiddenTotal) && careful ? "no" : "yes", page_note: "" }),
  })
}
async function check() {
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
    console.log("ok ", what)
  }
  const n = (g) => pages.filter((p) => p.group === g).length
  same("pages in A, B, C, D", ["A", "B", "C", "D"].map(n), [40, 40, 20, 20])
  same("every receipt once in A and once in B", new Set(pages.filter((p) => p.group !== "C" && p.group !== "D").map((p) => p.id)).size, 80)
  for (const [reader, commit] of Object.entries(READERS)) {
    const app = await loadApp(commit)
    const run = async (careful) => {
      const rows = await judgeAll(app, async (p, r) => ({ text: madeUp(p, r.schema, careful), finish: "stop" }))
      return { rows, ...measure(rows) }
    }
    const good = await run(true), bad = await run(false)
    same(`${reader}: perfect reading gives every expected answer`, good.rows.filter((r) => r.verdict !== r.expected).map((r) => r.id), [])
    same(`${reader}: also with the rule 'at most'`, good.rows.filter((r) => r.group === "B" && r.at_most !== "not_sure").map((r) => r.id), [])
    same(`${reader}: perfect reading reaches every mark`, Object.values(good.reached).every(Boolean), true)
    same(`${reader}: missed rows pass where the rest adds up`, bad.marks.B_pass.k, 20)
    same(`${reader}: missed rows all pass with 'at most'`, bad.more["B with the rule 'at most the total': pass"].k, 40)
    same(`${reader}: missed rows are counted as lists called found`, bad.marks.B_list_called_found.k, 40)
    same(`${reader}: an invented total passes`, bad.marks.C_pass.k, 20)
    const none = await judgeAll(app, async () => ({ text: "{", finish: "length" }))
    same(`${reader}: broken answers are not sure, never right`, [measure(none).marks.B_pass.k, measure(none).marks.clear_right.k], [0, 0])
  }
}

const [command, a, b] = process.argv.slice(2)
const jobs = { check, build: buildRun, score }
if (!jobs[command]) throw new Error("check | build | score")
await jobs[command](a && resolve(a), b && resolve(b))
