/** Five very different whole workflows, used by several tests. */
import type { Expr, WorkflowDefinition } from "@shared/types"

const base = { actions: [] }

export const leave: WorkflowDefinition = {
  ...base, name: "Leave form",
  sentence: "Leave must be asked for 7 days ahead, be at most 10 days, have the right number of days and be signed.",
  documents: [{ key: "form", label: "Leave form", description: "A form asking for days off" }],
  fields: [
    { name: "form.start_date", type: "date", description: "first day of leave" },
    { name: "form.end_date", type: "date", description: "last day of leave" },
    { name: "form.days_requested", type: "number", description: "days requested" },
    { name: "form.signed", type: "boolean", description: "employee signature" },
  ],
  formula: { and: [
    { ge: [{ days: [{ today: true }, { field: "form.start_date" }] }, { const: 7 }] },
    { eq: [{ add: [{ days: [{ field: "form.start_date" }, { field: "form.end_date" }] }, { const: 1 }] }, { field: "form.days_requested" }] },
    { le: [{ field: "form.days_requested" }, { const: 10 }] },
    { is_true: { field: "form.signed" } },
  ] },
}

export const expense: WorkflowDefinition = {
  ...base, name: "Expense claim",
  sentence: "The lines must add up to the total, use allowed categories, and anything over 500 needs a receipt number.",
  documents: [{ key: "claim", label: "Expense claim", description: "A list of money spent" }],
  fields: [
    { name: "claim.total", type: "money", description: "claimed total" },
    { name: "claim.items", type: "table", description: "money spent", itemColumn: "what", columns: [
      { name: "what", type: "text", description: "what was bought" },
      { name: "category", type: "text", description: "category" },
      { name: "amount", type: "money", description: "amount spent" },
      { name: "receipt", type: "text", description: "receipt number" },
    ] },
  ],
  formula: { and: [
    { eq: [{ sum: { table: "claim.items", col: "amount" } }, { field: "claim.total" }] },
    { every: { table: "claim.items", check: { and: [
      { in: [{ col: "category" }, { const: ["Travel", "Meals", "Hotel"] }] },
      { if: [{ gt: [{ col: "amount" }, { const: 500 }] }, { present: { col: "receipt" } }] },
    ] } } },
  ] },
}

export const rental: WorkflowDefinition = {
  ...base, name: "Rental agreement",
  sentence: "The deposit is at most two months of rent, the landlord has signed, and pets are allowed.",
  documents: [{ key: "lease", label: "Rental agreement", description: "A contract to rent a home" }],
  fields: [
    { name: "lease.rent", type: "money", description: "monthly rent" },
    { name: "lease.deposit", type: "money", description: "deposit" },
    { name: "lease.landlord_signature", type: "text", description: "signature of the landlord" },
  ],
  formula: { and: [
    { le: [{ field: "lease.deposit" }, { mul: [{ field: "lease.rent" }, { const: 2 }] }] },
    { present: { field: "lease.landlord_signature" } },
    { ask: { id: "pets", documents: ["lease"], question: "Does the agreement allow the tenant to keep a pet?" } },
  ] },
}

const lines = (key: string, label: string, verb: string) => ({
  name: `${key}.lines`, type: "table" as const, description: `lines of the ${label}`, itemColumn: "item",
  columns: [
    { name: "item", type: "text" as const, description: `item ${verb}` },
    { name: "qty", type: "number" as const, description: verb },
    ...(key === "delivery" ? [] : [{ name: "unit_price", type: "money" as const, description: `price ${verb}` }]),
  ],
})
export const bill: WorkflowDefinition = {
  ...base, name: "Order, delivery and bill",
  sentence: "Pay only for what was ordered and delivered, at the ordered price.",
  documents: [
    { key: "order", label: "Purchase order", description: "What we asked for" },
    { key: "delivery", label: "Delivery note", description: "What arrived" },
    { key: "bill", label: "Supplier bill", description: "What we are asked to pay" },
  ],
  fields: [lines("order", "order", "ordered"), lines("delivery", "delivery note", "delivered"), lines("bill", "bill", "billed")],
  formula: { every: { table: "bill.lines", check: { and: [
    { has_match: { table: "order.lines" } },
    { has_match: { table: "delivery.lines" } },
    { le: [{ col: "qty" }, { matched: { table: "delivery.lines", col: "qty" } }] },
    { le: [{ col: "unit_price" }, { matched: { table: "order.lines", col: "unit_price" } }] },
  ] } } } satisfies Expr,
}

export const freezer: WorkflowDefinition = {
  ...base, name: "Freezer log",
  sentence: "At most one reading may be warmer than -18, none warmer than -10, and there must be at least 3 readings.",
  documents: [{ key: "log", label: "Freezer log", description: "Temperatures written down during the day" }],
  fields: [{ name: "log.readings", type: "table", description: "temperature readings", itemColumn: "time", columns: [
    { name: "time", type: "text", description: "time of the reading" },
    { name: "temp", type: "number", description: "temperature" },
  ] }],
  formula: { and: [
    { ge: [{ count: { table: "log.readings" } }, { const: 3 }] },
    { le: [{ count: { table: "log.readings", where: { gt: [{ col: "temp" }, { const: -18 }] } } }, { const: 1 }] },
    { not: { some: { table: "log.readings", check: { gt: [{ col: "temp" }, { const: -10 }] } } } },
  ] },
}

export const ALL = { leave, expense, rental, bill, freezer }
