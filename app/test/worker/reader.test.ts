import { describe, expect, it } from "vitest"
import type { WorkflowDefinition } from "../../shared/types"
import {
  answerAsk,
  matchRows,
  mergePages,
  readPage,
  sortDocuments,
} from "../../worker/reader"
import {
  billDef,
  formDef,
  image,
  page,
  Raw,
  scripted,
  type Printed,
} from "./helpers"

type Schema = {
  properties: Record<string, Schema>
  items: Schema
  type: unknown
}
const IGNORES =
  /ignore[^.]*instruction|instruction[^.]*(ignore|not (follow|obey)|never (follow|obey))/i
const spare = formDef()
spare.fields.push({
  name: "form.zebra",
  type: "text",
  description: "the striped animal in the corner",
})

const read = (
  model: Parameters<typeof readPage>[0],
  def: WorkflowDefinition,
  document = "form",
  n = 1
) => readPage(model, def, { document, page: n, image: image(n) })
/** Reads the given answers as pages 1, 2, ... of one document and merges them. */
async function merged(
  def: WorkflowDefinition,
  answers: unknown[],
  document = "form"
) {
  const model = scripted({ read: (_, n) => answers[n] })
  const pages = []
  for (let i = 0; i < answers.length; i++)
    pages.push(await read(model, def, document, i + 1))
  return mergePages(def, pages)
}
const total = (p: Printed) => page({ "form.signed": "yes", "form.total": p })
const row = (item: string, qty: string) => ({ item, qty })

describe("the reading request", () => {
  it("sends one image and asks only for fields the formula needs", async () => {
    const model = scripted({ read: () => total("90.00") })
    await read(model, spare)
    expect(model.calls).toHaveLength(1)
    const [r] = model.calls
    expect(r.images).toEqual([image(1)])
    expect(r.tag).toBe("read:form")
    const sent = r.prompt + JSON.stringify(r.schema)
    expect(sent).toContain("form.total")
    expect(sent).toContain("the total on the form")
    expect(sent).not.toMatch(/zebra|striped animal/)
  })
  it("asks only for fields of that kind of paper", async () => {
    const model = scripted({ read: () => page({}, { "bill.items": [] }) })
    await read(model, billDef(), "bill")
    const schema = JSON.stringify(model.calls[0].schema)
    expect(schema).toContain("bill.items")
    expect(schema).not.toContain("note.items")
  })
  it("asks for a status and the printed text, never a JSON number", async () => {
    const model = scripted({ read: () => total("90.00") })
    await read(model, formDef())
    const schema = model.calls[0].schema as Schema
    const cell = JSON.stringify(
      schema.properties.fields.properties["form.total"]
    )
    for (const s of [
      "found",
      "missing",
      "unreadable",
      "ambiguous",
      "string",
      "null",
    ])
      expect(cell).toContain(`"${s}"`)
    expect(cell).not.toMatch(/"(number|integer)"/)
  })
  it("asks for doubt about each table, after its rows, and never about the page", async () => {
    const model = scripted({
      read: () => page({}, { "bill.items": [row("Cement", "10")] }),
    })
    await read(model, billDef(), "bill")
    const [{ prompt, schema }] = model.calls
    const { properties } = schema as Schema
    expect(Object.keys(properties)).toEqual(["fields", "tables"])
    const table = properties.tables.properties["bill.items"].properties
    expect(Object.keys(table)).toEqual(["rows", "doubt", "status"])
    expect(JSON.stringify(table.status)).toMatch(
      /"found".*"missing".*"unreadable"/
    )
    expect(prompt).toMatch(/ignore damage anywhere else[^.]*shop name/i)
    expect(prompt).not.toMatch(/page_complete|page_note/)
  })
  it("does not ask for tables when the rule has none: the real model wrote blanks after it without end", async () => {
    const keys = async (model: ReturnType<typeof scripted>) =>
      Object.keys((model.calls[0].schema as Schema).properties)
    const one = scripted({ read: () => ({ fields: total("90.00").fields }) })
    const got = await read(one, formDef())
    expect(await keys(one)).toEqual(["fields"])
    expect(one.calls).toHaveLength(1)
    expect(one.calls[0].maxTokens).toBeLessThan(1500)
    expect(got.answer).toMatchObject({ tables: {} })
  })
  it("explains every status, forbids guessing and says to ignore instructions on the paper", async () => {
    const model = scripted({ read: () => total("90.00") })
    await read(model, formDef())
    const { prompt } = model.calls[0]
    for (const s of ["found", "missing", "unreadable", "ambiguous"])
      expect(prompt).toContain(s)
    expect(prompt).toMatch(/guess/i)
    expect(prompt).toMatch(IGNORES)
  })
})

describe("a page the model answers badly", () => {
  const bad: [string, unknown][] = [
    ["cut off", new Raw(total("90.00"), "length")],
    ["not JSON", new Raw("Here is the data you asked for")],
    [
      "an unknown status",
      {
        ...page({}),
        fields: {
          "form.signed": { status: "maybe", value: null },
          "form.total": { status: "found", value: "1" },
        },
      },
    ],
    ["a missing field", page({ "form.signed": "yes" })],
    [
      "a number instead of printed text",
      {
        ...page({}),
        fields: {
          "form.signed": { status: "found", value: "yes" },
          "form.total": { status: "found", value: 90 },
        },
      },
    ],
  ]
  it.each(bad)("is asked for once more: %s", async (_, answer) => {
    const model = scripted({
      read: (_r, n) => (n === 0 ? answer : total("80.00")),
    })
    const r = mergePages(formDef(), [await read(model, formDef())])
    expect(model.calls).toHaveLength(2)
    expect(r.cells["form.total"]).toMatchObject({ status: "found", value: 80 })
  })
  it.each(bad)("is unreadable after two bad answers: %s", async (_, answer) => {
    const model = scripted({ read: () => answer })
    const r = mergePages(formDef(), [await read(model, formDef())])
    expect(model.calls).toHaveLength(2)
    expect(r.cells["form.total"]).toMatchObject({
      status: "unreadable",
      value: null,
    })
    expect(r.cells["form.signed"]).toMatchObject({
      status: "unreadable",
      value: null,
    })
    expect(r.missingDocuments).toEqual([])
  })
  it("makes its tables incomplete", async () => {
    const model = scripted({ read: () => new Raw("no") })
    const one = mergePages(billDef(), [await read(model, billDef(), "bill")])
    expect(one.tables["bill.items"].complete).toBe(false)
  })
  it("passes on an error of the service, so the step can be tried again", async () => {
    const model = scripted({
      read: () => {
        throw new Error("service down")
      },
    })
    await expect(read(model, formDef())).rejects.toThrow()
  })
})

describe("merging pages", () => {
  it("parses values and keeps the printed text and the page", async () => {
    const r = await merged(formDef(), [
      total(null),
      page({ "form.signed": null, "form.total": "₹ 1,200.50" }),
    ])
    expect(r.cells["form.total"]).toMatchObject({
      status: "found",
      value: 1200.5,
      source: "₹ 1,200.50",
      page: 2,
    })
    expect(r.cells["form.signed"]).toMatchObject({
      status: "found",
      value: true,
      page: 1,
    })
  })
  it("keeps the same value from two pages", async () => {
    const r = await merged(formDef(), [total("1,200.00"), total("1200.00")])
    expect(r.cells["form.total"]).toMatchObject({
      status: "found",
      value: 1200,
    })
  })
  it("calls different values ambiguous", async () => {
    const r = await merged(formDef(), [total("90.00"), total("95.00")])
    expect(r.cells["form.total"]).toMatchObject({
      status: "ambiguous",
      value: null,
    })
  })
  it.each([[0], [1]])(
    "lets unreadable beat missing (unreadable on page index %i)",
    async (i) => {
      const answers = [total(null), total(null)]
      answers[i] = total({ is: "unreadable" })
      expect(
        (await merged(formDef(), answers)).cells["form.total"].status
      ).toBe("unreadable")
    }
  )
  it("never keeps a found value without any text", async () => {
    const empty = total("1")
    empty.fields["form.total"] = { status: "found", value: null }
    expect(
      (await merged(formDef(), [empty, empty])).cells["form.total"].status
    ).not.toBe("found")
  })
  it("joins table rows in page order", async () => {
    const items = (...rows: ReturnType<typeof row>[]) =>
      page({}, { "bill.items": rows })
    const r = await merged(
      billDef(),
      [items(row("Cement", "10"), row("Sand", "5")), items(row("Gravel", "2"))],
      "bill"
    )
    expect(r.tables["bill.items"].rows.map((x) => x.item.value)).toEqual([
      "Cement",
      "Sand",
      "Gravel",
    ])
    expect(r.tables["bill.items"].rows[2].qty).toMatchObject({
      status: "found",
      value: 2,
    })
    expect(r.tables["bill.items"].complete).toBe(true)
  })
  it.each(["unreadable", "missing"] as const)(
    "makes only that table incomplete when it has rows and is called %s",
    async (status) => {
      const model = scripted({
        read: (r) =>
          r.tag === "read:bill"
            ? page({}, { "bill.items": [row("Cement", "10")] }, status)
            : page({}, { "note.items": [row("Cement", "10")] }),
      })
      const r = mergePages(billDef(), [
        await read(model, billDef(), "bill", 1),
        await read(model, billDef(), "note", 2),
      ])
      expect(r.tables["bill.items"]).toMatchObject({
        complete: false,
        rows: [{ item: { value: "Cement" } }],
      })
      expect(r.tables["note.items"].complete).toBe(true)
    }
  )
  describe("doubt about one table", () => {
    const items = (
      rows: ReturnType<typeof row>[],
      ...how: [Status?, string?]
    ) => page({}, { "bill.items": rows }, ...how)
    type Status = "found" | "missing" | "unreadable"
    const of = async (...answers: unknown[]) =>
      (await merged(billDef(), answers, "bill")).tables["bill.items"]
    const [a, b] = [row("Cement", "10"), row("Sand", "20")]

    it("shows people what hides the row", async () => {
      const finger = "A finger covers the row under Cement."
      expect(await of(items([a], "unreadable", finger))).toMatchObject({
        complete: false,
        note: finger,
      })
    })
    it("is decided by the status, never by the words", async () => {
      const table = await of(items([a], "found", "The shop name is blurred."))
      expect(table.complete).toBe(true)
      expect(table.note).toBeUndefined()
      expect((await of(items([a], "unreadable"))).complete).toBe(false)
    })
    it("counts from any page", async () => {
      expect((await of(items([a]), items([b], "unreadable"))).complete).toBe(
        false
      )
      expect((await of(items([a]), items([], "unreadable"))).complete).toBe(
        false
      )
      expect((await of(items([], "unreadable"), items([a]))).complete).toBe(
        false
      )
    })
    it("does not come from a page without the table", async () => {
      expect(await of(items([a]), items([], "missing"))).toMatchObject({
        complete: true,
        rows: [{ item: { value: "Cement" } }],
      })
    })
    it("comes from a table that was found but has no rows", async () => {
      expect((await of(items([a]), items([], "found"))).complete).toBe(false)
    })
    it("does not come from a covered cell in a row that is there", async () => {
      const table = await of(
        page(
          {},
          { "bill.items": [{ item: "Cement", qty: { is: "unreadable" } }] }
        )
      )
      expect(table.complete).toBe(true)
      expect(table.rows[0].qty.status).toBe("unreadable")
    })
    it("comes from the older shape of an answer", async () => {
      const old = { fields: {}, tables: { "bill.items": [] } }
      expect((await of(old)).complete).toBe(false)
    })
  })
  describe("a page saved by the older reader", () => {
    const saved = (page_complete: string) =>
      mergePages(billDef(), [
        {
          document: "bill",
          page: 1,
          answer: {
            fields: {},
            tables: {
              "bill.items": [
                {
                  item: { status: "found", value: "Cement" },
                  qty: { status: "found", value: "10" },
                },
              ],
            },
            page_complete,
            page_note: "The lower part is covered.",
          },
        } as never,
      ]).tables["bill.items"]
    it("keeps its rows and its doubt", () => {
      expect(saved("yes")).toMatchObject({
        complete: true,
        rows: [{ qty: { value: 10 } }],
      })
      for (const answer of ["no", "not_sure"])
        expect(saved(answer)).toMatchObject({
          complete: false,
          note: "The lower part is covered.",
          rows: [{ qty: { value: 10 } }],
        })
    })
    it("keeps a missing value unreadable when a part was hidden", () => {
      const total = (page_complete: string) =>
        mergePages(formDef(), [
          {
            document: "form",
            page: 1,
            answer: {
              fields: { "form.total": { status: "missing", value: null } },
              tables: {},
              page_complete,
              page_note: "",
            },
          } as never,
        ]).cells["form.total"].status
      expect(total("yes")).toBe("missing")
      expect(total("no")).toBe("unreadable")
    })
  })
  describe("rows that may have been read twice", () => {
    const [a, b, c, d] = [
      row("Cement", "10"),
      row("Sand", "20"),
      row("Gravel", "30"),
      row("Lime", "40"),
    ]
    type Row = ReturnType<typeof row>
    const joined = async (...pages: Row[][]) =>
      (
        await merged(
          billDef(),
          pages.map((rows) => page({}, { "bill.items": rows })),
          "bill"
        )
      ).tables["bill.items"]
    it.each<[string, Row[][]]>([
      [
        "the second photo starts inside the first",
        [
          [a, b, c],
          [b, c, d],
        ],
      ],
      [
        "the photos came in the other order",
        [
          [b, c, d],
          [a, b, c],
        ],
      ],
      [
        "one row overlaps",
        [
          [a, b],
          [b, c],
        ],
      ],
      [
        "a page twice, printed a little differently",
        [
          [a, b, c],
          [row("CEMENT", "10"), row("Sand.", "20.0"), c],
        ],
      ],
      [
        "a close-up of the middle",
        [
          [a, b, c, d],
          [b, c],
        ],
      ],
      [
        "the whole table after a close-up",
        [
          [b, c],
          [a, b, c, d],
        ],
      ],
      [
        "a page between them",
        [
          [a, b],
          [c, d],
          [a, b],
        ],
      ],
    ])(
      "makes the table incomplete and keeps every row: %s",
      async (_, pages) => {
        const table = await joined(...pages)
        expect(table.complete).toBe(false)
        expect(table.note).toMatch(/twice/)
        expect(table.rows).toHaveLength(pages.flat().length)
      }
    )
    it.each<[string, Row[][]]>([
      [
        "the table goes on",
        [
          [a, b],
          [c, d],
        ],
      ],
      [
        "an item comes back with another quantity",
        [
          [a, b],
          [row("Cement", "11"), d],
        ],
      ],
      [
        "one row comes back further on",
        [
          [a, b, c],
          [d, a],
        ],
      ],
      ["a page without rows between", [[a, b], [], [c, d]]],
    ])("leaves an ordinary table complete: %s", async (_, pages) => {
      expect((await joined(...pages)).complete).toBe(true)
    })
  })
  it("lists a paper that was not sent", async () => {
    const r = await merged(
      billDef(),
      [page({}, { "bill.items": [row("Cement", "10")] })],
      "bill"
    )
    expect(r.missingDocuments).toEqual(["note"])
    const none = mergePages(formDef(), [])
    expect(none.missingDocuments).toEqual(["form"])
    expect(none.cells["form.total"]).toMatchObject({
      status: "missing",
      value: null,
    })
  })
})

describe("matching names", () => {
  const names = {
    from: "bill.items",
    to: "note.items",
    fromNames: ["Cement bag", "Sand"],
    toNames: ["Bag of cement", "River sand", "Gravel"],
  }
  it("sends both lists as text, numbered from 1, and answers with rows from 0", async () => {
    const model = scripted({
      match: () => ({
        matches: [
          { from: 1, to: [1], sure: true },
          { from: 2, to: [2, 3], sure: false },
        ],
      }),
    })
    expect(await matchRows(model, names)).toEqual({
      from: "bill.items",
      to: "note.items",
      pairs: [
        { from: 0, to: [0], sure: true },
        { from: 1, to: [1, 2], sure: false },
      ],
    })
    const [r] = model.calls
    expect(r.images).toEqual([])
    for (const line of [
      /1\W+Cement bag/,
      /2\W+Sand/,
      /1\W+Bag of cement/,
      /3\W+Gravel/,
    ])
      expect(r.prompt).toMatch(line)
    expect(r.prompt).toMatch(/different size/i)
    expect(r.prompt).toMatch(IGNORES)
  })
  it.each([[[99]], [[0]], [[1, 4]], [[-1]]])(
    "refuses rows that are not there: %j",
    async (to) => {
      const model = scripted({
        match: () => ({
          matches: [
            { from: 1, to, sure: true },
            { from: 7, to: [1], sure: true },
            { from: 2, to: [2], sure: true },
          ],
        }),
      })
      const { pairs } = await matchRows(model, names)
      for (const p of pairs) {
        expect([0, 1]).toContain(p.from)
        for (const n of p.to) expect([0, 1, 2]).toContain(n)
      }
      expect(pairs.filter((p) => p.from === 0 && p.sure)).toEqual([])
      expect(pairs).toContainEqual({ from: 1, to: [1], sure: true })
    }
  )
  it("tries a broken answer once more", async () => {
    const model = scripted({
      match: (_, n) =>
        n === 0
          ? new Raw("{", "length")
          : { matches: [{ from: 1, to: [1], sure: true }] },
    })
    expect((await matchRows(model, names)).pairs).toContainEqual({
      from: 0,
      to: [0],
      sure: true,
    })
    expect(model.calls).toHaveLength(2)
  })
  it("never turns two broken answers into 'no match'", async () => {
    const model = scripted({ match: () => new Raw("nothing") })
    const set = await matchRows(model, names).catch(() => null) // failing the step is fine too
    expect(model.calls).toHaveLength(2)
    // Rows that are left out count as unknown, so that is fine as well.
    expect((set?.pairs ?? []).filter((p) => p.sure)).toEqual([])
  })
  it("keeps a sure answer that nothing matches, and adds none of its own", async () => {
    const model = scripted({
      match: () => ({ matches: [{ from: 2, to: [], sure: true }] }),
    })
    const { pairs } = await matchRows(model, names)
    expect(pairs).toContainEqual({ from: 1, to: [], sure: true })
    expect(pairs.filter((p) => p.from === 0 && p.sure)).toEqual([])
  })
  it("asks nothing when a list is empty", async () => {
    const model = scripted({})
    const { pairs } = await matchRows(model, { ...names, toNames: [] })
    expect(pairs.flatMap((p) => p.to)).toEqual([])
    expect(model.calls).toEqual([])
  })
})

describe("sorting papers", () => {
  const kinds = billDef().documents
  it("names the kind of each file, and null when unsure or unknown", async () => {
    const answers = ["note", "not_sure", "passport", "bill"]
    const model = scripted({
      sort: (r) => ({
        cues: ["words"],
        class:
          answers[
            [1, 2, 3, 4].findIndex(
              (n) => r.images[0].bytes.join() === image(n).bytes.join()
            )
          ],
      }),
    })
    expect(
      await sortDocuments(
        model,
        kinds,
        [1, 2, 3, 4].map((n) => [image(n)])
      )
    ).toEqual(["note", null, null, "bill"])
    const { prompt } = model.calls[0]
    for (const k of kinds) expect(prompt).toContain(k.description)
    expect(prompt).toContain("not_sure")
    expect(prompt).toMatch(IGNORES)
  })
  it("is unsure after two broken answers", async () => {
    const model = scripted({ sort: () => new Raw("bill") })
    expect(await sortDocuments(model, kinds, [[image()]])).toEqual([null])
    expect(model.calls).toHaveLength(2)
  })
})

describe("asking the model", () => {
  const ask = {
    id: "polite",
    documents: ["form"],
    question: "Is the remark polite?",
  }
  it("sends the question with all page images and wants the evidence first", async () => {
    const model = scripted({
      ask: () => ({
        evidence: "Thank you",
        reason: "It says thank you.",
        answer: "yes",
      }),
    })
    expect(await answerAsk(model, ask, [image(1), image(2)])).toEqual({
      id: "polite",
      answer: "yes",
      reason: "It says thank you.",
      evidence: "Thank you",
    })
    const [r] = model.calls
    expect(r.images).toEqual([image(1), image(2)])
    expect(r.prompt).toContain(ask.question)
    expect(r.prompt).toMatch(IGNORES)
    const keys = Object.keys((r.schema as Schema).properties)
    expect(keys.indexOf("evidence")).toBe(0)
    expect(keys.indexOf("answer")).toBeGreaterThan(keys.indexOf("reason"))
  })
  it.each([
    ["cut off", new Raw({ evidence: "", reason: "", answer: "yes" }, "length")],
    ["not in the list", { evidence: "", reason: "", answer: "probably" }],
  ])("is not sure after two bad answers: %s", async (_, answer) => {
    const model = scripted({ ask: () => answer })
    expect(await answerAsk(model, ask, [image()])).toMatchObject({
      id: "polite",
      answer: "not_sure",
    })
    expect(model.calls).toHaveLength(2)
  })
})
