/** An amount that is known only by the words beside it is called by those words, not by its long description. */
import { expect, it } from "vitest"
import { explain } from "@shared/explain"
import type { Expr, Field } from "@shared/types"
import { def, f } from "./helpers"

const beside = (name: string, label: string): Field => ({
  name: `form.${name}`,
  type: "money",
  description: `the amount printed beside the words "${label}"`,
})
const fields: Field[] = [
  { name: "form.total", type: "money", description: "Total to pay" },
  beside("sub", "SUBTOTAL"),
  beside("tax", "TAX 10%"),
  beside("save", "MEMBER SAVE"),
]

it("says the label in quotes, and a discount as taken away", () => {
  const sum = { add: [f("sub"), f("tax")] }
  const rule: Expr = {
    and: [
      {
        if: [
          { present: { field: "form.save" } },
          { eq: [{ sub: [sum, { taken_off: f("save") }] }, f("total")] },
        ],
      },
      { if: [{ missing: { field: "form.save" } }, { eq: [sum, f("total")] }] },
    ],
  }
  expect(explain(def(rule, { fields })).slice(1, 3)).toEqual([
    "If “MEMBER SAVE” is printed, then “SUBTOTAL” plus “TAX 10%”, minus “MEMBER SAVE” is equal to total to pay.",
    "If “MEMBER SAVE” is not printed, then “SUBTOTAL” plus “TAX 10%” is equal to total to pay.",
  ])
})

it("keeps saying that a sign does not count where it could be read otherwise", () => {
  const [only] = explain(def({ eq: [{ taken_off: f("save") }, f("total")] }, { fields }))
  expect(only).toContain("“MEMBER SAVE” without its sign is equal to")
})
