import * as fc from "fast-check"
import { expect, it } from "vitest"
import { asksNeeded, fieldsUsed } from "@shared/derive"
import { evaluate } from "@shared/engine"
import { explain, examples } from "@shared/explain"
import type { Cell, Expr, Readings, ValueExpr } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { mergePages, type PageReading } from "../../worker/reader"
import { ambiguous, def, found, missing, unreadable } from "./helpers"

const num: fc.Arbitrary<ValueExpr> = fc.letrec<{ v: ValueExpr }>((tie) => ({
  v: fc.oneof({ maxDepth: 2, withCrossShrink: true },
    fc.constantFrom<ValueExpr>({ field: "form.asked" }, { field: "form.allowed" }),
    fc.integer({ min: -5, max: 20 }).map((n) => ({ const: n })),
    fc.tuple(tie("v"), tie("v")).map((sub) => ({ sub })),
    fc.tuple(tie("v"), tie("v")).map((div) => ({ div })),
    fc.array(tie("v"), { minLength: 1, maxLength: 3 }).map((add) => ({ add })),
    fc.array(tie("v"), { minLength: 1, maxLength: 3 }).map((max) => ({ max })),
    fc.constant<ValueExpr>({ sum: { table: "form.lines", col: "qty" } }), fc.constant<ValueExpr>({ count: { table: "form.lines" } })),
})).v
const cmp = fc.tuple(fc.constantFrom("eq", "ne", "lt", "le", "gt", "ge"), num, num).map(([op, a, b]) => ({ [op]: [a, b] }) as unknown as Expr)
const ask = fc.record({ id: fc.constantFrom("q1", "q2"), documents: fc.constantFrom(["form"], ["slip"], ["form", "slip"]), question: fc.constantFrom("Is it fine?", "Is it new?") }).map((a): Expr => ({ ask: a }))
const base = (withMissing: boolean, withAsk: boolean) => fc.letrec<{ e: Expr }>((tie) => ({
  e: fc.oneof({ maxDepth: 3, withCrossShrink: true }, cmp, fc.constant<Expr>({ is_true: { field: "form.signed" } }),
    fc.constant<Expr>({ present: { field: "form.city" } }), ...(withMissing ? [fc.constant<Expr>({ missing: { field: "form.city" } })] : []), ...(withAsk ? [ask] : []),
    fc.array(tie("e"), { minLength: 1, maxLength: 3 }).map((and) => ({ and })), fc.array(tie("e"), { minLength: 1, maxLength: 3 }).map((or) => ({ or })),
    tie("e").map((not) => ({ not })), fc.tuple(tie("e"), tie("e")).map((x) => ({ if: x })),
    cmp.map((check): Expr => ({ every: { table: "form.lines", check } })), cmp.map((check): Expr => ({ some: { table: "form.lines", check } }))),
})).e
const n = fc.oneof(fc.integer({ min: 0, max: 20 }).map((x) => found(x)), fc.constantFrom(missing, unreadable, ambiguous))
const papers = fc.record({ asked: n, allowed: n, city: fc.oneof(fc.constant(found("Pune")), fc.constant(missing), fc.constant(unreadable)),
  signed: fc.oneof(fc.boolean().map((b) => found(b)), fc.constant(missing), fc.constant(unreadable)),
  lines: fc.record({ rows: fc.array(fc.record({ item: fc.constantFrom("a", "b", "c").map((x) => found(x)), qty: n }), { maxLength: 4 }), complete: fc.boolean() }) })
type P = typeof papers extends fc.Arbitrary<infer T> ? T : never
const read = (p: P): Readings => ({ cells: { "form.asked": p.asked, "form.allowed": p.allowed, "form.city": p.city, "form.signed": p.signed }, tables: { "form.lines": p.lines as Readings["tables"][string] }, missingDocuments: [] })
const opts = { numRuns: 3_000 }

it("P1 never throws, for any valid rule and any reading; explain and examples too", async () => {
  await fc.assert(fc.property(base(true, false), papers, (e, p) => {
    const d = def(e); const ok = validateDefinition(d); if (!ok.ok) return
    evaluate(ok.definition, { readings: read(p), matches: [], answers: [], today: "2026-06-15" }); explain(ok.definition)
  }), opts)
  await fc.assert(fc.property(base(true, false), (e) => { const ok = validateDefinition(def(e)); if (ok.ok) examples(ok.definition) }), { numRuns: 300 })
})
it("P2 hiding a value never turns one sure answer into the other", async () => {
  await fc.assert(fc.property(base(true, false), papers, fc.constantFrom("asked", "allowed", "city", "signed", "row"), (e, p, what) => {
    const d = def(e); if (!validateDefinition(d).ok) return
    const run = (q: P) => evaluate(d, { readings: read(q), matches: [], answers: [], today: "2026-06-15" }).verdict
    const before = run(p)
    const hidden: P = what === "row" ? { ...p, lines: { complete: false, rows: p.lines.rows.slice(0, -1) } } : { ...p, [what]: unreadable as Cell }
    const after = run(hidden)
    expect(after === before || after === "not_sure" || before === "not_sure", `${before} -> ${after}`).toBe(true)
  }), opts)
})
it("P3 the order of the rows changes nothing", async () => {
  await fc.assert(fc.property(base(true, false), papers, (e, p) => {
    const d = def(e); if (!validateDefinition(d).ok) return
    const run = (q: P) => evaluate(d, { readings: read(q), matches: [], answers: [], today: "2026-06-15" }).verdict
    expect(run({ ...p, lines: { ...p.lines, rows: [...p.lines.rows].reverse() } })).toBe(run(p))
  }), opts)
})
it("P4 each different question gets its own answer", async () => {
  await fc.assert(fc.property(base(false, true), (e) => {
    const ok = validateDefinition(def(e)); if (!ok.ok) return
    const seen = new Set<string>(); JSON.stringify(e, (k, v) => { if (k === "ask") seen.add(JSON.stringify([v.question, [...v.documents].sort()])); return v })
    expect(asksNeeded(ok.definition).length).toBeGreaterThanOrEqual(seen.size)
  }), opts)
})
it("P5 pages that show the same rows again never look complete with too many rows", async () => {
  const d = def({ gt: [{ sum: { table: "form.lines", col: "qty" } }, { const: 0 }] })
  void fieldsUsed(d)
  await fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 2, maxLength: 8 }), fc.nat(8), fc.nat(3), (list, cut, over) => {
    const k = Math.min(cut, list.length); const cellOf = (q: number) => ({ qty: { status: "found" as const, value: String(q) } })
    const page = (page: number, qs: number[]): PageReading => ({ document: "form", page, answer: { fields: {}, tables: { "form.lines": qs.map(cellOf) }, page_complete: "yes", page_note: "" } })
    const t = mergePages(d, [page(1, list.slice(0, k)), page(2, list.slice(Math.max(0, k - over)))]).tables["form.lines"]!
    expect(!t.complete || t.rows.length === list.length, `${t.rows.length} rows of ${list.length}`).toBe(true)
  }), opts)
})
it("P6 the saved rule survives JSON", async () => {
  await fc.assert(fc.property(base(true, true), (e) => { const d = def(e); const a = validateDefinition(d), b = validateDefinition(JSON.parse(JSON.stringify(d))); expect(b).toEqual(a) }), { numRuns: 3000 })
})
