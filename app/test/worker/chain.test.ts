/// <reference types="vite/client" />
/** A workflow that starts another one with the same papers. */
import { runDurableObjectAlarm } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type {
  Action,
  Analytics,
  RunDetail,
  RunSummary,
  Workflow,
} from "../../shared/types"
import signedForm from "../../public/samples/leave-signed.png?inline"
import { chat } from "../../worker/chat"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  billDef,
  call,
  delivered,
  env,
  expectError,
  finished,
  formDef,
  fresh,
  getRun,
  goodForm,
  newKey,
  newWorkflow,
  page,
  png,
  runner,
  runToEnd,
  scripted,
  today,
  type Upload,
  query,
  mutate,
} from "./helpers"

const start = (target: string, over: Partial<Action> = {}): Action => ({
  id: "next",
  when: ["pass"],
  type: "workflow",
  target,
  ...over,
})
const named = (name: string, ...actions: Action[]) => formDef({ name, actions })
const runsOf = async (id: string) =>
  (await (
    await asOwner(query("runs.list", { workflowId: id }))
  ).json()) as RunSummary[]
const remove = async (id: string) =>
  expect((await asOwner(...mutate("workflows.delete", { id }))).status).toBe(
    200
  )
const used = () =>
  env.DB.prepare("SELECT pages FROM usage WHERE day = ?")
    .bind(today())
    .first<number>("pages")
const FORM: Upload = { document: "form" }
const SAMPLE: Upload = {
  bytes: new Uint8Array(
    Buffer.from(signedForm.slice(signedForm.indexOf(",") + 1), "base64")
  ),
  name: "leave-signed.png",
  document: "form",
}
/** Runs the papers through the first workflow and waits for the one it starts. */
async function follow(first: string, files = [FORM]) {
  const parent = (await delivered((await runToEnd(first, files)).id)).run
  const child = parent.started[0] && (await finished(parent.started[0].id))
  return { parent, child }
}
/** Points a saved workflow somewhere without the checks of the API. */
const repoint = (id: string, target: string) =>
  env.DB.batch(
    [
      "UPDATE workflows SET definition = json_set(definition, '$.actions', json(?1)) WHERE id = ?2",
      "UPDATE workflow_versions SET definition = json_set(definition, '$.actions', json(?1)) WHERE workflow_id = ?2",
    ].map((sql) =>
      env.DB.prepare(sql).bind(JSON.stringify([start(target)]), id)
    )
  )

beforeEach(async () => {
  await fresh()
  setModelForTests(scripted({ read: goodForm }))
})

describe("a workflow that starts another", () => {
  it("runs the same papers there as a live run, linked both ways", async () => {
    const second = await newWorkflow(named("Second check"))
    const first = await newWorkflow(named("First check", start(second.id)))
    const { parent, child } = await follow(first.id)
    expect(parent.deliveries).toMatchObject([
      { type: "workflow", target: second.id, status: "sent", attempts: 1 },
    ])
    expect(parent).toMatchObject({
      startedBy: null,
      started: [{ workflowId: second.id, workflowName: "Second check" }],
    })
    expect(child).toMatchObject({
      workflowId: second.id,
      mode: "live",
      source: "workflow",
      status: "done",
      verdict: "pass",
      started: [],
      startedBy: {
        id: parent.id,
        workflowId: first.id,
        workflowName: "First check",
      },
    })
    expect(child.files.map((f) => [f.id, f.document])).toEqual(
      parent.files.map((f) => [f.id, "form"])
    )
    expect(await used()).toBe(2)
    const a = (await (
      await asOwner(query("workflows.analytics", { id: second.id }))
    ).json()) as Analytics
    expect(a.sources).toEqual({ website: 0, email: 0, api: 0, workflow: 1 })
  })
  it("starts nothing after another answer", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(
      named("First", start(second.id, { when: ["problem"] }))
    )
    await runToEnd(first.id, [FORM])
    expect(await runsOf(second.id)).toEqual([])
  })
  it("tells the papers apart again when the second one knows other kinds", async () => {
    const model = scripted({
      read: (r) =>
        r.tag === "read:form"
          ? goodForm()
          : page({}, { [`${r.tag.split(":")[1]}.items`]: [] }),
      sort: () => ({ cues: [], class: "note" }),
      match: () => ({ matches: [] }),
    })
    setModelForTests(model)
    const second = await newWorkflow(billDef())
    const first = await newWorkflow(named("First", start(second.id)))
    const { child } = await follow(first.id)
    expect(model.of("sort")).toHaveLength(1)
    expect(child.files[0].document).toBe("note")
  })
  describe("that knows one kind of paper", () => {
    const papers: Upload[] = [
      { document: "bill", bytes: png(1), name: "bill.png" },
      { document: "note", bytes: png(2), name: "note.png" },
    ]
    /** A bill and a delivery note go on to "the form must be signed". Only the second one shows a signature. */
    async function handOver(...classes: string[]) {
      const model = scripted({
        read: (r) => {
          const kind = r.tag.split(":")[1]
          if (kind !== "form") return page({}, { [`${kind}.items`]: [] })
          const second = Buffer.from(r.images[0].bytes).equals(png(2))
          return page({
            "form.signed": second ? "yes" : null,
            "form.total": second ? "90.00" : null,
          })
        },
        match: () => ({ matches: [] }),
        sort: (_, n) => ({ cues: [], class: classes[n] }),
      })
      setModelForTests(model)
      const second = await newWorkflow()
      const first = await newWorkflow(
        billDef({ actions: [start(second.id, { when: ["not_sure"] })] })
      )
      return { model, ...(await follow(first.id, papers)) }
    }
    it("does not read every paper as that kind", async () => {
      const { model, child } = await handOver("not_sure", "form")
      expect(child.verdict).toBe("not_sure")
      expect(child.reason).toContain('"bill.png"')
      expect(child.reason).toContain('"Form"')
      expect(child.files.map((f) => f.document)).toEqual([null, "form"])
      expect(model.of("read").map((r) => r.tag)).toHaveLength(3)
    })
    it("never passes when no paper is of that kind", async () => {
      const { model, child } = await handOver("not_sure", "not_sure")
      expect(child.verdict).toBe("not_sure")
      expect(model.of("read").some((r) => r.tag === "read:form")).toBe(false)
    })
    it("does not take the short key alone for the same kind", async () => {
      const model = scripted({
        read: goodForm,
        sort: () => ({ cues: [], class: "not_sure" }),
      })
      setModelForTests(model)
      const second = await newWorkflow()
      const other = formDef({ actions: [start(second.id)] })
      other.documents[0].label = "Leave form"
      const { child } = await follow((await newWorkflow(other)).id)
      expect(child.verdict).toBe("not_sure")
    })
    it("asks nothing more when it is the kind that the first one read", async () => {
      const model = scripted({ read: goodForm })
      setModelForTests(model)
      const second = await newWorkflow()
      const first = await newWorkflow(named("First", start(second.id)))
      expect((await follow(first.id)).child.verdict).toBe("pass")
      expect(model.calls).toHaveLength(2)
    })
  })
  it("only records it after a test run", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    const { run } = await delivered(
      (await runToEnd(first.id, [FORM], { mode: "test" })).id
    )
    expect(run.deliveries).toMatchObject([{ status: "skipped_test" }])
    expect(await runsOf(second.id)).toEqual([])
  })
  it("is never started twice, whatever is repeated", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    const { parent, child } = await follow(first.id)
    // As after a crash between starting the run and writing that down
    await env.DB.prepare(
      "UPDATE deliveries SET status = 'pending', attempts = 1 WHERE run_id = ?"
    )
      .bind(parent.id)
      .run()
    const object = runner(parent.id) as unknown as {
      start(id: string): Promise<void>
    }
    await object.start(parent.id)
    await runDurableObjectAlarm(runner(parent.id))
    expect((await delivered(parent.id)).delivery.status).toBe("sent")
    expect((await runsOf(second.id)).map((r) => r.id)).toEqual([child.id])
    expect(await used()).toBe(2)
  })
})

describe("what stops a chain", () => {
  it("ends after three runs", async () => {
    const ids: string[] = []
    for (const name of ["Four", "Three", "Two", "One"])
      ids.unshift(
        (
          await newWorkflow(
            named(name, ...ids.slice(0, 1).map((id) => start(id)))
          )
        ).id
      )
    const { child: two } = await follow(ids[0])
    const three = (await delivered(two.id)).run.started[0]
    const { run, delivery } = await delivered((await finished(three.id)).id)
    expect(run.workflowName).toBe("Three")
    expect(delivery).toMatchObject({ status: "failed", attempts: 1 })
    expect(delivery.response).toMatch(/chain.*3 runs/i)
    expect(run.started).toEqual([])
    expect(await runsOf(ids[3])).toEqual([])
    expect(await used()).toBe(3)
  })
  it("never lets a workflow come twice", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    await repoint(second.id, first.id)
    const { child } = await follow(first.id)
    const { delivery } = await delivered(child.id)
    expect(delivery).toMatchObject({ status: "failed", attempts: 1 })
    expect(delivery.response).toMatch(/already/)
    expect(await runsOf(first.id)).toHaveLength(1)
  })
  it.each(["draft", "paused"] as const)(
    "does not start a workflow that is %s, until it is live and the owner tries again",
    async (status) => {
      const second = await newWorkflow(formDef(), status)
      const first = await newWorkflow(named("First", start(second.id)))
      const { parent } = await follow(first.id)
      expect(parent.deliveries).toMatchObject([
        { status: "failed", attempts: 1 },
      ])
      expect(parent.deliveries[0].response).toMatch(/not live/)
      await asOwner(
        ...mutate("workflows.setStatus", { id: second.id, status: "live" })
      )
      await asOwner(
        ...mutate("deliveries.retry", { id: parent.deliveries[0].id })
      )
      expect((await delivered(parent.id)).run.started).toHaveLength(1)
    }
  )
  it("says so when the pages of the day are used up", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    await env.DB.prepare("INSERT INTO usage (day, pages) VALUES (?, ?)")
      .bind(today(), Number(env.PAGES_PER_DAY) - 1)
      .run()
    const { parent } = await follow(first.id)
    expect(parent.deliveries[0]).toMatchObject({ status: "failed" })
    expect(parent.deliveries[0].response).toMatch(/daily page limit/)
    expect(await runsOf(second.id)).toEqual([])
  })
})

describe("deleting", () => {
  it("the second workflow leaves the first run as it was", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    const { parent } = await follow(first.id)
    await remove(second.id)
    const run = await getRun(parent.id)
    expect(run).toMatchObject({ verdict: "pass", started: [] })
    const url = new URL(run.files[0].pages[0].url, "https://x.test").pathname
    expect((await asOwner(url)).status).toBe(200)
    // It stays in the rule, and a new run says plainly what is wrong
    const again = await follow(first.id)
    expect(again.parent.deliveries[0].response).toMatch(/not exist/)
  })
  it("the first workflow leaves the second run and its papers", async () => {
    const second = await newWorkflow()
    const first = await newWorkflow(named("First", start(second.id)))
    const { child } = await follow(first.id)
    await remove(first.id)
    const run = await getRun(child.id)
    expect(run).toMatchObject({ source: "workflow", startedBy: null })
    const url = new URL(run.files[0].pages[0].url, "https://x.test").pathname
    expect((await asOwner(url)).status).toBe(200)
  })
})

describe("saving", () => {
  const save = (id: string, ...actions: Action[]) =>
    asOwner(
      ...mutate("workflows.update", { id, definition: formDef({ actions }) })
    )
  it("refuses what can never work", async () => {
    const { id } = await newWorkflow()
    const other = await newWorkflow()
    const refused = async (...actions: Action[]) =>
      (await expectError(await save(id, ...actions), 422)).message
    expect(await refused(start("nothing_like_this"))).toMatch(/not exist/)
    expect(await refused(start("not an id"))).toMatch(/\S/)
    expect(await refused(start(id))).toMatch(/itself/)
    expect(
      await refused(start(other.id), start(other.id, { id: "b" }))
    ).toMatch(/twice/)
    const many = await Promise.all([1, 2, 3, 4].map(() => newWorkflow()))
    expect(
      await refused(...many.map((w, i) => start(w.id, { id: `a${i}` })))
    ).toMatch(/at most 3/)
  })
  it("keeps the name of the other workflow, whatever was sent", async () => {
    const other = await newWorkflow(named("Second check"))
    const { id } = await newWorkflow()
    const saved = (await (
      await save(id, start(other.id, { name: "Wrong" }))
    ).json()) as Workflow
    expect(saved.definition.actions[0].name).toBe("Second check")
  })
})

describe("visitors", () => {
  const SECRET = "Fraud suspects"
  const see = async (path: string) => (await call(path)).text()
  /** Two workflows, of which only one is public. */
  async function pair(shown: "first" | "second" | "both") {
    const second = await newWorkflow(
      named(shown === "first" ? SECRET : "Second"),
      "live",
      shown !== "first"
    )
    const definition = {
      ...named(shown === "second" ? SECRET : "First", start(second.id)),
      sentence: "It must be signed. Then run fraud  suspects on it.",
    }
    const first = await newWorkflow(definition, "live", shown !== "second")
    return { first, second, ...(await follow(first.id, [SAMPLE])) }
  }
  it("learn nothing of a private workflow that is started", async () => {
    const { first, second, parent, child } = await pair("first")
    const key = await newKey(first.id)
    const withKey = await call(`/api/runs/${parent.id}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    const seen = [
      await withKey.text(),
      await see(query("runs.get", { id: parent.id })),
      await see(query("workflows.get", { id: first.id })),
      await see(query("runs.list", { workflowId: first.id })),
      await see(query("workflows.analytics", { id: first.id })),
      await see(query("workflows.list")),
      await see(query("runs.list", {})),
    ]
    for (const text of seen) {
      expect(text).not.toMatch(/fraud\s+suspects/i)
      expect(text).not.toContain(second.id)
      expect(text).not.toContain(child.id)
    }
    expect(JSON.parse(seen[1])).toMatchObject({ verdict: "pass", started: [] })
    expect((await call(query("runs.get", { id: child.id }))).status).toBe(404)
  })
  it("learn nothing of a private workflow that started a run", async () => {
    const { first, parent, child } = await pair("second")
    const text = await see(query("runs.get", { id: child.id }))
    expect(JSON.parse(text)).toMatchObject({ startedBy: null })
    expect(text).not.toMatch(/fraud/i)
    expect(text).not.toContain(first.id)
    expect(text).not.toContain(parent.id)
  })
  it("may follow the link when they may see both runs", async () => {
    const { parent, child } = await pair("both")
    expect(
      JSON.parse(await see(query("runs.get", { id: parent.id }))) as RunDetail
    ).toMatchObject({ started: [{ id: child.id, workflowName: "Second" }] })
    expect(
      JSON.parse(await see(query("runs.get", { id: child.id }))) as RunDetail
    ).toMatchObject({ startedBy: { id: parent.id, workflowName: "First" } })
  })
})

describe("the rule chat", () => {
  const known = [
    { id: "wf_second", name: "Contract check" },
    { id: "wf_third", name: "Badge" },
  ]
  const ask = async (words: string, target: string, current?: Action[]) => {
    const model = scripted({
      chat: () => ({
        kind: "draft",
        message: "Here is the rule.",
        draft: formDef({ actions: [start(target)] }),
      }),
    })
    const reply = await chat(
      model,
      [{ role: "user", content: words }],
      current && formDef({ actions: current }),
      known
    )
    return { model, reply }
  }
  it("knows the workflows by name and may start the one that was named", async () => {
    const { model, reply } = await ask(
      "If it passes, run the contract  check too.",
      "wf_second"
    )
    expect(model.calls[0].prompt).toContain('"wf_second"')
    expect(model.calls[0].prompt).toContain("Contract check")
    expect(reply.draft?.actions).toMatchObject([{ target: "wf_second" }])
  })
  it.each([
    ["nobody named", "The form must be signed.", "wf_second"],
    ["is not there", "Then run the contract check.", "wf_other"],
    [
      "is another than the named one",
      "Then run the contract check.",
      "wf_third",
    ],
    ["is only part of a word", "Check the badges.", "wf_third"],
  ])("never starts a workflow that %s", async (_, words, target) => {
    const { model, reply } = await ask(words, target)
    expect(reply.draft).toBeNull()
    expect(model.calls).toHaveLength(2)
  })
  it("keeps one that the rule already starts", async () => {
    const { reply } = await ask("Total at most 100.", "wf_third", [
      start("wf_third"),
    ])
    expect(reply.draft?.actions).toHaveLength(1)
  })
})
