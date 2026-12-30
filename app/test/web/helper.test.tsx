/** The page where a rule is made: one conversation, in which every tool draws its own card. */
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import type { ChatRequest } from "@shared/chat-types"
import { FREE_PLAN_USED } from "@shared/limits-text"
import { open, server } from "./setup"

// Whole journeys through the page: on a busy computer they need longer than the usual five seconds
vi.setConfig({ testTimeout: 30_000 })
beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

/** Every call to the server, by name, with what was sent. */
let calls: { name: string; body: unknown }[] = []
const sentTo = (name: string) => calls.filter((c) => c.name === name)
const chats = () => sentTo("chat").map((c) => c.body as ChatRequest)
beforeEach(() => {
  calls = []
  // jsdom can neither open a picture nor give it an address
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 10,
    height: 10,
    close() {},
  }))
  URL.createObjectURL = () => "blob:paper"
  URL.revokeObjectURL = () => {}
  server.events.on("request:start", async ({ request }) => {
    const name = new URL(request.url).pathname.replace(/^\/api\/(trpc\/)?/, "")
    const sent =
      request.headers.get("content-type")?.includes("json") &&
      (await request.clone().text())
    const body: unknown = sent ? JSON.parse(sent) : null
    calls.push({ name, body })
  })
})

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }))
const find = (name: string | RegExp) => screen.findByRole("button", { name })
const say = (label: string, text: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } })
  click("Send")
}
const png = (name: string) =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])], name, {
    type: "image/png",
  })
const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Choose papers"), {
    target: { files },
  })
const ruleCard = () => screen.findByRole("region", { name: "The rule" })
const results = async () =>
  (await screen.findAllByRole("region", { name: "Results on your papers" })).at(
    -1
  )!
const toSend = () => screen.findByRole("list", { name: "Papers to send" })
/** A rule about receipts, from two sentences. */
const receiptRule = async () => {
  await open("/workflows/new")
  say("Your rule", "A receipt passes when the total is at most 55,000.")
  await screen.findByText(/One question/)
  say("Your answer", "Yes.")
  await ruleCard()
}

describe("the start", () => {
  it("says that papers can be dropped, and offers two kinds of invented ones", async () => {
    await open("/workflows/new")
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Drop your papers here or describe the rule",
      })
    ).toBeTruthy()
    expect(await find("Try with sample receipts")).toBeTruthy()
    expect(await find("Try with sample leave forms")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Send" })).toHaveProperty(
      "disabled",
      true
    )
  })
  it("shows the sample receipts and their rule, without asking the AI", async () => {
    const router = await open("/workflows/new")
    fireEvent.click(await find("Try with sample receipts"))
    await ruleCard()
    expect(router.state.location.pathname).toMatch(/\/edit$/)
    const papers = await screen.findByRole("list", {
      name: "Papers in this conversation",
    })
    await waitFor(() =>
      expect(within(papers).getAllByRole("listitem")).toHaveLength(3)
    )
    expect(chats()).toHaveLength(0)
  })
  it("sends the sample leave forms at once", async () => {
    await open("/workflows/new", {}, [
      http.get("/samples/:name", () =>
        HttpResponse.arrayBuffer(
          new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]).buffer
        )
      ),
    ])
    fireEvent.click(await find("Try with sample leave forms"))
    await screen.findByText(/What should be true/)
    expect(chats()).toHaveLength(1)
    expect(chats()[0]!.newPapers).toHaveLength(2)
  })
})

describe("papers", () => {
  it("can be sent without words, and are shown in the message", async () => {
    await open("/workflows/new")
    choose(png("one.png"), png("two.png"))
    const list = await toSend()
    await waitFor(() =>
      expect(
        within(list).getAllByRole("button", { name: /^Remove/ })
      ).toHaveLength(2)
    )
    click("Send")
    await screen.findByText(/I see 2 papers/)
    const [sent] = chats()
    expect(sent!.newPapers).toHaveLength(2)
    expect(sent!.workflowId).toBeTruthy()
    // The draft is made once, with no rule in it
    expect(sentTo("workflows.create")).toHaveLength(1)
    const shown = screen.getByRole("list", {
      name: "Papers sent with this message",
    })
    expect(within(shown).getByText("two.png")).toBeTruthy()
    expect(screen.queryByRole("list", { name: "Papers to send" })).toBeNull()
  })
  it("can be taken out again before they are sent", async () => {
    await open("/workflows/new")
    choose(png("one.png"))
    fireEvent.click(await find("Remove one.png"))
    await waitFor(() => expect(screen.queryByText("one.png")).toBeNull())
    expect(sentTo("tests.delete")).toHaveLength(1)
  })
  it("may be dropped anywhere on the page without leaving it", async () => {
    await open("/workflows/new")
    const dataTransfer = { files: [png("a.png")], types: ["Files"] }
    const heading = screen.getByRole("heading", { level: 1 })
    // false: the browser was stopped from opening the file
    expect(fireEvent.dragOver(heading, { dataTransfer })).toBe(false)
    expect(fireEvent.drop(heading, { dataTransfer })).toBe(false)
    expect(await find("Remove a.png")).toBeTruthy()
  })
  it("says in plain words why a file was not added", async () => {
    await open("/workflows/new")
    choose(new File(["words"], "notes.txt", { type: "text/plain" }))
    expect(
      await screen.findByText("notes.txt is not a PDF, JPG, PNG or WebP file.")
    ).toBeTruthy()
    expect(sentTo("workflows.create")).toHaveLength(0)
  })
  it("takes five at most", async () => {
    await open("/workflows/new")
    choose(...[1, 2, 3, 4, 5, 6].map((n) => png(`p${n}.png`)))
    expect(await screen.findByText(/p6.png was left out/)).toBeTruthy()
    expect(await find("Remove p5.png")).toBeTruthy()
  })
})

describe("the cards", () => {
  it("draw the rule, and what code found on each paper", async () => {
    await open("/workflows/new")
    choose(png("leave-signed.png"), png("leave-over-balance.png"))
    await find("Remove leave-over-balance.png")
    say("Your rule", "Both signatures must be there.")
    const card = await ruleCard()
    expect(within(card).getByRole("button", { name: "Details" })).toBeTruthy()
    const found = await results()
    expect(within(found).getAllByRole("listitem")).toHaveLength(2)
    expect(found.textContent).toContain("Pass")
    expect(found.textContent).toContain("Problem")
  })
  it("open the details, and a name changed there goes with the next words", async () => {
    await receiptRule()
    fireEvent.click(
      within(await ruleCard()).getByRole("button", { name: "Details" })
    )
    const sheet = await screen.findByRole("dialog")
    expect(within(sheet).getByText("How it would answer")).toBeTruthy()
    fireEvent.change(within(sheet).getByLabelText("Name"), {
      target: { value: "Goods in" },
    })
    fireEvent.keyDown(sheet, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    say("Your answer", "A difference of 1 is fine.")
    await waitFor(() => expect(chats()).toHaveLength(3))
    expect(chats()[2]!.draft?.name).toBe("Goods in")
  })
  it("offer short answers to tap", async () => {
    await receiptRule()
    const group = await screen.findByRole("group", { name: "Quick replies" })
    fireEvent.click(
      within(group).getByRole("button", { name: "What could be better?" })
    )
    await waitFor(() => expect(chats()).toHaveLength(3))
    expect(JSON.stringify(chats()[2]!.messages.at(-1))).toContain(
      "What could be better?"
    )
  })
  it("note what the person says of a paper", async () => {
    await open("/workflows/new")
    choose(png("leave-signed.png"), png("leave-signed-2.png"))
    await find("Remove leave-signed-2.png")
    say("Your rule", "Both signatures must be there.")
    await ruleCard()
    say("Your answer", "Form 2 is wrong.")
    expect(await screen.findByText("Noted: paper 2 has a problem")).toBeTruthy()
    expect((await results()).textContent).toContain(
      "Marked as a problem, and it passes."
    )
  })
})

describe("saving", () => {
  const ask = async () => {
    await receiptRule()
    say("Your answer", "Save it")
    return screen.findByRole("group", { name: "Save this rule" })
  }
  it("saves only when the person presses, and then offers what comes next", async () => {
    const card = await ask()
    expect(card.textContent).toContain("Nothing is saved until you press Save.")
    expect(chats()).toHaveLength(3)
    fireEvent.click(within(card).getByRole("button", { name: "Save" }))
    expect(
      await screen.findByRole("button", { name: "Send other papers" })
    ).toBeTruthy()
    // The answer goes into the card that asked, not into a second one below it
    expect(
      screen.getAllByRole("group", { name: "Save this rule" })
    ).toHaveLength(1)
    expect(await find("Open the workflow")).toBeTruthy()
    const sent = chats().at(-1)!
    expect(sent.workflowId).toBeTruthy()
    expect(sent.draft).toBeTruthy()
    expect(JSON.stringify(sent.messages.at(-1))).toContain('"approved":true')
  })
  it("keeps a name changed while the card waits, and saves that", async () => {
    const card = await ask()
    fireEvent.click(
      within(await ruleCard()).getByRole("button", { name: "Details" })
    )
    const sheet = await screen.findByRole("dialog")
    fireEvent.change(within(sheet).getByLabelText("Name"), {
      target: { value: "Goods in" },
    })
    fireEvent.keyDown(sheet, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(card.textContent).toContain("Save “Goods in”?")
    fireEvent.click(within(card).getByRole("button", { name: "Save" }))
    expect(
      await screen.findByText("Saved “Goods in” and turned it on.")
    ).toBeTruthy()
    expect(chats().at(-1)!.draft?.name).toBe("Goods in")
  })
  it("says that the free plan is used up, not that no answer came", async () => {
    await open("/workflows/new", {}, [
      http.post("/api/chat", () => {
        const body = [{ type: "error", errorText: FREE_PLAN_USED }]
          .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
          .join("")
        return new HttpResponse(body, {
          headers: {
            "Content-Type": "text/event-stream",
            "x-vercel-ai-ui-message-stream": "v1",
          },
        })
      }),
    ])
    say("Your rule", "A receipt passes when the total is at most 55,000.")
    const chat = await screen.findByRole("region", { name: "Chat" })
    expect(await within(chat).findByText(FREE_PLAN_USED)).toBeTruthy()
    expect(screen.queryByText("No answer came back.")).toBeNull()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })
  it("saves nothing when the person says not now", async () => {
    const card = await ask()
    fireEvent.click(within(card).getByRole("button", { name: "Not now" }))
    expect(await screen.findByText("Not saved.")).toBeTruthy()
    expect(
      screen.queryByRole("button", { name: "Send other papers" })
    ).toBeNull()
  })
  it("can run the saved rule on the papers of the conversation", async () => {
    const router = await open("/workflows/new")
    choose(png("leave-signed.png"))
    await find("Remove leave-signed.png")
    say("Your rule", "Both signatures must be there.")
    await ruleCard()
    say("Your answer", "Save it")
    fireEvent.click(await find("Save"))
    fireEvent.click(await find("Run it on these papers"))
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/\/tests$/)
    )
    expect(sentTo("tests.runAll")).toHaveLength(1)
  })
})

describe("a paper that nobody marked", () => {
  it("shows what the app answered, and no right or wrong", async () => {
    const router = await open("/workflows/new")
    choose(png("leave-signed.png"))
    await find("Remove leave-signed.png")
    say("Your rule", "Both signatures must be there.")
    await ruleCard()
    say("Your answer", "Save it")
    fireEvent.click(await find("Save"))
    fireEvent.click(await find("Run it on these papers"))
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/\/tests$/)
    )
    const row = (
      await screen.findByRole("heading", { name: "leave-signed.png" })
    ).closest("li")!
    await waitFor(() => expect(row.textContent).toContain("Answered"))
    expect(row.textContent).not.toMatch(/Right answer|Wrong|Not sure/)
  })
})
