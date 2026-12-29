import { evictDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type {
  Explanation,
  RunDetail,
  RunSummary,
  TestCase,
} from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import { RunRunner } from "../../worker/run"
import {
  asOwner,
  askDef,
  badForm,
  billDef,
  blurredForm,
  catchMail,
  catchWebhooks,
  delivered,
  expectError,
  finished,
  formDef,
  fresh,
  getRun,
  goodForm,
  image,
  newWorkflow,
  page,
  pause,
  png,
  runner,
  runToEnd,
  scripted,
  upload,
  uploadForm,
  webhook,
  mutate,
  query,
  type Upload,
} from "./helpers"

beforeEach(fresh)
const ORDER = ["prepare", "sort", "read", "match", "ask", "decide", "act"]
const kinds = (r: RunDetail) => r.steps.map((s) => s.kind)
const billed = (qty: string) =>
  page({}, { "bill.items": [{ item: "Cement bag", qty }] })
const deliveredQty = (qty: string) =>
  page({}, { "note.items": [{ item: "Bag of cement", qty }] })
const papers = () => ({
  read: (r: { tag: string }) =>
    r.tag === "read:bill" ? billed("100") : deliveredQty("90"),
  match: () => ({ matches: [{ from: 1, to: [1], sure: true }] }),
})
const yes = { evidence: "Thank you", reason: "It is polite.", answer: "yes" }
const signed = () => page({ "form.signed": "yes" })

describe("a run", () => {
  it("goes through its steps in order and stores them", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    const r = await upload(w.id, [{ document: "form" }])
    expect(r.status).toBe(202)
    const started = (await r.json()) as RunSummary
    expect(started).toMatchObject({
      workflowId: w.id,
      workflowName: "Form check",
      version: 1,
      mode: "live",
      source: "website",
    })
    const run = await finished(started.id)
    expect(run).toMatchObject({
      status: "done",
      verdict: "pass",
      needsReview: false,
      error: null,
      evaluation: { verdict: "pass" },
    })
    expect(run.durationMs).toBeGreaterThanOrEqual(0)
    expect(run.reason).toMatch(/\S/)
    expect(run.readings!.cells["form.total"]).toMatchObject({
      status: "found",
      value: 90,
      source: "90.00",
    })
    for (const k of ["prepare", "read", "decide"])
      expect(kinds(run)).toContain(k)
    expect(kinds(run)).not.toContain("sort")
    const places = kinds(run).map((k) => ORDER.indexOf(k))
    expect(places).toEqual([...places].sort((a, b) => a - b))
    for (const s of run.steps)
      expect(s).toMatchObject({
        status: "done",
        title: expect.stringMatching(/\S/),
      })
  })
  it("serves the page image", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    const run = await runToEnd(w.id, [{ document: "form", bytes: png(77) }])
    expect(run.files).toMatchObject([
      { name: "paper-1.png", document: "form", mime: "image/png" },
    ])
    expect(run.files[0].pages).toHaveLength(1)
    const r = await asOwner(
      new URL(run.files[0].pages[0].url, "https://papercheck.test").pathname
    )
    expect(r.headers.get("Content-Type")).toContain("image/png")
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(png(77))
  })
  it("sorts the papers when nobody said which is which, matches them and finds the problem", async () => {
    const isNote = (bytes: Uint8Array) => bytes.join() === image(2).bytes.join()
    const model = scripted({
      ...papers(),
      sort: (r) => ({
        cues: [],
        class: isNote(r.images[0].bytes) ? "note" : "bill",
      }),
    })
    setModelForTests(model)
    const w = await newWorkflow(billDef())
    const run = await runToEnd(w.id, [{}, {}])
    expect(run).toMatchObject({
      status: "done",
      verdict: "problem",
      needsReview: false,
    })
    for (const s of ["Cement bag", "100", "90"]) expect(run.reason).toContain(s)
    expect(kinds(run)).toEqual(
      expect.arrayContaining(["sort", "read", "match", "decide"])
    )
    expect(run.files.map((f) => f.document)).toEqual(["bill", "note"])
    expect(run.matches).toEqual([
      {
        from: "bill.items",
        to: "note.items",
        pairs: [{ from: 0, to: [0], sure: true }],
      },
    ])
    expect(model.of("read")).toHaveLength(2)
  })
  it("is not sure when a paper was not sent", async () => {
    setModelForTests(scripted(papers()))
    const run = await runToEnd((await newWorkflow(billDef())).id, [
      { document: "bill" },
    ])
    expect(run).toMatchObject({
      status: "done",
      verdict: "not_sure",
      needsReview: true,
      readings: { missingDocuments: ["note"] },
    })
  })
  it("is not sure when two photos of one delivery note overlap", async () => {
    const rows = (...items: [string, string][]) =>
      page({}, { "note.items": items.map(([item, qty]) => ({ item, qty })) })
    const w = await newWorkflow(
      billDef({
        fields: billDef().fields.filter((f) => f.name === "note.items"),
        formula: {
          ge: [{ sum: { table: "note.items", col: "qty" } }, { const: 130 }],
        },
      })
    )
    setModelForTests(
      scripted({
        // Together 100 pieces, but 150 when the shared rows are added twice
        read: (_, n) =>
          n === 0
            ? rows(["A", "10"], ["B", "20"], ["C", "30"])
            : rows(["B", "20"], ["C", "30"], ["D", "40"]),
      })
    )
    const run = await runToEnd(w.id, [
      { document: "note" },
      { document: "note" },
    ])
    expect(run.verdict).toBe("not_sure")
    expect(run.readings!.tables["note.items"].rows).toHaveLength(6)
  })
  it("marks the model's answer to a question as an opinion", async () => {
    setModelForTests(
      scripted({
        read: signed,
        ask: () => ({ ...yes, answer: "no", reason: "It is rude." }),
      })
    )
    const run = await runToEnd((await newWorkflow(askDef())).id, [
      { document: "form" },
    ])
    expect(run).toMatchObject({
      verdict: "problem",
      answers: [{ id: "polite", answer: "no" }],
    })
    expect(
      run.evaluation!.findings.some((f) => f.opinion && f.verdict === "problem")
    ).toBe(true)
  })
  it("with the fake model and an unknown paper is never a pass", async () => {
    const run = await runToEnd((await newWorkflow()).id, [
      { document: "form", bytes: png(4242) },
    ])
    expect(run).toMatchObject({
      status: "done",
      verdict: "not_sure",
      needsReview: true,
    })
  })
})

describe("when something breaks", () => {
  it("fails after three tries, with a plain message and never a verdict", async () => {
    const model = scripted({
      read: () => {
        throw new Error("socket boom-xyz at line 7")
      },
    })
    setModelForTests(model)
    const hooks = catchWebhooks()
    const run = await runToEnd(
      (await newWorkflow(formDef({ actions: [webhook()] }))).id,
      [{ document: "form" }]
    )
    expect(run).toMatchObject({
      status: "failed",
      verdict: null,
      needsReview: true,
    })
    expect(run.error).toMatch(/\S/)
    expect(run.error).not.toContain("boom-xyz")
    expect(run.steps.find((s) => s.kind === "read")).toMatchObject({
      status: "failed",
    })
    expect(kinds(run)).not.toContain("decide")
    expect(model.of("read").length).toBeGreaterThanOrEqual(3)
    expect(hooks).toEqual([])
  })
  it("goes on when the third try works", async () => {
    setModelForTests(
      scripted({
        read: (_, n) => {
          if (n < 2) throw new Error("busy")
          return goodForm()
        },
      })
    )
    expect(
      await runToEnd((await newWorkflow()).id, [{ document: "form" }])
    ).toMatchObject({ status: "done", verdict: "pass" })
  })
  it("does not repeat a finished step after a restart", async () => {
    const model = scripted({
      read: signed,
      ask: (_, n) => {
        if (n === 0) throw new Error("busy")
        return yes
      },
    })
    setModelForTests(model)
    const w = await newWorkflow(askDef())
    const { id } = (await (
      await upload(w.id, [{ document: "form" }])
    ).json()) as RunSummary
    for (let i = 0; i < 400 && model.of("ask").length === 0; i++)
      await pause(10)
    expect(model.of("ask").length).toBeGreaterThan(0)
    await evictDurableObject(runner(id)).catch(() => {}) // refused when the object is already gone, which is fine
    const run = await finished(id)
    expect(run).toMatchObject({ status: "done", verdict: "pass" })
    expect(model.of("read")).toHaveLength(1)
    expect(new Set(run.steps.map((s) => s.seq)).size).toBe(run.steps.length)
  })
  it("does nothing when a finished run is started again", async () => {
    const model = scripted({ read: goodForm })
    setModelForTests(model)
    const hooks = catchWebhooks()
    const { run: before } = await delivered(
      (
        await runToEnd(
          (await newWorkflow(formDef({ actions: [webhook()] }))).id,
          [{ document: "form" }]
        )
      ).id
    )
    await (
      runner(before.id) as unknown as { start(id: string): Promise<unknown> }
    ).start(before.id)
    await pause(100)
    const after = await getRun(before.id)
    expect(after).toMatchObject({
      status: "done",
      verdict: "pass",
      steps: before.steps,
    })
    expect(model.of("read")).toHaveLength(1)
    expect(hooks).toHaveLength(1)
  })
})

describe("test runs", () => {
  it("send nothing and need no review", async () => {
    setModelForTests(scripted({ read: blurredForm }))
    const hooks = catchWebhooks()
    const mail = catchMail()
    const actions = [
      webhook(),
      {
        id: "mail",
        when: ["not_sure" as const],
        type: "email" as const,
        target: "boss@company.test",
        subject: "s",
        body: "b",
      },
    ]
    const run = await runToEnd(
      (await newWorkflow(formDef({ actions }), "draft")).id,
      [{ document: "form" }],
      { mode: "test", expected: "pass" }
    )
    expect(run).toMatchObject({
      mode: "test",
      expected: "pass",
      status: "done",
      verdict: "not_sure",
      needsReview: false,
    })
    expect(run.deliveries.map((d) => d.status)).toEqual([
      "skipped_test",
      "skipped_test",
    ])
    expect(hooks).toEqual([])
    expect(mail).toEqual([])
  })
  it("can be saved as test papers and run again", async () => {
    setModelForTests(scripted({ read: badForm }))
    const w = await newWorkflow()
    const add = (name: string, expected: string) =>
      asOwner(`/api/workflows/${w.id}/tests`, {
        method: "POST",
        body: uploadForm([{ document: "form" }], { name, expected }),
      })
    const r = await add("Too expensive", "problem")
    expect([200, 201]).toContain(r.status)
    const saved = (await r.json()) as TestCase
    expect(saved).toMatchObject({
      name: "Too expensive",
      expected: "problem",
      files: [{ name: "paper-1.png", document: "form" }],
      lastRun: null,
    })
    await expectError(await add("Bad answer", "maybe"), 400, 422)

    const one = (await (
      await asOwner(...mutate("tests.run", { id: saved.id }))
    ).json()) as RunSummary
    expect(await finished(one.id)).toMatchObject({
      mode: "test",
      expected: "problem",
      verdict: "problem",
    })
    const list = (await (
      await asOwner(query("tests.list", { workflowId: w.id }))
    ).json()) as TestCase[]
    expect(list).toMatchObject([
      { id: saved.id, lastRun: { id: one.id, verdict: "problem" } },
    ])

    const all = (await (
      await asOwner(...mutate("tests.runAll", { workflowId: w.id }))
    ).json()) as RunSummary[]
    expect(all).toHaveLength(1)
    expect(all[0].id).not.toBe(one.id)
    await finished(all[0].id)
    expect(
      (await asOwner(...mutate("tests.delete", { id: saved.id }))).ok
    ).toBe(true)
    expect(
      await (await asOwner(query("tests.list", { workflowId: w.id }))).json()
    ).toEqual([])
  })
})

describe("test papers", () => {
  it("are taken apart and hashed by the Durable Object, and refused as before", async () => {
    const take = vi.spyOn(RunRunner.prototype, "takeTest")
    const { id } = await newWorkflow()
    const add = (
      files: Upload[],
      extra: Record<string, string> = { name: " T ", expected: "pass" }
    ) =>
      asOwner(`/api/workflows/${id}/tests`, {
        method: "POST",
        body: uploadForm(files, extra),
      })
    const made = await add([{ document: "form" }])
    expect(made.status).toBe(201)
    expect(await made.json()).toMatchObject({ name: "T", expected: "pass" })
    expect(take).toHaveBeenCalledOnce()

    const code = async (r: Response, status: number) =>
      (await expectError(r, status)).code
    expect(await code(await add([]), 400)).toBe("no_files")
    const text = new TextEncoder().encode("hello")
    expect(await code(await add([{ bytes: text }]), 415)).toBe("wrong_type")
    expect(await code(await add([{ document: "bill" }]), 422)).toBe("invalid")
    expect(
      await code(await add([{}], { name: " ", expected: "pass" }), 422)
    ).toBe("invalid")
    expect(await code(await add([{}], { name: "T" }), 422)).toBe("invalid")
    const broken = asOwner(`/api/workflows/${id}/tests`, {
      method: "POST",
      body: "no form",
    })
    expect(await code(await broken, 400)).toBe("bad_request")
    const list = await asOwner(query("tests.list", { workflowId: id }))
    expect(await list.json()).toHaveLength(1)
    take.mockRestore()
  })
})

describe("review", () => {
  it("keeps the first reading and the first verdict", async () => {
    setModelForTests(scripted({ read: blurredForm }))
    const first = await runToEnd((await newWorkflow()).id, [
      { document: "form" },
    ])
    expect(first).toMatchObject({
      verdict: "not_sure",
      needsReview: true,
      review: null,
    })
    const r = await asOwner(
      ...mutate("runs.review", {
        id: first.id,
        verdict: "pass",
        note: "I read it on the paper.",
        corrections: { "form.total": "85.00" },
      })
    )
    expect(r.status).toBe(200)
    for (const run of [(await r.json()) as RunDetail, await getRun(first.id)]) {
      expect(run).toMatchObject({
        verdict: "not_sure",
        needsReview: false,
        review: { verdict: "pass", note: "I read it on the paper." },
      })
      expect(run.readings!.cells["form.total"]).toMatchObject({
        status: "found",
        value: 85,
        correctedBy: "person",
        original: { status: "unreadable", value: null },
      })
      expect(run.readings!.cells["form.signed"]).toEqual(
        first.readings!.cells["form.signed"]
      )
    }
  })
  it("refuses an unknown verdict", async () => {
    setModelForTests(scripted({ read: blurredForm }))
    const run = await runToEnd((await newWorkflow()).id, [{ document: "form" }])
    await expectError(
      await asOwner(
        ...mutate("runs.review", { id: run.id, verdict: "fine", note: "" })
      ),
      400,
      422
    )
    expect((await getRun(run.id)).needsReview).toBe(true)
  })
})

describe("explain", () => {
  const words = {
    summary: "The total is hidden under a stamp.",
    suggestion: "Take the photo again.",
  }
  const ask = async (id: string) => {
    const r = await asOwner(...mutate("runs.explain", { id }))
    expect(r.status).toBe(200)
    return (await r.json()) as Explanation
  }
  it("finds the kind by code, takes the words from the model and stores both", async () => {
    setModelForTests(scripted({ read: blurredForm, explain: () => words }))
    const run = await runToEnd((await newWorkflow()).id, [{ document: "form" }])
    expect(run.explanation).toBeNull()
    expect(await ask(run.id)).toEqual({ kind: "unreadable", ...words })
    expect((await getRun(run.id)).explanation).toEqual({
      kind: "unreadable",
      ...words,
    })
  })
  it("names a paper that was not sent, and a fault of the system", async () => {
    setModelForTests(scripted({ ...papers(), explain: () => words }))
    const missing = await runToEnd((await newWorkflow(billDef())).id, [
      { document: "bill" },
    ])
    expect((await ask(missing.id)).kind).toBe("missing_document")
    setModelForTests(
      scripted({
        read: () => {
          throw new Error("down")
        },
        explain: () => words,
      })
    )
    const failed = await runToEnd((await newWorkflow()).id, [
      { document: "form" },
    ])
    expect((await ask(failed.id)).kind).toBe("system")
  })
  it("says that the papers break the rule when nothing else went wrong", async () => {
    setModelForTests(scripted({ read: badForm, explain: () => words }))
    const { id } = await newWorkflow()
    const run = await runToEnd(id, [{ document: "form" }])
    expect(run.verdict).toBe("problem")
    expect(await ask(run.id)).toEqual({ kind: "none", ...words })

    setModelForTests(
      scripted({
        read: badForm,
        explain: () => ({ summary: "", suggestion: "" }),
      })
    )
    const own = await ask(run.id)
    expect(own.summary).not.toMatch(/nothing went wrong/i)
    expect(own.summary).toContain(run.reason)
    expect(own.suggestion).toMatch(/\S/)
  })
  it("tells the model about the problem and not about what passed", async () => {
    const model = scripted({ read: badForm, explain: () => words })
    setModelForTests(model)
    const run = await runToEnd((await newWorkflow()).id, [{ document: "form" }])
    const passed = run.evaluation!.findings.filter((f) => f.verdict === "pass")
    expect(passed).toHaveLength(1)
    await ask(run.id)
    const { prompt } = model.of("explain")[0]!
    expect(prompt).toContain(`"findings":[${JSON.stringify(run.reason)}]`)
  })
  it("still answers when the model does not", async () => {
    setModelForTests(
      scripted({
        read: blurredForm,
        explain: () => {
          throw new Error("down")
        },
      })
    )
    const run = await runToEnd((await newWorkflow()).id, [{ document: "form" }])
    const e = await ask(run.id)
    expect(e.kind).toBe("unreadable")
    expect(e.summary).toMatch(/\S/)
  })
})
