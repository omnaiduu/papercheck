/**
 * The tRPC call `chat`: one question or one draft, with who may ask and how much. The conversation of the website,
 * POST /api/chat, is in conversation.test.ts.
 */
import { beforeEach, describe, expect, it } from "vitest"
import type { Action, ChatReply } from "../../shared/types"
import { GUEST_LIMITS } from "../../worker/limits"
import { ModelError, setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  expectError,
  formDef,
  fresh,
  mutate,
  newWorkflow,
  scripted,
} from "./helpers"

const user = (content: string) => ({ role: "user", content })
const body = (more: object = {}) => ({
  messages: [user("The total is at most 100")],
  ...more,
})
const drafting = (draft: unknown = formDef()) => {
  const model = scripted({
    chat: () => ({ kind: "draft", message: "Here is the rule.", draft }),
  })
  setModelForTests(model)
  return model
}
let ips = 0
/** A visitor who keeps the cookie. */
function visitor() {
  const ip = `198.19.0.${++ips}`
  let cookie: string | undefined
  const send = async (path: string, init: Parameters<typeof call>[1] = {}) => {
    const r = await call(path, { ip, cookie, ...init })
    cookie = r.headers.get("Set-Cookie")?.split(";")[0] ?? cookie
    return r
  }
  return {
    send,
    ask: (json: object = body()) => send(...mutate("chat", json)),
  }
}
const ask = (json: object = body()) => asOwner(...mutate("chat", json))
const read = async (r: Response) => {
  expect(r.status, await r.clone().text()).toBe(200)
  return (await r.json()) as ChatReply
}

describe("the tRPC call chat", () => {
  beforeEach(fresh)

  it("sends the draft on the screen, and else the stored rule", async () => {
    const w = await newWorkflow(formDef({ sentence: "The stored rule." }))
    const model = drafting()
    const draft = formDef({ sentence: "The draft on the screen." })
    await read(await ask(body({ workflowId: w.id, draft })))
    await read(await ask(body({ workflowId: w.id })))
    expect(model.calls[0].prompt).toContain("The draft on the screen.")
    expect(model.calls[0].prompt).not.toContain("The stored rule.")
    expect(model.calls[1].prompt).toContain("The stored rule.")
  })
  it("lets nobody change the rule of another, as before", async () => {
    const [anna, ben] = [visitor(), visitor()]
    const made = await anna.send(
      ...mutate("workflows.create", {
        definition: formDef({ sentence: "Anna's rule." }),
      })
    )
    const { id } = (await made.json()) as { id: string }
    const hidden = await newWorkflow(formDef(), "draft")
    const model = drafting()
    for (const [workflowId, status] of [
      [id, 403],
      [hidden.id, 404],
    ] as const) {
      const error = await expectError(
        await ben.ask(body({ workflowId })),
        status
      )
      expect(error.message).not.toContain("Anna")
    }
    expect(model.calls).toHaveLength(0)
    await read(await anna.ask(body({ workflowId: id })))
    // Of the other workflows, only the own ones are named to the model
    await read(await ben.ask())
    expect(model.calls[1].prompt).not.toContain(id)
  })
  it("leaves emails out of a visitor's draft and says so", async () => {
    const mail: Action = {
      id: "m",
      when: ["problem"],
      type: "email",
      target: "victim@company.test",
    }
    drafting(formDef({ actions: [mail] }))
    const json = body({
      messages: [user("Email victim@company.test")],
    })
    const got = await read(await visitor().ask(json))
    expect(got.draft!.actions).toEqual([])
    expect(got.message).toMatch(/left out/)
    expect((await read(await ask(json))).draft!.actions).toHaveLength(1)
  })
  it("keeps a visitor's chat short, and counts it in the daily limits", async () => {
    const model = drafting()
    const anna = visitor()
    await expectError(
      await anna.ask(
        body({ messages: [1, 2].map(() => user("x".repeat(7_000))) })
      ),
      413
    )
    expect(model.calls).toHaveLength(0)
    for (let i = 0; i < GUEST_LIMITS.requests.guest; i++)
      await read(await anna.ask())
    const error = await expectError(await anna.ask(), 429)
    expect(error.message).toBe(
      "The free plan is used up for now. Please try again tomorrow."
    )
  })
  it.each([
    ["daily_limit", 429, /free daily limit of the AI model/],
    ["busy", 502, "The AI model is busy right now. Try again in a moment."],
    ["timeout", 502, "The AI model took too long to answer."],
    ["failed", 502, "The AI model could not answer."],
  ] as const)(
    "says in a plain sentence what went wrong: %s",
    async (code, status, words) => {
      setModelForTests({
        complete: async () => {
          throw new ModelError(code, new Error("secret detail"))
        },
      })
      const error = await expectError(await ask(), status)
      expect(error.message).toMatch(words)
    }
  )
})
