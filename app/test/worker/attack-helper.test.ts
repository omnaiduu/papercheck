/** What the tRPC chat may not do with a discount, and that the sample pictures do not stay. */
import { beforeEach, describe, expect, it } from "vitest"
import type { ChatReply } from "../../shared/types"
import { expireGuests } from "../../worker/expire"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  env,
  expectError,
  fresh,
  mutate,
  query,
  scripted,
} from "./helpers"

beforeEach(fresh)

const json = async <T>(r: Response | Promise<Response>) => {
  const got = await r
  expect(got.status, await got.clone().text()).toBeLessThan(300)
  return (await got.json()) as T
}

describe("a draft with a bare discount", () => {
  const draft = (formula: object) => ({
    kind: "draft",
    message: "Here.",
    draft: {
      name: "Receipts",
      sentence: "The discount is at most 1,000.",
      documents: [
        { key: "receipt", label: "Receipt", description: "A receipt" },
      ],
      fields: [
        { name: "receipt.discount", type: "money", description: "Discount" },
      ],
      formula,
      actions: [],
    },
  })
  const D = { field: "receipt.discount" }
  const BARE = draft({ le: [D, { const: 1000 }] })
  const WRAPPED = draft({ le: [{ taken_off: D }, { const: 1000 }] })
  const ask = () =>
    json<ChatReply>(
      asOwner(
        ...mutate("chat", {
          messages: [
            { role: "user", content: "The discount is at most 1,000." },
          ],
        })
      )
    )

  it("is sent back to the model with the reason", async () => {
    const model = scripted({ chat: (_, n) => (n ? WRAPPED : BARE) })
    setModelForTests(model)
    const data = await ask()
    expect(data.draft!.formula).toEqual(WRAPPED.draft.formula)
    expect(model.calls[1]!.prompt).toContain("receipt.discount is a discount")
  })

  it("is given up when the second is bare too", async () => {
    setModelForTests(scripted({ chat: () => BARE }))
    const data = await ask()
    expect(data.draft).toBeNull()
    expect(data.message).toContain("I could not turn that into a rule")
  })
})

it("the copied sample pictures leave the store after 24 hours", async () => {
  const before = (await env.FILES.list()).objects.length
  const r = await call(...mutate("tests.trySamples"))
  expect(r.status).toBe(200)
  const { workflowId } = await r.json<{ workflowId: string }>()
  const cookie = r.headers.get("Set-Cookie")!.split(";")[0]!
  expect((await env.FILES.list()).objects.length).toBe(before + 6)
  const other = await call(query("tests.list", { workflowId }))
  expect(await other.text()).not.toContain("receipt-1")
  await expireGuests(env, Date.now() + 25 * 3_600_000)
  expect((await env.FILES.list()).objects.length).toBe(before)
  await expectError(
    await call(query("tests.list", { workflowId }), { cookie }),
    404
  )
})
