import { fireEvent, screen, waitFor } from "@testing-library/react"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { examples } from "@shared/explain"
import type { Action, ChatReply, WorkflowDefinition } from "@shared/types"
import { mergeActions } from "@/components/builder"
import { open, server } from "./setup"

beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())
const say = (label: string, text: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
}

describe("actions from the chat", () => {
  const action = (id: string, target: string): Action => ({
    id,
    when: ["problem"],
    type: "email",
    target,
  })
  it("get an id of their own: the model calls the first one a1 every time", () => {
    const merged = mergeActions(
      [action("a1", "mine@example.com")],
      [action("a1", "old@example.com")],
      [action("a1", "new@example.com")]
    )
    expect(merged.map((a) => a.target)).toEqual([
      "mine@example.com",
      "new@example.com",
    ])
    expect(merged[0]!.id).toBe("a1")
    expect(new Set(merged.map((a) => a.id)).size).toBe(2)
  })
})

describe("changing a rule", () => {
  const turnOn = () =>
    screen.findByRole("switch", { name: "Accept live papers right away" })
  it("leaves a paused workflow off unless the person turns it on", async () => {
    await open("/workflows/wf_leave/edit")
    expect((await turnOn()).getAttribute("aria-checked")).toBe("false")
  })
  it("keeps a live one on", async () => {
    await open("/workflows/wf_expenses/edit")
    expect((await turnOn()).getAttribute("aria-checked")).toBe("true")
  })
  it("works out the examples of a draft itself", async () => {
    let draft: WorkflowDefinition | null = null
    server.events.on("response:mocked", async ({ request, response }) => {
      if (request.url.endsWith("/api/trpc/chat"))
        draft = (
          (await response.clone().json()) as { result: { data: ChatReply } }
        ).result.data.draft
    })
    await open("/workflows/new")
    say("Your rule", "Everything on the order must be on the delivery note.")
    await screen.findByText(/One question/)
    say("Your answer", "Always a problem.")
    await screen.findByText("How it would answer")
    const list = examples(draft!)
    expect(list.length).toBeGreaterThanOrEqual(2)
    for (const { description } of list)
      expect(screen.getAllByText(description).length).toBeGreaterThan(0)
  })
  it("tells the chat what is on the screen, also what was changed by hand", async () => {
    const sent: { draft?: WorkflowDefinition }[] = []
    server.events.on("request:start", async ({ request }) => {
      if (request.url.endsWith("/api/trpc/chat"))
        sent.push((await request.clone().json()) as (typeof sent)[number])
    })
    await open("/workflows/new")
    say("Your rule", "Everything on the order must be on the delivery note.")
    await screen.findByText(/One question/)
    say("Your answer", "Always a problem.")
    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: "Goods in" },
    })
    say("Your answer", "A difference of 1 is fine.")
    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[0]!.draft).toBeUndefined()
    expect(sent[1]!.draft).toBeUndefined()
    expect(sent[2]!.draft).toMatchObject({
      name: "Goods in",
      formula: expect.anything(),
    })
  })
})
