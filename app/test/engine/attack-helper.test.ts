/** Attacks on the rule that is being written: a wrong pass through the sign of a discount. */
import { describe, expect, it } from "vitest"
import { bareDiscounts } from "@shared/discount-guard"
import type { Expr, Field, WorkflowDefinition } from "@shared/types"

const money = (name: string): Field => ({ name: `receipt.${name}`, type: "money", description: name })
const rule = (formula: Expr, fields: Field[] = [money("total")]): WorkflowDefinition => ({
  name: "Receipts", sentence: "The total is at most the limit",
  documents: [{ key: "receipt", label: "Receipt", description: "A shop receipt" }],
  fields, formula, actions: [],
})
describe("a rule that is being written uses a discount only inside taken_off", () => {
  const field = (name: string, description = name, type: "money" | "number" = "money"): Field =>
    ({ name: `receipt.${name}`, type, description })
  const D = { field: "receipt.discount" }
  const TOTAL = { field: "receipt.total" }
  const fields = [field("subtotal"), field("total"), field("discount")]
  const bare = (formula: Expr, over = fields, known: string[] = []) => bareDiscounts(rule(formula, over), known)

  it("refuses it bare in a comparison or a calculation", () => {
    expect(bare({ le: [D, { const: 1000 }] })).toEqual(["receipt.discount"])
    expect(bare({ eq: [TOTAL, { sub: [{ field: "receipt.subtotal" }, D] }] })).toEqual(["receipt.discount"])
    expect(bare({ le: [{ add: [TOTAL, D] }, { const: 9 }] })).toEqual(["receipt.discount"])
  })

  it("refuses the type number", () => {
    expect(bare({ present: D }, [field("discount", "Discount", "number")])).toEqual(["receipt.discount"])
  })

  it("allows taken_off, present and missing", () => {
    expect(bare({ and: [
      { if: [{ present: D }, { eq: [TOTAL, { sub: [{ field: "receipt.subtotal" }, { taken_off: D }] }] }] },
      { if: [{ missing: D }, { le: [TOTAL, { const: 5 }] }] },
    ] })).toEqual([])
  })

  it("looks at columns, and at the filter of a sum", () => {
    const lines: Field = { name: "receipt.lines", type: "table", description: "Items", itemColumn: "item", columns: [
      { name: "item", type: "text", description: "item" },
      { name: "off", type: "money", description: "Discount on the line" },
      { name: "amount", type: "money", description: "amount" },
    ] }
    const sum = (col: string, where?: Expr) => ({ sum: { table: "receipt.lines", col, where } })
    expect(bare({ le: [sum("off"), { const: 1 }] }, [lines])).toEqual(["receipt.off"])
    expect(bare({ every: { table: "receipt.lines", check: { le: [{ col: "off" }, { col: "amount" }] } } }, [lines])).toEqual(["receipt.off"])
    expect(bare({ le: [{ taken_off: sum("off") }, sum("amount")] }, [lines])).toEqual([])
    expect(bare({ le: [{ taken_off: sum("off", { gt: [{ col: "off" }, { const: 0 }] }) }, { const: 1 }] }, [lines])).toEqual(["receipt.off"])
  })

  it.each(["Rebate", "Gift voucher", "Coupon", "Amount taken off", "Diskon", "Potongan harga", "Descuento", "Remise", "Rabatt",
    "割引", "LESS DISCOUNT", "Total discount", 'the amount printed beside the words "DISCOUNT 10%"'])("knows %s", (words) => {
    expect(bare({ le: [{ field: "receipt.x" }, { const: 1 }] }, [field("x", words)])).toEqual(["receipt.x"])
  })

  it("takes a named discount for one whatever its words are", () => {
    expect(bare({ le: [{ field: "receipt.also_member_save" }, { const: 1 }] }, [field("also_member_save", "MEMBER SAVE")],
      ["receipt.also_member_save"])).toEqual(["receipt.also_member_save"])
  })

  it.each([
    ["discounted_price", "Discounted price", "money"],
    ["total_after_discount", "Total after discount", "money"],
    ["total", "Total before the discount", "money"],
    ["price", "Discount price", "money"],
    ["total", "Total (incl. discounts)", "money"],
    ["rate", "Discount percentage", "number"],
    ["n", "Number of vouchers", "number"],
    ["total", "Office supplies total", "money"],
  ] as const)("does not take %s, %s, for a discount", (name, words, type) => {
    expect(bare({ le: [{ field: `receipt.${name}` }, { const: 1 }] }, [field(name, words, type)])).toEqual([])
  })
})
