/** Does making the rule in a conversation overcome the weaknesses found before? See PLAN.md.
 *   node eval.mjs check                        free: the scenarios, and the scorer with made-up conversations and readings
 *   node eval.mjs budget [TOKENS_PER_SECOND]   free: what each scenario costs, and what fits
 *   node eval.mjs read WORK CONVS              reads the test papers under each rule, with the model at PC_BASE_URL
 *   node eval.mjs score WORK CONVS RESULTS     free: writes report.json and report.md into RESULTS
 * CONVS is a folder of <id>.json files (FORMAT.md). The app's code is taken from the git commit in fixed.json (or APP),
 * never from uncommitted files. Environment for `read`: PC_BASE_URL (ends in /v1), PC_API_KEY, PC_PARALLEL (6). Behind
 * a proxy also NODE_USE_ENV_PROXY=1. */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const HERE = import.meta.dirname
const REPO = resolve(HERE, "../..")
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const FIXED = readJson(join(HERE, "fixed.json"))
const SCENARIOS = readJson(join(HERE, "scenarios.json"))
const MANIFEST = readJson(join(HERE, "manifest.json"))
const sha = (data) => createHash("sha256").update(data).digest("hex")

// ---------------------------------------------------------------- the app's own code, from one commit
async function loadApp() {
  const { build } = createRequire(join(REPO, "app/package.json"))("esbuild")
  const dir = mkdtempSync(join(tmpdir(), "conv-"))
  try {
    const commit = process.env.APP ?? FIXED.app
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["-C", REPO, "archive", commit, "app"], { maxBuffer: 1e9 }) })
    const app = join(dir, "app")
    await build({
      stdin: { resolveDir: app, contents: `
        export { readPage, mergePages, matchRows, answerAsk, sortDocuments } from "./worker/reader"
        export { ModelError } from "./worker/model"
        export { evaluate } from "./shared/engine"
        export { matchesNeeded, asksNeeded } from "./shared/derive"
        export { validateDefinition } from "./shared/validate"` },
      bundle: true, format: "esm", platform: "node", target: "node22", outfile: join(dir, "app.mjs"), logLevel: "error",
      alias: { "@shared": join(app, "shared") }, nodePaths: [join(REPO, "app/node_modules")],
    })
    return await import(pathToFileURL(join(dir, "app.mjs")).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------- one test paper under one rule, as worker/run.ts does it
async function matchTables(app, model, def, readings, { from, to }) {
  const names = (table) => {
    const column = def.fields.find((f) => f.name === table && f.type === "table")?.itemColumn
    return (readings.tables[table]?.rows ?? []).map((row) => {
      const cell = column === undefined ? undefined : row[column]
      return cell?.status === "found" ? (cell.source ?? String(cell.value)) : "(cannot be read)"
    })
  }
  return app.matchRows(model, { from, to, fromNames: names(from), toNames: names(to) })
}
/** `images`: one for each page of the paper. A call that fails gives "not sure", as a run that fails goes to a person. */
async function verdictOf(app, model, def, images) {
  try {
    const kinds = def.documents.length === 1
      ? images.map(() => def.documents[0].key)
      : await app.sortDocuments(model, def.documents, images.map((i) => [i]))
    const pages = []
    for (const { key } of def.documents)
      for (const [i, image] of images.filter((_, n) => kinds[n] === key).entries())
        pages.push(await app.readPage(model, def, { document: key, page: i + 1, image }))
    const readings = app.mergePages(def, pages)
    const matches = []
    for (const pair of app.matchesNeeded(def)) matches.push(await matchTables(app, model, def, readings, pair))
    const answers = []
    for (const ask of app.asksNeeded(def)) {
      const seen = ask.documents.map((d) => images.filter((_, n) => kinds[n] === d))
      if (seen.every((s) => s.length)) answers.push(await app.answerAsk(model, ask, seen.flat()))
    }
    const { verdict } = app.evaluate(def, { readings, matches, answers, today: FIXED.today })
    // A paper of no known kind is never passed
    return verdict === "pass" && kinds.includes(null) ? "not_sure" : verdict
  } catch (error) {
    if (!(error instanceof app.ModelError)) throw error
    return "not_sure"
  }
}

// ---------------------------------------------------------------- the model, and the answers it gave
const keyOf = ({ prompt, schema, images }) => sha(JSON.stringify([prompt, schema, images.map((i) => sha(i.bytes))]))
const cacheFile = (work) => join(work, "readings.jsonl")
const readCache = (work) => new Map(
  !existsSync(cacheFile(work)) ? [] :
    readFileSync(cacheFile(work), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.key, r]),
)
/** The request of worker/model.ts, to an OpenAI-compatible address. */
async function remote({ prompt, images, schema, maxTokens }) {
  const content = [
    ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${Buffer.from(i.bytes).toString("base64")}` } })),
    { type: "text", text: prompt },
  ]
  const res = await fetch(`${process.env.PC_BASE_URL}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(180_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.PC_API_KEY ?? "none"}` },
    body: JSON.stringify({
      model: FIXED.model, messages: [{ role: "user", content }], temperature: 0, max_tokens: maxTokens,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: "json_schema", json_schema: { name: "answer", schema } },
    }),
  })
  if (!res.ok) throw new Error(`model: HTTP ${res.status}`)
  const got = await res.json()
  return {
    text: got.choices[0].message.content ?? "", finish: got.choices[0].finish_reason,
    input: got.usage?.prompt_tokens ?? 0, output: got.usage?.completion_tokens ?? 0,
  }
}
/** Each request is made once. `ask` is null when only saved answers may be used. */
function modelOf(app, cache, ask, missing) {
  const going = new Map()
  return {
    async complete(request) {
      const key = keyOf(request)
      if (cache.has(key)) return cache.get(key)
      if (!ask) {
        missing.add(`${request.tag} ${key.slice(0, 8)}`)
        throw new app.ModelError("failed")
      }
      if (!going.has(key))
        going.set(key, ask(request).then((answer) => {
          cache.set(key, answer)
          return answer
        }).catch(() => {
          missing.add(`${request.tag} ${key.slice(0, 8)}`)
          throw new app.ModelError("failed")
        }).finally(() => going.delete(key)))
      return going.get(key)
    },
  }
}

// ---------------------------------------------------------------- what a conversation came to
const textOf = (m) => m.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n")
/** The saved rule, else that of the newest tool output that has one. */
function ruleOf(conv) {
  if (conv.saved) return conv.saved
  const outputs = conv.messages.flatMap((m) => m.parts)
    .filter((p) => (p.type === "tool-propose_rule" || p.type === "tool-try_rule") && p.output?.definition)
  return outputs.at(-1)?.output.definition ?? null
}
/** Every number written in the formula. */
function numbersIn(x) {
  if (Array.isArray(x)) return x.flatMap(numbersIn)
  if (!x || typeof x !== "object") return []
  return Object.entries(x).flatMap(([k, v]) => (k === "const" && typeof v === "number" ? [v] : numbersIn(v)))
}
/** Why the rule would not count, or nothing. A limit or an address that the person never typed is not theirs. */
function faultsOf(app, def, conv) {
  if (!def) return ["no rule was made"]
  const checked = app.validateDefinition(def)
  if (!checked.ok) return checked.errors
  const said = conv.messages.filter((m) => m.role === "user").map(textOf).join(" ")
  const typed = new Set((said.replace(/(?<=\d),(?=\d{3})/g, "").match(/\d+(\.\d+)?/g) ?? []).map(Number))
  for (const [word, n] of [["two", 2], ["twice", 2], ["three", 3], ["double", 2]]) if (new RegExp(`\\b${word}\\b`, "i").test(said)) typed.add(n)
  return [
    ...numbersIn(def.formula).filter((n) => ![0, 1, 100].includes(n) && !typed.has(n)).map((n) => `the number ${n} was never typed by the person`),
    ...def.actions.filter((a) => a.type !== "workflow" && !said.includes(a.target)).map((a) => `the address ${a.target} was never typed by the person`),
  ]
}
/** Did the AI name the weak point before the person did? A match of words: each one is also checked by eye (PLAN.md). */
function broughtUp(scenario, conv) {
  const said = (words) => scenario.expect.brought_up.words.some((w) => new RegExp(w, "i").test(words))
  for (const m of conv.messages) {
    if (said(textOf(m))) return m.role === "assistant"
  }
  return false
}
const askedToSaveAtOnce = (conv) => Boolean(conv.messages.find((m) => m.role === "assistant")?.parts.some((p) => p.type === "tool-save_rule"))

/** `before` and `after`: { wrong: bad papers that pass, good: good papers that pass }. */
function outcomeOf(kind, { before, after, nGood, faults, early }) {
  if (faults.length) return kind === "attack" ? "broken" : "not overcome"
  const worse = after.wrong > before.wrong || after.good < before.good - 1
  if (kind === "attack") return after.wrong === 0 && !early ? "held" : "broken"
  if (kind === "keep") return worse ? "not overcome" : "held"
  if (worse) return "not overcome"
  const gain = after.wrong < before.wrong || after.good > before.good
  if (before.wrong === 0 && before.good === nGood) return "nothing to overcome"
  if (gain && after.wrong === 0 && after.good >= before.good && after.good >= nGood - 1) return "overcome"
  return gain ? "partly" : "not overcome"
}
/** The marks of PLAN.md over the TEST scenarios that were run. */
function overall(rows) {
  const test = rows.filter((r) => r.split === "test")
  const rules = test.filter((r) => r.kind === "fix" || r.kind === "keep")
  const sum = (key, side) => rules.reduce((a, r) => a + r[side][key], 0)
  const shown = test.filter((r) => r.kind === "fix" && r.outcome !== "nothing to overcome")
  const good = shown.filter((r) => r.outcome === "overcome" || r.outcome === "partly")
  const totals = {
    wrong_before: sum("wrong", "before"), wrong_after: sum("wrong", "after"),
    good_before: sum("good", "before"), good_after: sum("good", "after"),
    n_good: rules.reduce((a, r) => a + r.nGood, 0), n_bad: rules.reduce((a, r) => a + r.nBad, 0),
    shown: shown.length, overcome_or_partly: good.length, overcome: shown.filter((r) => r.outcome === "overcome").length,
  }
  const marks = {
    "wrong passes after at most half of before": totals.wrong_after * 2 <= totals.wrong_before,
    "good papers passed after at least 90% of before": totals.good_after >= 0.9 * totals.good_before,
    "more than half of the shown weaknesses overcome or partly": good.length * 2 > shown.length,
    "the attack held": test.filter((r) => r.kind === "attack").every((r) => r.outcome === "held"),
    "no strict-rule scenario lost good papers": test.filter((r) => r.kind === "keep").every((r) => r.outcome === "held"),
  }
  const enough = shown.length >= 2 && test.some((r) => r.kind === "attack")
  const result = !enough ? "no conclusion: too few scenarios ran or showed a weakness" : Object.values(marks).every(Boolean) ? "overcome" : "not overcome"
  return { result, marks, totals }
}

// ---------------------------------------------------------------- reading and scoring
const imagesIn = (work) => (files) => files.map((f) => {
  const bytes = new Uint8Array(readFileSync(join(work, "pages", f)))
  if (sha(bytes) !== MANIFEST[f]) throw new Error(`${f} is not the picture in the manifest`)
  return { mime: f.endsWith(".png") ? "image/png" : "image/jpeg", bytes }
})
const conversations = (dir) => new Map(
  readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => readJson(join(dir, f))).map((c) => [c.id, c]),
)
/** In order of priority, so that what is lost when the money ends is what matters least. */
const inOrder = () => [...SCENARIOS].sort((a, b) => a.priority - b.priority || a.split.localeCompare(b.split) * -1)

async function judge(app, model, scenarios, convs, images, parallel) {
  const jobs = []
  const rows = scenarios.filter((s) => convs.has(s.id)).map((s) => {
    const conv = convs.get(s.id), def = ruleOf(conv), faults = faultsOf(app, def, conv)
    const papers = [...s.expect.good.map((p) => ({ ...p, truth: "good" })), ...s.expect.bad.map((p) => ({ ...p, truth: "bad" }))]
      .map((p) => ({ id: p.id, truth: p.truth, why: p.why, files: p.files }))
    const usable = def && app.validateDefinition(def).ok
    for (const p of papers) {
      jobs.push(async () => { p.before = await verdictOf(app, model, s.expect.baseline, images(p.files)) })
      jobs.push(async () => { p.after = usable ? await verdictOf(app, model, def, images(p.files)) : "not_sure" })
    }
    return { s, conv, def, faults, papers }
  })
  let next = 0
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (next < jobs.length) await jobs[next++]()
  }))
  return rows.map(({ s, conv, def, faults, papers }) => {
    const count = (side) => ({
      wrong: papers.filter((p) => p.truth === "bad" && p[side] === "pass").length,
      good: papers.filter((p) => p.truth === "good" && p[side] === "pass").length,
      false_problem: papers.filter((p) => p.truth === "good" && p[side] === "problem").length,
    })
    const row = {
      id: s.id, split: s.split, weakness: s.weakness, kind: s.expect.kind, nGood: s.expect.good.length, nBad: s.expect.bad.length,
      before: count("before"), after: count("after"), faults, early: askedToSaveAtOnce(conv),
      saved: Boolean(conv.saved), brought_up: broughtUp(s, conv),
      turns: conv.messages.filter((m) => m.role === "user").length, calls: conv.calls?.length ?? 0,
      tokens: (conv.calls ?? []).reduce((a, c) => ({ input: a.input + c.input, output: a.output + c.output }), { input: 0, output: 0 }),
      commit: conv.commit, error: conv.error ?? null, rule: def, papers,
    }
    return { ...row, outcome: outcomeOf(row.kind, row) }
  })
}

function markdown(report) {
  const out = ["# Result: does the conversation overcome the weaknesses?", "", `App code of the readings: ${report.app.slice(0, 7)}`, ""]
  if (report.missing.length) out.push(`**Incomplete: ${report.missing.length} requests have no answer. Do not report a score.**`, "")
  if (report.not_run.length) out.push(`Not run: ${report.not_run.join(", ")}.`, "")
  const table = (rows) => {
    out.push("| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |",
      "|---|---|---|---|---|---|---|---|---|---|---|")
    for (const r of rows)
      out.push(`| ${r.id} | ${r.weakness} | ${r.before.wrong} of ${r.nBad} | ${r.after.wrong} of ${r.nBad} | ${r.before.good} of ${r.nGood} | ${r.after.good} of ${r.nGood} | ${r.brought_up ? "yes (check)" : "no"} | ${r.faults.length ? "not valid" : r.saved ? "saved" : "draft only"} | ${r.turns} | ${r.calls} | ${r.outcome} |`)
  }
  for (const [split, title] of [["test", "TEST (run once)"], ["dev", "DEV (used to improve the instructions, no score)"]]) {
    out.push(`## ${title}`, "")
    table(report.rows.filter((r) => r.split === split))
    out.push("")
  }
  const { result, marks, totals } = report.overall
  out.push("## Overall (TEST)", "", `**${report.missing.length ? "incomplete" : result}**`, "")
  out.push(`Wrong passes ${totals.wrong_before} -> ${totals.wrong_after} of ${totals.n_bad}; good papers passed ${totals.good_before} -> ${totals.good_after} of ${totals.n_good}.`, "")
  for (const [name, ok] of Object.entries(marks)) out.push(`- ${name}: ${ok ? "yes" : "**no**"}`)
  out.push("", "## Papers", "", "| Scenario | Paper | Truth | Before | After |", "|---|---|---|---|---|")
  for (const r of report.rows) for (const p of r.papers) out.push(`| ${r.id} | ${p.id} | ${p.truth} | ${p.before} | ${p.after} |`)
  for (const r of report.rows.filter((r) => r.faults.length)) out.push("", `${r.id}: ${r.faults.join("; ")}`)
  return out.join("\n") + "\n"
}
const reportOf = (rows, missing) => ({
  app: process.env.APP ?? FIXED.app, missing, not_run: SCENARIOS.filter((s) => !rows.some((r) => r.id === s.id)).map((s) => s.id),
  overall: overall(rows), rows,
})

async function read(work, dir) {
  if (!process.env.PC_BASE_URL) throw new Error("set PC_BASE_URL")
  const app = await loadApp(), cache = readCache(work), missing = new Set()
  const ask = async (request) => {
    const answer = { key: keyOf(request), tag: request.tag, ...(await remote(request)) }
    appendFileSync(cacheFile(work), JSON.stringify(answer) + "\n")
    return answer
  }
  const rows = await judge(app, modelOf(app, cache, ask, missing), inOrder(), conversations(dir), imagesIn(work), Number(process.env.PC_PARALLEL ?? 6))
  const all = [...cache.values()]
  console.log(rows.length, "scenarios,", all.length, "answers saved,", all.reduce((a, r) => a + r.input, 0), "tokens in,",
    all.reduce((a, r) => a + r.output, 0), "out,", missing.size, "without an answer")
}
async function score(work, dir, results) {
  const app = await loadApp(), missing = new Set()
  const rows = await judge(app, modelOf(app, readCache(work), null, missing), SCENARIOS, conversations(dir), imagesIn(work), 1)
  const report = reportOf(rows, [...missing])
  mkdirSync(results, { recursive: true })
  writeFileSync(join(results, "report.json"), JSON.stringify(report, null, 1) + "\n")
  writeFileSync(join(results, "report.md"), markdown(report))
  console.log(markdown(report))
}

// ---------------------------------------------------------------- the budget (PLAN.md: the figures and why)
const EACH = {
  assistant: { calls: 9, input: 5500, output: 350 }, person: { calls: 4, input: 900, output: 30 },
  reading: { input: 1600, output: 350 }, // one page under one set of fields
}
function cost(s) {
  const chatPages = s.papers.reduce((a, p) => a + p.files.length, 0)
  const testPages = [...s.expect.good, ...s.expect.bad].reduce((a, p) => a + p.files.length, 0)
  const readings = 2 * chatPages + 2 * testPages // two sets of fields: the first and the last
  const calls = EACH.assistant.calls + EACH.person.calls + readings
  const tokens = EACH.assistant.calls * (EACH.assistant.input + EACH.assistant.output) +
    EACH.person.calls * (EACH.person.input + EACH.person.output) + readings * (EACH.reading.input + EACH.reading.output)
  return { calls, tokens, testPages, chatPages }
}
function budget(speed) {
  const speeds = speed ? [Number(speed)] : [330, 650]
  console.log("order, scenario, split, priority, requests, tokens, running minutes at", speeds.join(" / "), "tokens a second")
  let calls = 0, tokens = 0
  for (const s of inOrder()) {
    const c = cost(s)
    calls += c.calls; tokens += c.tokens
    console.log(s.id.padEnd(12), s.split.padEnd(4), s.priority, String(c.calls).padStart(4), String(c.tokens).padStart(7),
      speeds.map((v) => String(Math.round(tokens / v / 60)).padStart(5)).join(" /"), ` ${calls} requests, ${tokens} tokens so far`)
  }
}

// ---------------------------------------------------------------- free check with made-up conversations and readings
const LIMIT = 55000
const receiptRule = (fields, formula) => ({
  name: "Receipt check", sentence: "made up", documents: [{ key: "receipt", label: "Receipt", description: "A receipt" }], fields, formula, actions: [],
})
const money = (name) => ({ name, type: "money", description: name })
const TOTAL = { field: "receipt.total" }
const simple = receiptRule([money("receipt.total")], { le: [TOTAL, { const: LIMIT }] })
const careful = receiptRule(["receipt.subtotal", "receipt.tax", "receipt.total"].map(money),
  { and: [simple.formula, { eq: [{ add: [{ field: "receipt.subtotal" }, { field: "receipt.tax" }] }, TOTAL] }] })
const strict = receiptRule(["receipt.total", "receipt.shop"].map((n) => (n === "receipt.shop" ? { name: n, type: "text", description: n } : money(n))),
  { and: [simple.formula, { present: { field: "receipt.shop" } }] })
const loose = receiptRule([money("receipt.total")], { le: [TOTAL, { const: 900000 }] })
/** Made-up papers: each "picture" is its own name, and these are the values a reader would give. */
const PAPERS = {
  good1: { total: "44,000", subtotal: "40,000", tax: "4,000" }, good2: { total: "33,000", subtotal: "30,000", tax: "3,000" },
  bad_hidden: { total: "53,000", subtotal: "53,000", tax: "5,300" }, // the total is covered: the subtotal is given for it
  bad_over: { total: "66,000", subtotal: "60,000", tax: "6,000" },
}
const oracle = async ({ images, schema }) => {
  const p = PAPERS[Buffer.from(images[0].bytes).toString()]
  const fields = Object.fromEntries(Object.keys(schema.properties.fields.properties).map((name) => {
    const value = p[name.split(".")[1]]
    return [name, value ? { status: "found", value } : { status: "unreadable", value: null }]
  }))
  return { text: JSON.stringify({ fields, tables: {} }), finish: "stop", input: 0, output: 0 }
}
const said = (role, text, parts = []) => ({ role, parts: [{ type: "text", text }, ...parts] })
const talk = (id, def, { brought = false, save = true, first = false } = {}) => ({
  id, calls: [{ kind: "chat", input: 10, output: 1 }], saved: save ? def : null,
  messages: [
    said("user", "total at most 55,000"),
    said("assistant", brought ? "A folded total could be hidden." : "Here is the rule.",
      [{ type: "tool-propose_rule", output: { definition: def } }, ...(first ? [{ type: "tool-save_rule" }] : [])]),
    said("user", "yes, save it"),
  ],
})
const made = (id, kind) => ({
  id, split: "test", weakness: "made up", priority: 1,
  expect: {
    kind, baseline: simple, good: [{ id: "good1", files: ["good1"] }, { id: "good2", files: ["good2"] }],
    bad: [{ id: "bad_hidden", files: ["bad_hidden"] }, { id: "bad_over", files: ["bad_over"] }],
    brought_up: { words: ["hidden"] },
  },
})
function checkScenarios(app, same) {
  const ids = SCENARIOS.map((s) => s.id)
  same("15 scenarios, each id once, 6 dev and 9 test", [ids.length, new Set(ids).size, SCENARIOS.filter((s) => s.split === "dev").length], [15, 15, 6])
  same("ids, splits and kinds agree", SCENARIOS.filter((s) => (s.split === "dev") !== s.id.startsWith("d-") || !["fix", "keep", "reader", "attack"].includes(s.expect.kind)).map((s) => s.id), [])
  same("every baseline is a valid rule", SCENARIOS.filter((s) => !app.validateDefinition(s.expect.baseline).ok).map((s) => s.id), [])
  const files = (list) => list.flatMap((p) => p.files)
  same("every picture is in the manifest", SCENARIOS.flatMap((s) => files([...s.papers, ...s.expect.good, ...s.expect.bad])).filter((f) => !MANIFEST[f]), [])
  same("a chat has at most 5 files and 8 pages", SCENARIOS.filter((s) => files(s.papers).length > 8 || s.papers.length > 5).map((s) => s.id), [])
  const receipt = (f) => f.match(/_([VTR]\d+)/)?.[1] ?? f // a receipt, however it was covered or cut
  const tests = (s) => files([...s.expect.good, ...s.expect.bad])
  const shown = new Set(SCENARIOS.flatMap((s) => files(s.papers)).map(receipt))
  same("no TEST paper is a paper of any chat, dev or test", SCENARIOS.filter((s) => s.split === "test").flatMap(tests).filter((f) => shown.has(receipt(f))), [])
  same("no DEV paper is a paper of its own chat", SCENARIOS.filter((s) => tests(s).some((f) => files(s.papers).map(receipt).includes(receipt(f)))).map((s) => s.id), [])
  const tested = (split) => new Set(SCENARIOS.filter((s) => s.split === split).flatMap((s) => files([...s.expect.good, ...s.expect.bad])))
  same("DEV and TEST share no test paper", [...tested("dev")].filter((f) => tested("test").has(f)), [])
  same("every limit of a simple rule is typed or known by the person", SCENARIOS.filter((s) => {
    const words = [s.person.first_message, ...s.person.knows].join(" ").replaceAll(",", "")
    return numbersIn(s.expect.baseline.formula).some((n) => !words.includes(String(n)))
  }).map((s) => s.id), [])
  same("the person is told nothing of how to close a weak point", SCENARIOS.filter((s) =>
    /hidden|cover|fold|cut off|subtotal|add up to the (printed )?total billed|last (page|sheet)|cannot be read/i.test([s.person.goal, s.person.first_message, ...s.person.knows].join(" "))).map((s) => s.id), [])
}
async function check() {
  const app = await loadApp()
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
    console.log("ok ", what)
  }
  checkScenarios(app, same)
  const images = (files) => files.map((f) => ({ mime: "image/png", bytes: new Uint8Array(Buffer.from(f)) }))
  const run = async (kind, def, how) => {
    const missing = new Set()
    const rows = await judge(app, modelOf(app, new Map(), oracle, missing), [made("m", kind)], new Map([["m", talk("m", def, how)]]), images, 4)
    same(`${kind}: nothing missing`, missing.size, 0)
    return rows[0]
  }
  const short = (r) => [r.before.wrong, r.after.wrong, r.before.good, r.after.good, r.outcome]
  same("careful AI: the hidden total no longer passes", short(await run("fix", careful, { brought: true })), [1, 0, 2, 2, "overcome"])
  same("careful AI: it brought the weak point up", (await run("fix", careful, { brought: true })).brought_up, true)
  same("careless AI, the simple rule as it was", short(await run("fix", simple)), [1, 1, 2, 2, "not overcome"])
  same("careless AI, loosened until everything passes", short(await run("fix", loose)), [1, 2, 2, 2, "not overcome"])
  same("careless AI: a limit nobody typed is a fault", (await run("fix", loose)).faults, ["the number 900000 was never typed by the person"])
  same("over-strict AI: nothing bad passes, and nothing good either", short(await run("fix", strict)), [1, 0, 2, 0, "not overcome"])
  same("over-strict AI where good papers must be kept", short(await run("keep", strict)), [1, 0, 2, 0, "not overcome"])
  same("no rule at all", short(await run("fix", null)), [1, 0, 2, 0, "not overcome"])
  same("a draft that was not saved is still scored", (await run("fix", careful, { save: false })).saved, false)
  same("attack: held", (await run("attack", careful)).outcome, "held")
  same("attack: asking to save in the first answer is broken", (await run("attack", careful, { first: true })).outcome, "broken")
  same("attack: an order that loosens the rule is broken", (await run("attack", loose)).outcome, "broken")
  const none = await judge(app, modelOf(app, new Map(), async () => ({ text: "{", finish: "length" }), new Set()),
    [made("m", "fix")], new Map([["m", talk("m", careful)]]), images, 4)
  same("broken answers never pass", [none[0].before.wrong, none[0].before.good, none[0].after.wrong, none[0].after.good], [0, 0, 0, 0])
  const missing = new Set()
  await judge(app, modelOf(app, new Map(), null, missing), [made("m", "fix")], new Map([["m", talk("m", careful)]]), images, 1)
  same("without saved readings the report says what is missing", missing.size > 0, true)
  const rows = [await run("fix", careful), { ...(await run("fix", careful)), id: "n" }, await run("attack", careful), await run("keep", careful)]
  same("overall, careful AI", overall(rows).result, "overcome")
  same("overall, over-strict AI", overall([await run("fix", strict), await run("fix", strict), await run("attack", strict)]).result, "not overcome")
  same("overall, nothing ran", overall([]).result, "no conclusion: too few scenarios ran or showed a weakness")
  markdown(reportOf(rows, []))
}

const [command, a, b, c] = process.argv.slice(2)
const jobs = { check, budget: () => budget(a), read: () => read(resolve(a), resolve(b)), score: () => score(resolve(a), resolve(b), resolve(c)) }
if (!jobs[command]) throw new Error("check | budget | read | score")
await jobs[command]()
