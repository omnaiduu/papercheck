import { fireEvent, screen, waitFor } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Action, WorkflowDefinition } from "@shared/types"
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
  it("opens the same conversation, with the rule first and nothing to save", async () => {
    await open("/workflows/wf_leave/edit")
    const card = await screen.findByRole("region", { name: "The rule" })
    expect(card.textContent).toContain("Leave")
    expect(screen.getByLabelText("Your rule")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
  })
  it("tells the chat the rule on the screen", async () => {
    const sent: { draft?: WorkflowDefinition }[] = []
    server.events.on("request:start", async ({ request }) => {
      if (request.url.endsWith("/api/chat"))
        sent.push((await request.clone().json()) as (typeof sent)[number])
    })
    await open("/workflows/new")
    say("Your rule", "Everything on the order must be on the delivery note.")
    await screen.findByText(/One question/)
    say("Your answer", "Always a problem.")
    await screen.findByRole("region", { name: "The rule" })
    say("Your answer", "A difference of 1 is fine.")
    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[0]!.draft).toBeUndefined()
    expect(sent[1]!.draft).toBeUndefined()
    expect(sent[2]!.draft).toMatchObject({ formula: expect.anything() })
  })
})

describe("the chat when no answer comes", () => {
  it("says why, keeps what was written, and tries again with the draft", async () => {
    const sent: { messages: unknown[] }[] = []
    let broken = true
    server.events.on("request:start", async ({ request }) => {
      if (request.url.endsWith("/api/chat"))
        sent.push((await request.clone().json()) as (typeof sent)[number])
    })
    await open("/workflows/new", {}, [
      http.post("/api/chat", () => {
        if (!broken) return
        broken = false
        return HttpResponse.json(
          {
            error: {
              code: "model_failed",
              message: "The AI model is busy right now. Try again in a moment.",
            },
          },
          { status: 502 }
        )
      }),
    ])
    say("Your rule", "Everything on the order must be on the delivery note.")
    await screen.findByText("No answer came back.")
    expect(screen.getByText(/The AI model is busy right now/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await screen.findByText(/One question/)
    expect(sent).toHaveLength(2)
    // The same words once, not twice
    expect(sent[1]!.messages).toHaveLength(1)
  })
})
