/** The rule helper on the page where a rule is written. The numbers are the points of its screen. */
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
import { replyResponse } from "@shared/chat-stream"
import { explain } from "@shared/explain"
import type { WorkflowDefinition } from "@shared/types"
import { receiptRule } from "@/mocks/receipts"
import { mockCalls, MockError } from "@/mocks/trpc"
import { open, server } from "./setup"

// Whole journeys through the page: on a busy computer they need longer than the usual five seconds
vi.setConfig({ testTimeout: 30_000 })
beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

/** Every call to the server, by name, with what was sent. */
let calls: { name: string; body: unknown }[] = []
const sentTo = (name: string) => calls.filter((c) => c.name === name)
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
const results = () => screen.findByRole("table", { name: "Your examples" })
const row = async (paper: string) =>
  within(await results())
    .getByRole("rowheader", { name: paper })
    .closest("tr")!
const png = (name: string) =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])], name, {
    type: "image/png",
  })
const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Choose example papers"), {
    target: { files },
  })
const mark = async (paper: string, as: "Fine" | "Has a problem") =>
  fireEvent.click(
    within(
      await screen.findByRole("radiogroup", { name: `Is ${paper} fine?` })
    ).getByRole("radio", { name: as })
  )
/** A new rule about receipts, written in the chat. */
const receiptChat = (rule: () => WorkflowDefinition = () => receiptRule) =>
  http.post("/api/chat", () => {
    const definition = rule()
    const reply = replyResponse({
      message: "Here is what I understood.",
      draft: definition,
      explanation: explain(definition),
    })
    return new HttpResponse(reply.body, {
      headers: { "Content-Type": "text/event-stream" },
    })
  })
const atMost = (n: number): WorkflowDefinition => ({
  ...receiptRule,
  formula: { le: [{ field: "receipt.total" }, { const: n }] },
})
const newRule = async (instead: Parameters<typeof server.use> = []) => {
  const router = await open("/workflows/new", {}, [...instead, receiptChat()])
  say("Your rule", "A receipt passes when the total is at most 55,000.")
  await screen.findByText("How it would answer")
  return router
}
const samples = async (instead: Parameters<typeof server.use> = []) => {
  const router = await open("/workflows/new", {}, instead)
  fireEvent.click(await find("Try with sample receipts"))
  await results()
  return router
}

describe("1. a new rule", () => {
  it("can start from sample receipts, which are read already", async () => {
    const router = await samples()
    expect(router.state.location.pathname).toMatch(/\/edit$/)
    expect(screen.getByText(/invented and already read/)).toBeTruthy()
    for (const n of [1, 2, 3]) expect(await row(`Receipt ${n}`)).toBeTruthy()
    // Nothing was sent to the AI to show them
    expect(sentTo("tests.look")).toHaveLength(0)
    expect(sentTo("tests.runAll")).toHaveLength(0)
    expect(
      screen.queryByRole("button", { name: "Find safer checks" })
    ).toBeNull()
  })
})

describe("2. example papers", () => {
  it("asks for the rule first", async () => {
    await open("/workflows/new")
    click("Add example papers")
    expect(screen.getByText(/Write your rule first/)).toBeTruthy()
    expect(sentTo("workflows.create")).toHaveLength(0)
  })
  it("saves a draft quietly, once, and wants a mark for each paper", async () => {
    const router = await newRule()
    choose(png("receipt-1.png"), png("receipt-2.png"))
    await screen.findByRole("radiogroup", { name: "Is receipt-2.png fine?" })
    expect(sentTo("workflows.create")).toHaveLength(1)
    expect(sentTo("workflows.setStatus")).toHaveLength(0)
    expect(router.state.location.pathname).toBe("/workflows/new")
    expect(screen.getAllByText("Not read yet")).toHaveLength(2)
    expect((await find("Find safer checks")).hasAttribute("disabled")).toBe(
      true
    )
    await mark("receipt-1.png", "Fine")
    await mark("receipt-2.png", "Has a problem")
    await waitFor(async () =>
      expect((await find("Find safer checks")).hasAttribute("disabled")).toBe(
        false
      )
    )
    expect(sentTo("tests.setExpected")).toHaveLength(2)
    // Nothing is read by itself
    expect(sentTo("tests.look")).toHaveLength(0)
    expect(sentTo("tests.runAll")).toHaveLength(0)
    expect(screen.queryByRole("table", { name: "Your examples" })).toBeNull()
  })
  it("keeps a mark when an older list of the papers arrives after it", async () => {
    let last: unknown
    server.events.on("response:mocked", async ({ request, response }) => {
      if (request.url.includes("/tests.list"))
        last = await response.clone().json()
    })
    await newRule()
    choose(png("receipt-1.png"))
    await screen.findByRole("radiogroup", { name: "Is receipt-1.png fine?" })
    await waitFor(() => expect(last).toBeTruthy())
    // The list that the second upload asks for is slow, and still says that nothing is marked
    const old = last
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    let asked = false
    server.use(
      http.get(
        "/api/trpc/tests.list",
        async () => {
          asked = true
          await held
          return HttpResponse.json(old as object)
        },
        { once: true }
      )
    )
    choose(png("receipt-2.png"))
    await waitFor(() => expect(asked).toBe(true))
    await mark("receipt-1.png", "Fine")
    release()
    await screen.findByRole("radiogroup", { name: "Is receipt-2.png fine?" })
    await new Promise((done) => setTimeout(done, 100))
    const fine = within(
      screen.getByRole("radiogroup", { name: "Is receipt-1.png fine?" })
    ).getByRole("radio", { name: "Fine" })
    expect(fine.getAttribute("aria-checked")).toBe("true")
  })
  it("says in plain words why a file was not added", async () => {
    await newRule()
    choose(new File(["words"], "notes.txt", { type: "text/plain" }))
    expect(
      await screen.findByText("notes.txt is not a PDF, JPG, PNG or WebP file.")
    ).toBeTruthy()
    expect(sentTo("workflows.create")).toHaveLength(0)
  })
  it("takes three at most, and a paper can be taken out again", async () => {
    await newRule()
    choose(...[1, 2, 3, 4].map((n) => png(`receipt-${n}.png`)))
    expect(await screen.findByText(/Only three example papers/)).toBeTruthy()
    await screen.findByRole("radiogroup", { name: "Is receipt-3.png fine?" })
    expect(screen.queryByText("receipt-4.png")).toBeNull()
    expect((await find("Add example papers")).hasAttribute("disabled")).toBe(
      true
    )
    click("Remove receipt-2.png")
    await waitFor(() => expect(screen.queryByText("receipt-2.png")).toBeNull())
    expect(sentTo("tests.delete")).toHaveLength(1)
  })
})

const readOwnPapers = async (instead: Parameters<typeof server.use> = []) => {
  await newRule(instead)
  choose(png("receipt-1.png"), png("receipt-2.png"), png("receipt-3.png"))
  await mark("receipt-1.png", "Fine")
  await mark("receipt-2.png", "Has a problem")
  await mark("receipt-3.png", "Fine")
  const button = await find("Find safer checks")
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false))
  fireEvent.click(button)
}

describe("3. find safer checks", () => {
  it("names the amounts, then reads them too, and shows the results", async () => {
    await readOwnPapers()
    await results()
    expect(sentTo("tests.look")).toHaveLength(1)
    expect(sentTo("tests.runAll").map((c) => c.body)).toEqual([
      expect.objectContaining({ alsoRead: true }),
    ])
    expect(screen.getAllByText("Read")).toHaveLength(3)
    expect(
      screen.queryByRole("button", { name: "Find safer checks" })
    ).toBeNull()
  })
  it("keeps the rule when the free plan is used up", async () => {
    await readOwnPapers(
      mockCalls({
        tests: {
          look: () => {
            throw new MockError(
              429,
              "too_many",
              "The free plan is used up for now. Please try again tomorrow."
            )
          },
        },
      })
    )
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The free plan is used up for now."
    )
    expect(sentTo("tests.runAll")).toHaveLength(0)
    expect(screen.getByText("How it would answer")).toBeTruthy()
  })
})

/** In the samples MEMBER SAVE is not yet known to be a discount. */
const sumCard = async () =>
  (
    await screen.findByRole("heading", {
      name: /^Subtotal.*plus tax.*only when printed/,
    })
  ).closest("li")!
const answer = async () => {
  fireEvent.click(await find("MEMBER SAVE is taken off"))
  await find("Add")
}

describe("4. suggestions", () => {
  it("asks about a sum that is off on a fine paper, and tells the server the answer", async () => {
    await samples()
    expect(
      await screen.findByText(/On Receipt 3 it comes out 5,000 too high/)
    ).toBeTruthy()
    // Not offered as a check while it would fail a fine paper
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull()
    await answer()
    expect(sentTo("tests.setKind").map((c) => c.body)).toEqual([
      expect.objectContaining({
        field: "receipt.also_member_save",
        kind: "discount",
      }),
    ])
  })
  it("says what a check rests on and what it would stop, and adds it", async () => {
    await samples()
    await answer()
    const card = await sumCard()
    expect(card.textContent).toContain(
      "Adds up on Receipt 1, Receipt 2 and Receipt 3."
    )
    expect(card.textContent).toMatch(
      /Stops (\d+) of \1 wrong copies; your rule alone stops \d+\./
    )
    fireEvent.click(within(card).getByRole("button", { name: "Add" }))
    await screen.findByRole("button", { name: "Undo last change" })
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull()
  })
  it("can be skipped, and the keyboard stays with the examples", async () => {
    await samples()
    fireEvent.click(await find("Skip"))
    expect(screen.queryByText(/too high/)).toBeNull()
    expect(document.activeElement?.textContent).toBe("Your example papers")
  })
})

describe("5. every example at every change", () => {
  const loosen = async () => {
    let limit = 55_000
    await samples([receiptChat(() => atMost(limit))])
    limit = 60_000
    say("Your rule", "60,000 is fine too.")
    await screen.findByText(/the rule now passes it/)
  }
  it("shows before and after, and blocks a paper that now wrongly passes", async () => {
    await loosen()
    const marked = await row("Receipt 2")
    expect(marked.textContent).toContain("ProblemProblemPass")
    expect(marked.dataset.loosened).toBe("true")
    expect(screen.getByRole("columnheader", { name: "Before" })).toBeTruthy()
    expect((await find("Looks right, save it")).hasAttribute("disabled")).toBe(
      true
    )
  })
  it("lets the person undo the change", async () => {
    await loosen()
    click("Undo the change")
    await waitFor(() =>
      expect(screen.queryByText(/the rule now passes it/)).toBeNull()
    )
    expect((await find("Looks right, save it")).hasAttribute("disabled")).toBe(
      false
    )
  })
  it("or change the mark, after asking", async () => {
    await loosen()
    click("Change the mark")
    const dialog = await screen.findByRole("alertdialog")
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Mark as Fine" })
    )
    await waitFor(() =>
      expect(screen.queryByText(/the rule now passes it/)).toBeNull()
    )
    expect(sentTo("tests.setExpected")).toHaveLength(1)
  })
})

describe("6. changes in the chat", () => {
  it("tell the server that there are examples, and can be undone", async () => {
    let limit = 55_000
    await samples([receiptChat(() => atMost(limit))])
    limit = 50_000
    say("Your rule", "Make it 50,000.")
    await screen.findByRole("button", { name: "Undo last change" })
    const sent = sentTo("chat").at(-1)!.body as {
      withExamples?: boolean
      workflowId?: string
    }
    expect(sent.withExamples).toBe(true)
    expect(sent.workflowId).toBeTruthy()
    expect((await row("Receipt 1")).textContent).toContain("Pass")
    click("Undo last change")
    await waitFor(() =>
      expect(screen.queryByRole("columnheader", { name: "Before" })).toBeNull()
    )
  })
})

/** The button waits while papers are being read. */
const press = async (name: string) => {
  const button = await find(name)
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false))
  fireEvent.click(button)
}

describe("7. saving", () => {
  it("needs no last check for the samples", async () => {
    const router = await samples()
    await press("Looks right, save it")
    await waitFor(() =>
      expect(router.state.location.pathname).not.toMatch(/edit/)
    )
    expect(sentTo("tests.runAll")).toHaveLength(0)
    expect(sentTo("workflows.setStatus")).toHaveLength(1)
  })
  it("reads own papers once more, as real papers, and then saves", async () => {
    await readOwnPapers()
    await results()
    await press("Looks right, save it")
    expect(
      await screen.findByText(
        "Right on your 3 examples. Other papers can still differ."
      )
    ).toBeTruthy()
    expect(sentTo("tests.runAll").at(-1)!.body).not.toHaveProperty("alsoRead")
    expect(sentTo("workflows.setStatus")).toHaveLength(0)
    click("Save it")
    await waitFor(() => expect(sentTo("workflows.setStatus")).toHaveLength(1))
  })
  it("never loses the rule when the last check is refused", async () => {
    await readOwnPapers()
    await results()
    server.use(
      ...mockCalls({
        tests: {
          runAll: () => {
            throw new MockError(
              429,
              "too_many",
              "The free plan is used up for now. Please try again tomorrow."
            )
          },
        },
      })
    )
    await press("Looks right, save it")
    await screen.findByText(/Your rule is not lost/)
    click("Save as a draft")
    expect(await screen.findByText("Saved. It is not on yet.")).toBeTruthy()
    expect(sentTo("workflows.setStatus")).toHaveLength(0)
  })
})

describe("8. an impatient visitor", () => {
  const rule = () => screen.getByLabelText("Your rule")

  it("can look at an example paper large, and close it with Esc", async () => {
    await samples()
    const look = await find("Look at Receipt 1")
    look.focus()
    fireEvent.click(look) // Enter on a button is a click
    const dialog = await screen.findByRole("dialog", { name: "Receipt 1" })
    expect(within(dialog).getByRole("img", { name: /^Receipt 1/ })).toBeTruthy()
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
  it("has a way from the papers down to what they say", async () => {
    await samples()
    const seen = vi.spyOn(Element.prototype, "scrollIntoView")
    fireEvent.click(await find("See what the rule says"))
    const title = screen.getByRole("heading", { name: "Your example papers" })
    expect(seen.mock.contexts).toContain(title)
    expect(document.activeElement).toBe(title)
    seen.mockRestore()
  })
  it("still has own papers checked after the sample draft is opened again", async () => {
    const router = await samples()
    const { id } = router.state.matches.at(-1)!.params as { id: string }
    click("Remove Receipt 1")
    await waitFor(() => expect(screen.queryByText("Receipt 1")).toBeNull())
    choose(png("mine.png"))
    await mark("mine.png", "Fine")
    // As after a reload: the page no longer knows that a paper was added
    await router.navigate({ to: "/", ignoreBlocker: true })
    await router.navigate({
      to: "/workflows/$id/edit",
      params: { id },
      search: { samples: true },
    })
    await screen.findByRole("radiogroup", { name: "Is mine.png fine?" })
    expect(screen.queryByText("Sample, already read")).toBeNull()
    await press("Looks right, save it")
    await waitFor(() => expect(sentTo("tests.runAll")).toHaveLength(1))
  })
  it("may drop a file anywhere on the page without leaving it", async () => {
    await newRule()
    const file = png("receipt-1.png")
    const dataTransfer = { files: [file], types: ["Files"] }
    const results = screen.getByText("How it would answer")
    // false: the browser was stopped from opening the file
    expect(fireEvent.dragOver(results, { dataTransfer })).toBe(false)
    expect(fireEvent.drop(results, { dataTransfer })).toBe(false)
    await screen.findByRole("radiogroup", { name: "Is receipt-1.png fine?" })
  })
  it("is told to write the rule first when a file is dropped too early", async () => {
    await open("/workflows/new")
    const dataTransfer = { files: [png("a.png")], types: ["Files"] }
    expect(fireEvent.drop(rule(), { dataTransfer })).toBe(false)
    expect(await screen.findByText(/Write your rule first/)).toBeTruthy()
    // Text that is dragged into the box stays the browser's business
    expect(
      fireEvent.drop(rule(), { dataTransfer: { files: [], types: ["text"] } })
    ).toBe(true)
  })
  it("sees the papers as they are when one was removed somewhere else", async () => {
    await samples(
      mockCalls({
        tests: {
          setKind: () => {
            throw new MockError(404, "not_found", "This amount does not exist.")
          },
        },
      })
    )
    const before = sentTo("tests.list").length
    const read = sentTo("tests.examples").length
    fireEvent.click(await find("MEMBER SAVE is taken off"))
    await waitFor(() => {
      expect(sentTo("tests.list").length).toBeGreaterThan(before)
      expect(sentTo("tests.examples").length).toBeGreaterThan(read)
    })
  })
  it("asks the server once when an answer is pressed twice", async () => {
    await samples()
    const button = await find("MEMBER SAVE is taken off")
    fireEvent.click(button)
    fireEvent.click(button)
    await find("Add")
    expect(sentTo("tests.setKind")).toHaveLength(1)
  })
  it("is not told any longer that a paper was left out, once one is removed", async () => {
    await newRule()
    choose(...[1, 2, 3, 4].map((n) => png(`receipt-${n}.png`)))
    await screen.findByRole("radiogroup", { name: "Is receipt-3.png fine?" })
    click("Remove receipt-2.png")
    await waitFor(() =>
      expect(screen.queryByText(/Only three example papers/)).toBeNull()
    )
  })
})
