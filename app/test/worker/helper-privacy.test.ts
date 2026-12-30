/// <reference types="vite/client" />
/** What the rule helper shows to whom, and that it goes away with the rest. */
import { beforeEach, describe, expect, it } from "vitest"
import type { Example } from "../../shared/helper-types"
import type { RunSummary, TestCase } from "../../shared/types"
import signedForm from "../../public/samples/leave-signed.png?inline"
import { expireGuests } from "../../worker/expire"
import { GUEST_LIMITS } from "../../worker/limits"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  env,
  expectError,
  finished,
  formDef,
  fresh,
  mutate,
  newWorkflow,
  page,
  png,
  query,
  scripted,
  uploadForm,
  type ModelRequest,
} from "./helpers"

beforeEach(fresh)

const SECRET = "SECRET LABEL"
const model = () =>
  scripted({
    look: () => ({
      papers: [{ paper: 1, amounts: [{ label: SECRET, kind: "other" }] }],
    }),
    read: (r: ModelRequest) =>
      page({
        "form.signed": "yes",
        "form.total": "90.00",
        ...(r.prompt.includes(SECRET) && { "form.also_secret_label": "12.00" }),
      }),
  } as never)

let ips = 0
/** A browser that keeps its cookie. */
function browser() {
  const ip = `198.19.0.${++ips}`
  let cookie: string | undefined
  return async (path: string, init: Parameters<typeof call>[1] = {}) => {
    const r = await call(path, { ip, cookie, ...init })
    cookie = r.headers.get("Set-Cookie")?.split(";")[0] ?? cookie
    return r
  }
}
type Send = ReturnType<typeof browser>
const json = async <T>(r: Response | Promise<Response>) => {
  const got = await r
  expect(got.status, await got.clone().text()).toBeLessThan(300)
  return (await got.json()) as T
}
const addTest = (send: Send, id: string, seed = 1) =>
  json<TestCase>(
    send(`/api/workflows/${id}/tests`, {
      method: "POST",
      body: uploadForm([{ bytes: png(seed), document: "form" }], {
        name: "my secret paper",
        expected: "pass",
      }),
    })
  )
/** A visitor with a rule, an example and its named amounts. */
async function visitorWithExample() {
  const send = browser()
  const { id } = await json<{ id: string }>(
    send(...mutate("workflows.create", { definition: formDef() }))
  )
  const test = await addTest(send, id)
  await json(send(...mutate("tests.look", { workflowId: id })))
  const [run] = await json<RunSummary[]>(
    send(...mutate("tests.runAll", { workflowId: id, alsoRead: true }))
  )
  await finished(run!.id)
  return { send, id, test, run: run! }
}

describe("another visitor", () => {
  it("gets 404 for the examples, the naming and the marks, and learns nothing", async () => {
    setModelForTests(model())
    const { id, test, run } = await visitorWithExample()
    const other = browser()
    for (const [path, init] of [
      [query("tests.examples", { workflowId: id })],
      mutate("tests.look", { workflowId: id }),
      mutate("tests.setExpected", { id: test.id, expected: "problem" }),
      mutate("tests.setKind", {
        workflowId: id,
        field: "form.also_secret_label",
        kind: "discount",
      }),
      [query("runs.get", { id: run.id })],
    ] as const) {
      const r = await other(path, init)
      expect(r.status, path).toBe(404)
      const body = await r.text()
      expect(body).not.toContain(SECRET)
      expect(body).not.toContain("secret")
    }
  })

  it("sees of the owner's public workflow only sample tests, and no label of a private paper", async () => {
    setModelForTests(model())
    const w = await newWorkflow(formDef(), "live", true)
    await addTest(asOwner, w.id)
    await json(
      asOwner(`/api/workflows/${w.id}/tests`, {
        method: "POST",
        body: uploadForm(
          [
            {
              bytes: new Uint8Array(
                Buffer.from(signedForm.split(",")[1]!, "base64")
              ),
              document: "form",
            },
          ],
          { name: "a sample", expected: "pass" }
        ),
      })
    )
    // Only the first paper, the private one, has the secret words
    await json(asOwner(...mutate("tests.look", { workflowId: w.id })))
    const runs = await json<RunSummary[]>(
      asOwner(...mutate("tests.runAll", { workflowId: w.id, alsoRead: true }))
    )
    for (const run of runs) await finished(run.id)
    const of = query("tests.examples", { workflowId: w.id })
    expect(await json<Example[]>(asOwner(of))).toHaveLength(2)
    const visitor = browser()
    const seen = await (await visitor(of)).text()
    expect(seen).toContain("a sample")
    expect(seen).not.toContain("secret")
    expect(seen).not.toContain(SECRET)
    const theirs = await visitor(query("runs.get", { id: runs[1]!.id }))
    expect(await theirs.text()).not.toContain("secret_label")
    await expectError(
      await visitor(...mutate("tests.look", { workflowId: w.id })),
      403
    )
  })

  it("a run does not show the extra amounts", async () => {
    setModelForTests(model())
    const { send, run } = await visitorWithExample()
    const detail = await (await send(query("runs.get", { id: run.id }))).text()
    expect(detail).toContain("form.total")
    expect(detail).not.toContain("also_secret_label")
  })
})

it("only the maker and the owner say what an amount is, without the AI", async () => {
  const scriptedModel = model()
  setModelForTests(scriptedModel)
  const { send, id } = await visitorWithExample()
  const calls = scriptedModel.calls.length
  const set = (by: Send, field: string, kind: string) =>
    by(...mutate("tests.setKind", { workflowId: id, field, kind }))
  const kinds = async () =>
    (await json<Example[]>(send(query("tests.examples", { workflowId: id }))))
      .flatMap((e) => e.extras)
      .map((e) => [e.field.name, e.kind])

  expect((await set(send, "form.also_secret_label", "discount")).status).toBe(
    200
  )
  expect(await kinds()).toEqual([["form.also_secret_label", "discount"]])
  expect((await set(asOwner, "form.also_secret_label", "tax")).status).toBe(200)
  expect(await kinds()).toEqual([["form.also_secret_label", "tax"]])
  await expectError(await set(send, "form.total", "tax"), 404)
  await expectError(await set(send, "form.also_secret_label", "gift"), 422, 400)
  expect(scriptedModel.calls).toHaveLength(calls)

  // The owner's public rule: a visitor may not change it
  const shown = await newWorkflow(formDef(), "live", true)
  await expectError(
    await browser()(
      ...mutate("tests.setKind", {
        workflowId: shown.id,
        field: "form.also_secret_label",
        kind: "tax",
      })
    ),
    403
  )
})

it("names and extra readings are gone with the rest after 24 hours", async () => {
  setModelForTests(model())
  const { send, id } = await visitorWithExample()
  const [example] = await json<Example[]>(
    send(query("tests.examples", { workflowId: id }))
  )
  expect(example!.extras[0]!.label).toBe(SECRET)
  // Only the rows of this visitor: the owner's things of the tests above stay
  const rows = async () =>
    JSON.stringify([
      await env.DB.prepare("SELECT * FROM test_cases WHERE workflow_id = ?")
        .bind(id)
        .all(),
      await env.DB.prepare("SELECT * FROM runs WHERE workflow_id = ?")
        .bind(id)
        .all(),
    ])
  expect(await rows()).toContain("also_secret_label")
  await expireGuests(env, Date.now() + 25 * 3_600_000)
  expect(await rows()).not.toContain(SECRET)
  expect(await rows()).not.toContain("also_secret_label")
})

it("trying the samples counts as saving, and each visitor's copy is their own", async () => {
  const send = browser()
  const { workflowId } = await json<{ workflowId: string }>(
    send(...mutate("tests.trySamples"))
  )
  await expectError(
    await browser()(query("tests.examples", { workflowId })),
    404
  )
  for (let i = 1; i < GUEST_LIMITS.saves.guest; i++)
    await json(send(...mutate("tests.trySamples")))
  await expectError(await send(...mutate("tests.trySamples")), 429)
})
