/** The one shape of a workflow: what it catches while compiling, and that nothing we ever saved gets locked away. */
import { expect, it } from "vitest"
import samples from "../../seed/samples.json"
import { WorkflowDefinition as Stored } from "@shared/shape"
import type { Action, Expr, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"

it("does not compile with a wrong name, however deep", () => {
  const right: Expr = { and: [{ eq: [{ field: "a.x" }, { const: 1 }] }] }
  // @ts-expect-error "fild"
  const deep: Expr = { and: [{ eq: [{ fild: "a.x" }, { const: 1 }] }] }
  // @ts-expect-error "between" is no operation
  const unknown: Expr = { between: [{ field: "a.x" }, { const: 1 }] }
  // @ts-expect-error a comparison has two sides
  const three: Expr = { eq: [{ const: 1 }, { const: 1 }, { const: 1 }] }
  // @ts-expect-error "passed" is no verdict
  const when: Action["when"] = ["passed"]
  expect([right, deep, unknown, three, when]).toHaveLength(5)
})

const definitions = samples.workflows.map(
  (w) => w.definition as unknown as WorkflowDefinition
)
it("fits the sample workflows", () => {
  for (const d of definitions) expect(Stored.safeParse(d).error).toBeUndefined()
})
it("still opens a stored workflow that breaks a rule for writing", () => {
  const old = structuredClone(definitions[0])
  old.name = " "
  old.fields[0].name = "Not a name"
  expect(validateDefinition(old).ok).toBe(false)
  expect(Stored.safeParse(old).success).toBe(true)
})

/** Any validated workflow is saved. If the stored shape refused one, its owner could never open it again. */
it("fits whatever the validator lets through", () => {
  let seed = 20261229
  const upTo = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  const pick = <T>(list: T[]) => list[upTo(list.length)]
  type Node = Record<string, unknown>
  const nodes = (x: unknown): Node[] =>
    typeof x === "object" && x !== null
      ? [x as Node, ...Object.values(x).flatMap(nodes)]
      : []
  const odd: unknown[] = [
    null,
    true,
    false,
    0,
    -1,
    "",
    "x",
    [],
    ["x"],
    {},
    { today: true },
  ]
  odd.push({ abs: 1 }, { pct: 2, abs: 0 }, { const: "2026-01-01" })
  let passed = 0
  for (let i = 0; i < 20_000; i++) {
    const def = structuredClone(pick(definitions))
    for (let changes = 1 + upTo(2); changes > 0; changes--) {
      const node = pick(nodes(upTo(3) ? def.formula : def)) ?? def
      const key = pick([...Object.keys(node), "allow", "where", "extra"])
      if (Array.isArray(node) && !(key in node)) continue
      const other = pick(nodes(def.formula)) ?? {}
      if (upTo(4) === 0) delete node[key]
      else node[key] = structuredClone(upTo(2) ? pick(odd) : other)
    }
    // As the database gives it back
    const json: unknown = JSON.parse(JSON.stringify(def))
    const checked = validateDefinition(json)
    if (!checked.ok) continue
    passed++
    const { error } = Stored.safeParse(checked.definition)
    expect(error, JSON.stringify(checked.definition)).toBeUndefined()
  }
  expect(passed).toBeGreaterThan(1_000)
})
