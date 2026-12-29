/** Invented people, firms and papers. Used only with VITE_MOCK=1. */
import type {
  Cell,
  Evaluation,
  Explanation,
  Expr,
  MatchSet,
  Readings,
  AskAnswer,
  TableReading,
  Verdict,
  WorkedExample,
  WorkflowDefinition,
} from "@shared/types"
import type { Paper } from "./paper"

export const found = (
  value: Cell["value"],
  source = String(value),
  page = 1
): Cell => ({ status: "found", value, source, page })
const none = (
  status: "missing" | "unreadable" | "ambiguous",
  source: string | null = null
): Cell => ({ status, value: null, source, page: 1 })
const table = (
  columns: string[],
  rows: (Cell["value"] | Cell)[][],
  complete = true,
  note?: string
): TableReading => ({
  complete,
  note,
  rows: rows.map((row) =>
    Object.fromEntries(
      row.map((v, i) => [
        columns[i]!,
        v !== null && typeof v === "object" ? v : found(v),
      ])
    )
  ),
})

export interface Scenario {
  files: { name: string; document: string; paper: Paper }[]
  readings: Readings
  matches?: MatchSet[]
  answers?: AskAnswer[]
  evaluation: Evaluation
  explanation: Explanation
}
export interface MockWorkflow {
  id: string
  definition: WorkflowDefinition
  explanation: string[]
  examples: WorkedExample[]
  scenarios: Record<Verdict, Scenario>
}

const both = (a: Expr, b: Expr): Expr => ({ and: [a, b] })
const evaluation = (
  verdict: Verdict,
  reason: string,
  findings: [Verdict, string, string[], boolean?][]
): Evaluation => ({
  verdict,
  reason,
  findings: findings.map(([v, text, refs, opinion]) => ({
    verdict: v,
    text,
    refs,
    ...(opinion ? { opinion } : {}),
  })),
})

// ------------------------------------------------------------ leave form
const leavePaper = (days: string, manager: string | null): Paper => ({
  org: "Marlow Street Primary School",
  title: "Leave request",
  tilt: -0.6,
  lines: [
    ["Employee", "Hannah Osei"],
    ["Type of leave", "Annual leave"],
    ["First day", "9 February 2027"],
    ["Last day", "13 February 2027"],
    ["Days asked for", days],
    ["Cover arranged with", "Tom Whitlock"],
  ],
  signatures: [
    ["Employee", "Hannah Osei"],
    ["Line manager", manager],
  ],
})
const leaveCells = (days: Cell, manager: Cell): Readings => ({
  missingDocuments: [],
  tables: {},
  cells: {
    "form.employee": found("Hannah Osei"),
    "form.first_day": found("2027-02-09", "9 February 2027"),
    "form.last_day": found("2027-02-13", "13 February 2027"),
    "form.days": days,
    "form.employee_signed": found(true, "Hannah Osei"),
    "form.manager_signed": manager,
  },
})
const leaveFiles = (paper: Paper) => [
  { name: "leave-hannah-osei.jpg", document: "form", paper },
]
const leave: MockWorkflow = {
  id: "wf_leave",
  definition: {
    name: "Leave requests",
    sentence:
      "A leave form passes when the days asked for match the first and last day, and both the employee and the line manager have signed it.",
    documents: [
      {
        key: "form",
        label: "Leave form",
        description:
          "A form titled Leave request with a first day, a last day and two signature lines.",
      },
    ],
    fields: [
      { name: "form.employee", type: "text", description: "Employee name" },
      {
        name: "form.first_day",
        type: "date",
        description: "First day of leave",
      },
      { name: "form.last_day", type: "date", description: "Last day of leave" },
      { name: "form.days", type: "number", description: "Days asked for" },
      {
        name: "form.employee_signed",
        type: "boolean",
        description: "Signed by the employee",
      },
      {
        name: "form.manager_signed",
        type: "boolean",
        description: "Signed by the line manager",
      },
    ],
    formula: {
      and: [
        {
          eq: [
            { field: "form.days" },
            {
              add: [
                {
                  days: [
                    { field: "form.first_day" },
                    { field: "form.last_day" },
                  ],
                },
                { const: 1 },
              ],
            },
          ],
        },
        { is_true: { field: "form.employee_signed" } },
        { is_true: { field: "form.manager_signed" } },
      ],
    },
    actions: [
      {
        id: "a1",
        when: ["pass"],
        type: "webhook",
        target: "https://hr.marlowstreet.example/hooks/leave",
      },
      {
        id: "a2",
        when: ["problem", "not_sure"],
        type: "email",
        target: "office@marlowstreet.example",
        subject: "{{workflow}}: {{verdict}}",
        body: "{{reason}}\n\n{{link}}",
      },
    ],
  },
  explanation: [
    "Days asked for must equal the number of days from the first day to the last day, counting both.",
    "The employee must have signed.",
    "The line manager must have signed.",
    "If any of these cannot be read, the answer is not sure.",
  ],
  examples: [
    {
      description:
        "9 to 13 February, 5 days asked for, both signatures present.",
      verdict: "pass",
    },
    {
      description:
        "9 to 13 February, 6 days asked for, both signatures present.",
      verdict: "problem",
    },
    {
      description:
        "Dates and days agree, but the manager's signature line is covered.",
      verdict: "not_sure",
    },
  ],
  scenarios: {
    pass: {
      files: leaveFiles(leavePaper("5", "R. Adeyemi")),
      readings: leaveCells(found(5), found(true, "R. Adeyemi")),
      evaluation: evaluation(
        "pass",
        "The days match the dates and both people signed.",
        [
          ["pass", "Days asked for: 5, and the dates make 5.", ["form.days"]],
          [
            "pass",
            "Signed by the employee and the line manager.",
            ["form.employee_signed", "form.manager_signed"],
          ],
        ]
      ),
      explanation: {
        kind: "none",
        summary: "Nothing went wrong. The form met every part of the rule.",
        suggestion: "No change is needed.",
      },
    },
    problem: {
      files: leaveFiles(leavePaper("6", null)),
      readings: leaveCells(found(6), found(false, null as unknown as string)),
      evaluation: evaluation(
        "problem",
        "Days asked for: 6, but the dates make 5.",
        [
          [
            "problem",
            "Days asked for: 6, but the dates make 5.",
            ["form.days"],
          ],
          [
            "problem",
            "The line manager has not signed.",
            ["form.manager_signed"],
          ],
          ["pass", "The employee has signed.", ["form.employee_signed"]],
        ]
      ),
      explanation: {
        kind: "rule",
        summary:
          "The form asks for 6 days, but 9 to 13 February is 5 days when both ends are counted. The manager's line is also empty.",
        suggestion:
          "Ask Hannah to correct the number of days and get the form signed. If your school counts days differently, change the rule.",
      },
    },
    not_sure: {
      files: leaveFiles({
        ...leavePaper("5", "R. A"),
        smudge: { x: 530, y: 885 },
      }),
      readings: leaveCells(found(5), none("unreadable")),
      evaluation: evaluation(
        "not_sure",
        "The line manager's signature could not be read.",
        [
          [
            "not_sure",
            "The line manager's signature could not be read.",
            ["form.manager_signed"],
          ],
          ["pass", "Days asked for: 5, and the dates make 5.", ["form.days"]],
        ]
      ),
      explanation: {
        kind: "unreadable",
        summary:
          "Something covers the line manager's signature, so the app could not tell whether it was signed.",
        suggestion:
          "Take a new photo with the whole form visible, or look at the paper and set the answer yourself.",
      },
    },
  },
}

// --------------------------------------------------------- expense claim
const claimRows = [
  ["Train to Leeds", 64.5],
  ["Hotel, 2 nights", 212],
  ["Dinner with client", 48.2],
] as const
const money = (n: number) => n.toFixed(2)
const claimPaper: Paper = {
  org: "Fenwick & Lowe Surveyors",
  title: "Expense claim",
  lines: [
    ["Name", "Idris Kaplan"],
    ["Trip", "Leeds site visit, 3 to 5 March"],
    ["Total claimed", "GBP 324.70"],
  ],
  table: {
    head: ["Item", "Amount"],
    rows: claimRows.map(([a, b]) => [a, money(b)]),
  },
  signatures: [["Claimant", "I. Kaplan"]],
}
const receiptPaper = (rows: string[][]): Paper => ({
  org: "Scanned receipts",
  title: "Receipts, March",
  tilt: 0.9,
  table: { head: ["Receipt for", "Paid"], rows },
})
const expense = (
  receipts: (Cell["value"] | Cell)[][],
  complete = true,
  note?: string
): Readings => ({
  missingDocuments: [],
  cells: {
    "claim.name": found("Idris Kaplan"),
    "claim.total": found(324.7, "GBP 324.70"),
  },
  tables: {
    "claim.items": table(
      ["item", "amount"],
      claimRows.map(([a, b]) => [a, found(b, money(b))])
    ),
    "receipts.items": table(["item", "paid"], receipts, complete, note),
  },
})
const expenseFiles = (rows: string[][]) => [
  { name: "claim-march.pdf", document: "claim", paper: claimPaper },
  { name: "receipts p1.jpg", document: "receipts", paper: receiptPaper(rows) },
]
const claims: MockWorkflow = {
  id: "wf_expenses",
  definition: {
    name: "Expense claims",
    sentence:
      "Every item on the claim needs a receipt for at least the same amount, and the items must add up to the total.",
    documents: [
      {
        key: "claim",
        label: "Claim form",
        description: "A form listing expenses with one total.",
      },
      {
        key: "receipts",
        label: "Receipts",
        description:
          "Shop, hotel or travel receipts, often several on one page.",
      },
    ],
    fields: [
      {
        name: "claim.name",
        type: "text",
        description: "Name of the person claiming",
      },
      { name: "claim.total", type: "money", description: "Total claimed" },
      {
        name: "claim.items",
        type: "table",
        description: "Claimed items",
        itemColumn: "item",
        columns: [
          { name: "item", type: "text", description: "Item" },
          { name: "amount", type: "money", description: "Amount claimed" },
        ],
      },
      {
        name: "receipts.items",
        type: "table",
        description: "Receipts",
        itemColumn: "item",
        columns: [
          { name: "item", type: "text", description: "Receipt for" },
          { name: "paid", type: "money", description: "Amount paid" },
        ],
      },
    ],
    formula: both(
      {
        eq: [
          { sum: { table: "claim.items", col: "amount" } },
          { field: "claim.total" },
        ],
        allow: { abs: 0.01 },
      },
      {
        every: {
          table: "claim.items",
          check: both(
            { has_match: { table: "receipts.items" } },
            {
              le: [
                { col: "amount" },
                { matched: { table: "receipts.items", col: "paid" } },
              ],
            }
          ),
        },
      }
    ),
    actions: [
      {
        id: "a1",
        when: ["problem"],
        type: "email",
        target: "accounts@fenwicklowe.example",
        subject: "Expense claim needs a look",
        body: "{{reason}}\n\n{{link}}",
      },
    ],
  },
  explanation: [
    "The claimed items must add up to the total claimed, give or take 0.01.",
    "Every claimed item must also be on the receipts.",
    "For every claimed item, the amount claimed must be no more than the amount paid.",
  ],
  examples: [
    {
      description: "Three items, three receipts, amounts equal, total correct.",
      verdict: "pass",
    },
    {
      description: "Dinner claimed at 48.20, receipt shows 38.20.",
      verdict: "problem",
    },
    {
      description: "One receipt is cut off at the edge of the photo.",
      verdict: "not_sure",
    },
  ],
  scenarios: {
    pass: {
      files: expenseFiles([
        ["LNER rail ticket, Leeds", "64.50"],
        ["Queens Hotel", "212.00"],
        ["Bistro Marcel", "48.20"],
      ]),
      readings: expense([
        ["LNER rail ticket, Leeds", found(64.5, "64.50")],
        ["Queens Hotel", found(212, "212.00")],
        ["Bistro Marcel", found(48.2, "48.20")],
      ]),
      matches: [
        {
          from: "claim.items",
          to: "receipts.items",
          pairs: [0, 1, 2].map((n) => ({ from: n, to: [n], sure: true })),
        },
      ],
      evaluation: evaluation(
        "pass",
        "All 3 items have a receipt and the total is right.",
        [
          ["pass", "The items add up to 324.70.", ["claim.total"]],
          [
            "pass",
            "All 3 items have a receipt for at least the same amount.",
            ["claim.items"],
          ],
        ]
      ),
      explanation: {
        kind: "none",
        summary: "Nothing went wrong. Every item had a receipt.",
        suggestion: "No change is needed.",
      },
    },
    problem: {
      files: expenseFiles([
        ["Queens Hotel", "212.00"],
        ["Bistro Marcel", "38.20"],
        ["LNER rail ticket, Leeds", "64.50"],
      ]),
      readings: expense([
        ["Queens Hotel", found(212, "212.00")],
        ["Bistro Marcel", found(38.2, "38.20")],
        ["LNER rail ticket, Leeds", found(64.5, "64.50")],
      ]),
      matches: [
        {
          from: "claim.items",
          to: "receipts.items",
          pairs: [
            { from: 0, to: [2], sure: true },
            { from: 1, to: [0], sure: true },
            { from: 2, to: [1], sure: true },
          ],
        },
      ],
      evaluation: evaluation(
        "problem",
        "Dinner with client: claimed 48.20, receipt shows 38.20.",
        [
          [
            "problem",
            "Dinner with client: claimed 48.20, receipt shows 38.20.",
            ["claim.items[2].amount", "receipts.items[1].paid"],
          ],
          ["pass", "The items add up to 324.70.", ["claim.total"]],
        ]
      ),
      explanation: {
        kind: "rule",
        summary:
          "The dinner was claimed at 48.20 but its receipt shows 38.20. The other two items match their receipts.",
        suggestion:
          "Ask Idris whether a tip was added. If tips are allowed, change the rule to allow a small difference.",
      },
    },
    not_sure: {
      files: expenseFiles([
        ["LNER rail ticket, Leeds", "64.50"],
        ["Queens Hotel", "212.00"],
      ]),
      readings: expense(
        [
          ["LNER rail ticket, Leeds", found(64.5, "64.50")],
          ["Queens Hotel", found(212, "212.00")],
        ],
        false,
        "The page is cut off below the second receipt."
      ),
      matches: [
        {
          from: "claim.items",
          to: "receipts.items",
          pairs: [
            { from: 0, to: [0], sure: true },
            { from: 1, to: [1], sure: false },
            { from: 2, to: [], sure: true },
          ],
        },
      ],
      evaluation: evaluation(
        "not_sure",
        "Dinner with client: no receipt found, but the receipts page may be cut off.",
        [
          [
            "not_sure",
            "Dinner with client: no receipt found, but the receipts page may be cut off.",
            ["claim.items[2].item"],
          ],
          [
            "not_sure",
            "Hotel, 2 nights may be the same as Queens Hotel.",
            ["claim.items[1].item"],
          ],
          ["pass", "The items add up to 324.70.", ["claim.total"]],
        ]
      ),
      explanation: {
        kind: "reading",
        summary:
          "The receipts photo stops after the second receipt, so a missing dinner receipt proves nothing.",
        suggestion: "Send the receipts again with the whole page in view.",
      },
    },
  },
}

// ------------------------------------------------------ rental agreement
const rentPaper = (deposit: string): Paper => ({
  org: "Private residential tenancy",
  title: "Rental agreement",
  lines: [
    ["Landlord", "Beatriz Moura"],
    ["Tenant", "Callum Reyes"],
    ["Address", "14 Quay Terrace, Flat 2"],
    ["Rent each month", "1,150.00"],
    ["Deposit", deposit],
    ["Start date", "1 March 2027"],
    ["Notice period", "2 months"],
  ],
  text: [
    "7. The landlord may enter the property to inspect or repair it,",
    "    after giving the tenant at least 24 hours written notice.",
    "8. The tenant keeps the garden in a reasonable state.",
  ],
  signatures: [
    ["Landlord", "B. Moura"],
    ["Tenant", "Callum Reyes"],
  ],
})
const rent = (deposit: Cell): Readings => ({
  missingDocuments: [],
  tables: {},
  cells: {
    "agreement.landlord": found("Beatriz Moura"),
    "agreement.tenant": found("Callum Reyes"),
    "agreement.rent": found(1150, "1,150.00"),
    "agreement.deposit": deposit,
    "agreement.start": found("2027-03-01", "1 March 2027"),
    "agreement.tenant_signed": found(true, "Callum Reyes"),
  },
})
const rentFiles = (deposit: string) => [
  {
    name: "quay-terrace-agreement p1.jpg",
    document: "agreement",
    paper: rentPaper(deposit),
  },
]
const entry = (answer: AskAnswer["answer"]): AskAnswer[] => [
  {
    id: "entry",
    answer,
    reason: "Clause 7 asks for at least 24 hours written notice before entry.",
    evidence: "after giving the tenant at least 24 hours written notice",
  },
]
const rental: MockWorkflow = {
  id: "wf_rental",
  definition: {
    name: "Rental agreements",
    sentence:
      "The agreement names a landlord and a tenant, the deposit is no more than two months' rent, the tenant has signed, and the landlord must give notice before entering.",
    documents: [
      {
        key: "agreement",
        label: "Rental agreement",
        description:
          "A tenancy contract with a landlord, a tenant, rent and clauses.",
      },
    ],
    fields: [
      { name: "agreement.landlord", type: "text", description: "Landlord" },
      { name: "agreement.tenant", type: "text", description: "Tenant" },
      { name: "agreement.rent", type: "money", description: "Rent each month" },
      { name: "agreement.deposit", type: "money", description: "Deposit" },
      { name: "agreement.start", type: "date", description: "Start date" },
      {
        name: "agreement.tenant_signed",
        type: "boolean",
        description: "Signed by the tenant",
      },
    ],
    formula: {
      and: [
        { present: { field: "agreement.landlord" } },
        { present: { field: "agreement.tenant" } },
        {
          le: [
            { field: "agreement.deposit" },
            { mul: [{ field: "agreement.rent" }, { const: 2 }] },
          ],
        },
        { is_true: { field: "agreement.tenant_signed" } },
        {
          ask: {
            id: "entry",
            documents: ["agreement"],
            question: "Must the landlord give notice before entering?",
          },
        },
      ],
    },
    actions: [],
  },
  explanation: [
    "The landlord and the tenant must both be named.",
    "The deposit must be no more than 2 times the monthly rent.",
    "The tenant must have signed.",
    "AI opinion: must the landlord give notice before entering? The answer has to be yes.",
  ],
  examples: [
    {
      description: "Rent 1,000, deposit 2,000, signed, 24 hours notice.",
      verdict: "pass",
    },
    {
      description: "Rent 1,000, deposit 2,500, signed, 24 hours notice.",
      verdict: "problem",
    },
    {
      description: "Everything agrees, but nothing is said about entering.",
      verdict: "not_sure",
    },
  ],
  scenarios: {
    pass: {
      files: rentFiles("2,300.00"),
      readings: rent(found(2300, "2,300.00")),
      answers: entry("yes"),
      evaluation: evaluation(
        "pass",
        "The agreement meets every part of the rule.",
        [
          [
            "pass",
            "Deposit 2,300 is no more than 2 times the rent of 1,150.",
            ["agreement.deposit", "agreement.rent"],
          ],
          ["pass", "The landlord must give notice before entering.", [], true],
        ]
      ),
      explanation: {
        kind: "none",
        summary: "Nothing went wrong.",
        suggestion: "No change is needed.",
      },
    },
    problem: {
      files: rentFiles("3,450.00"),
      readings: rent(found(3450, "3,450.00")),
      answers: entry("yes"),
      evaluation: evaluation(
        "problem",
        "Deposit 3,450 is more than 2 times the rent of 1,150.",
        [
          [
            "problem",
            "Deposit 3,450 is more than 2 times the rent of 1,150.",
            ["agreement.deposit", "agreement.rent"],
          ],
          ["pass", "The landlord must give notice before entering.", [], true],
        ]
      ),
      explanation: {
        kind: "rule",
        summary: "The deposit is three months of rent. Your rule allows two.",
        suggestion: "Ask the landlord to lower the deposit to 2,300 or less.",
      },
    },
    not_sure: {
      files: rentFiles("2.300"),
      readings: rent(none("ambiguous", "2.300")),
      answers: entry("yes"),
      evaluation: evaluation(
        "not_sure",
        'The deposit is printed as "2.300", which can be read two ways.',
        [
          [
            "not_sure",
            'The deposit is printed as "2.300", which can be read two ways.',
            ["agreement.deposit"],
          ],
          ["pass", "The landlord must give notice before entering.", [], true],
        ]
      ),
      explanation: {
        kind: "reading",
        summary:
          '"2.300" could mean 2300 or 2.3, and nothing else on the page settles it.',
        suggestion: "Look at the paper and type the right deposit.",
      },
    },
  },
}

// -------------------------------------------------------- delivery check
const goods = [
  ["Cement bag 50 kg", 100],
  ["Steel rod 12 mm", 240],
  ["River sand, tonne", 6],
] as const
const orderPaper: Paper = {
  org: "Harbour Yard Builders",
  title: "Purchase order 4471",
  lines: [
    ["Supplier", "Oakline Supplies"],
    ["Order date", "2 December 2026"],
  ],
  table: {
    head: ["Item", "Ordered"],
    rows: goods.map(([a, b]) => [a, String(b)]),
  },
  signatures: [["Ordered by", "M. Dube"]],
}
const notePaper = (rows: string[][], smudge?: Paper["smudge"]): Paper => ({
  org: "Oakline Supplies",
  title: "Delivery note",
  tilt: 0.8,
  smudge,
  lines: [
    ["Your order", "4471"],
    ["Delivered", "11 December 2026"],
  ],
  table: { head: ["Goods", "Delivered"], rows },
  signatures: [["Received by", "K. Lindqvist"]],
})
const deliveryRead = (
  rows: (Cell["value"] | Cell)[][],
  complete = true,
  note?: string
): Readings => ({
  missingDocuments: [],
  cells: { "order.number": found("4471"), "note.order": found("4471") },
  tables: {
    "order.items": table(
      ["item", "qty"],
      goods.map(([a, b]) => [a, b])
    ),
    "note.items": table(["item", "qty"], rows, complete, note),
  },
})
const deliveryFiles = (rows: string[][], smudge?: Paper["smudge"]) => [
  { name: "order-4471.pdf", document: "order", paper: orderPaper },
  {
    name: "delivery-note.jpg",
    document: "note",
    paper: notePaper(rows, smudge),
  },
]
const pairs = [
  { from: 0, to: [1], sure: true },
  { from: 1, to: [0], sure: true },
  { from: 2, to: [2], sure: true },
]
const delivery: MockWorkflow = {
  id: "wf_delivery",
  definition: {
    name: "Delivery against order",
    sentence:
      "Everything we ordered must arrive in the ordered quantity, and the delivery note must carry our order number.",
    documents: [
      {
        key: "order",
        label: "Purchase order",
        description:
          "Our own order, with an order number and ordered quantities.",
      },
      {
        key: "note",
        label: "Delivery note",
        description:
          "The supplier's note that came with the goods, signed by whoever received them.",
      },
    ],
    fields: [
      { name: "order.number", type: "text", description: "Order number" },
      {
        name: "note.order",
        type: "text",
        description: "Order number on the note",
      },
      {
        name: "order.items",
        type: "table",
        description: "Ordered items",
        itemColumn: "item",
        columns: [
          { name: "item", type: "text", description: "Item" },
          { name: "qty", type: "number", description: "Ordered" },
        ],
      },
      {
        name: "note.items",
        type: "table",
        description: "Delivered items",
        itemColumn: "item",
        columns: [
          { name: "item", type: "text", description: "Goods" },
          { name: "qty", type: "number", description: "Delivered" },
        ],
      },
    ],
    formula: both(
      { eq: [{ field: "order.number" }, { field: "note.order" }] },
      {
        every: {
          table: "order.items",
          check: {
            eq: [
              { col: "qty" },
              { matched: { table: "note.items", col: "qty" } },
            ],
          },
        },
      }
    ),
    actions: [
      {
        id: "a1",
        when: ["problem"],
        type: "email",
        target: "yard@harbouryard.example",
        subject: "Short delivery",
        body: "{{reason}}\n\n{{link}}",
      },
      {
        id: "a2",
        when: ["pass", "problem", "not_sure"],
        type: "webhook",
        target: "https://stock.harbouryard.example/papercheck",
      },
    ],
  },
  explanation: [
    "The order number on the delivery note must be the same as on the purchase order.",
    "For every ordered item, the delivered quantity must equal the ordered quantity.",
  ],
  examples: [
    {
      description: "Same order number, every quantity equal.",
      verdict: "pass",
    },
    {
      description: "100 cement bags ordered, 90 delivered.",
      verdict: "problem",
    },
    {
      description: "A quantity on the delivery note is covered by a stain.",
      verdict: "not_sure",
    },
  ],
  scenarios: {
    pass: {
      files: deliveryFiles([
        ["12mm steel rods", "240"],
        ["Cement 50kg", "100"],
        ["Sand (river) t", "6"],
      ]),
      readings: deliveryRead([
        ["12mm steel rods", 240],
        ["Cement 50kg", 100],
        ["Sand (river) t", 6],
      ]),
      matches: [{ from: "order.items", to: "note.items", pairs }],
      evaluation: evaluation(
        "pass",
        "All 3 ordered items arrived in the ordered quantity.",
        [
          [
            "pass",
            "Order number 4471 is on both papers.",
            ["order.number", "note.order"],
          ],
          [
            "pass",
            "All 3 ordered items arrived in the ordered quantity.",
            ["order.items"],
          ],
        ]
      ),
      explanation: {
        kind: "none",
        summary: "Nothing went wrong.",
        suggestion: "No change is needed.",
      },
    },
    problem: {
      files: deliveryFiles([
        ["12mm steel rods", "240"],
        ["Cement 50kg", "90"],
        ["Sand (river) t", "6"],
      ]),
      readings: deliveryRead([
        ["12mm steel rods", 240],
        ["Cement 50kg", 90],
        ["Sand (river) t", 6],
      ]),
      matches: [{ from: "order.items", to: "note.items", pairs }],
      evaluation: evaluation(
        "problem",
        "Cement bag 50 kg: ordered 100, delivered 90.",
        [
          [
            "problem",
            "Cement bag 50 kg: ordered 100, delivered 90.",
            ["order.items[0].qty", "note.items[1].qty"],
          ],
          [
            "pass",
            "Order number 4471 is on both papers.",
            ["order.number", "note.order"],
          ],
        ]
      ),
      explanation: {
        kind: "rule",
        summary:
          "Ten cement bags did not arrive. The note says 90 and the order says 100.",
        suggestion: "Ask Oakline Supplies about the missing 10 bags.",
      },
    },
    not_sure: {
      files: deliveryFiles(
        [
          ["12mm steel rods", "240"],
          ["Cement 50kg", "1"],
          ["Sand (river) t", "6"],
        ],
        { x: 640, y: 401 }
      ),
      readings: deliveryRead([
        ["12mm steel rods", 240],
        ["Cement 50kg", none("unreadable")],
        ["Sand (river) t", 6],
      ]),
      matches: [
        {
          from: "order.items",
          to: "note.items",
          pairs: [pairs[0]!, pairs[1]!, { from: 2, to: [2], sure: false }],
        },
      ],
      evaluation: evaluation(
        "not_sure",
        "Cement bag 50 kg: the delivered quantity could not be read.",
        [
          [
            "not_sure",
            "Cement bag 50 kg: the delivered quantity could not be read.",
            ["note.items[1].qty"],
          ],
          [
            "pass",
            "Order number 4471 is on both papers.",
            ["order.number", "note.order"],
          ],
        ]
      ),
      explanation: {
        kind: "unreadable",
        summary: "A stain covers the delivered number of cement bags.",
        suggestion:
          "Count the bags, then type the right number and set the answer.",
      },
    },
  },
}

export const mockWorkflows = [leave, claims, rental, delivery]
