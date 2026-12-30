import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { RunDetail } from "@shared/types"
import { api } from "@/lib/api"
import { chatTransport } from "@/lib/chat"
import { client } from "@/lib/trpc"
import { mockCalls } from "@/mocks/trpc"
import { open, server } from "./setup"

beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone

describe("the time zone", () => {
  it("can be set by the owner, but only to one that exists", async () => {
    await open("/settings")
    const box = await screen.findByLabelText("Your time zone")
    expect((box as HTMLInputElement).value).toBe("UTC")
    const save = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: "Save time zone" })
    expect(save().disabled).toBe(true)
    fireEvent.change(box, { target: { value: "Mars/Olympus" } })
    expect(screen.getByText(/such as Asia\/Kolkata/)).toBeTruthy()
    expect(save().disabled).toBe(true)
    fireEvent.change(box, { target: { value: "Asia/Kolkata" } })
    expect(screen.getByText(/^It is \d+ \w+ \d{4} there now\.$/)).toBeTruthy()
    fireEvent.click(save())
    expect(await screen.findByText(/Time zone saved/)).toBeTruthy()
    await waitFor(() => expect(save().disabled).toBe(true))
    // The other setting was not touched
    expect(
      screen.getByLabelText<HTMLTextAreaElement>("Email addresses").value
    ).toContain("hannah@marlowstreet.example")
  })
  it("of the browser goes with everything that a person sends", async () => {
    const seen: (string | null)[] = []
    server.use(
      http.post("/api/workflows/:id/runs", ({ request }) => {
        seen.push(request.headers.get("X-Time-Zone"))
        return HttpResponse.json({})
      }),
      http.post("/api/chat", () => new HttpResponse("data: [DONE]\n\n"))
    )
    server.events.on("request:start", ({ request }) => {
      if (request.url.includes("/api/chat"))
        seen.push(request.headers.get("X-Time-Zone"))
    })
    await api.startRun("w", [], "test", null, "key")
    await chatTransport.sendMessages({
      trigger: "submit-message",
      chatId: "chat",
      messageId: undefined,
      abortSignal: undefined,
      messages: [
        { id: "u", role: "user", parts: [{ type: "text", text: "A form" }] },
      ],
    })
    expect(seen).toEqual([HERE, HERE])
  })
  it("shows in a result as the day that was used, when the rule asks for today", async () => {
    const router = await open("/")
    const [{ id }] = await client.runs.list.query({ review: true })
    const run = await client.runs.get.query({ id })
    const show = async (name: string, over: Partial<RunDetail>) => {
      server.use(...mockCalls({ runs: { get: () => ({ ...run, ...over }) } }))
      await act(() =>
        router.navigate({ to: "/runs/$id", params: { id: name } })
      )
      await screen.findByText("Started")
    }
    await show("a", { today: "2026-12-29" })
    expect(screen.queryByText(/“Today” was/)).toBeNull()
    await show("b", {
      today: "2026-12-29",
      definition: {
        ...run.definition,
        formula: { le: [{ const: "2026-01-01" }, { today: true }] },
      },
    })
    expect(await screen.findByText("“Today” was 29 Dec 2026")).toBeTruthy()
  })
})
