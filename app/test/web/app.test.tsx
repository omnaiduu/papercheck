import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { http, HttpResponse } from "msw"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { RunSummary, WorkflowDefinition } from "@shared/types"
import { mergeActions } from "@/components/builder"
import { toSend } from "@/components/paper-picker"
import { duration, cellText } from "@/lib/format"
import { isPlainImage, pageName, refusal } from "@/lib/papers"
import { samplesFor } from "@/lib/samples"
import { outcomeOf } from "@/routes/workflows.$id.tests"
import { open, server } from "./setup"

beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }))

describe("workflows", () => {
  it("lists each workflow with its sentence and results", async () => {
    await open("/")
    const row = (
      await screen.findByRole("heading", { name: "Expense claims" })
    ).closest("a")!
    expect(within(row).getByText(/needs a receipt/)).toBeTruthy()
    expect(
      within(row).getByRole("img", { name: /^Pass \d+, Problem \d+/ })
    ).toBeTruthy()
  })
  it("helps a person who has none yet", async () => {
    await open("/", { empty: true })
    expect(
      await screen.findByRole("link", { name: "Write your first rule" })
    ).toBeTruthy()
  })
  it("shows the server's message when loading fails", async () => {
    await open("/workflows/unknown")
    expect((await screen.findByRole("alert")).textContent).toContain(
      "We could not find that."
    )
  })
})

describe("writing a rule", () => {
  it("offers approval only after the rule is understood, and saves what is shown", async () => {
    let saved: WorkflowDefinition | undefined
    const router = await open("/workflows/new")
    server.events.on("request:start", async ({ request }) => {
      if (request.method === "POST" && request.url.endsWith("/api/workflows"))
        saved = (
          (await request.clone().json()) as { definition: WorkflowDefinition }
        ).definition
    })
    expect(
      screen.queryByRole("button", { name: "Approve and save" })
    ).toBeNull()
    type(
      "Your rule",
      "Everything on the purchase order must be on the delivery note."
    )
    click("Send")
    await screen.findByText(/One question/)
    expect(
      screen.queryByRole("button", { name: "Approve and save" })
    ).toBeNull()
    type("Your answer", "Always a problem.")
    click("Send")
    await screen.findByText("100 cement bags ordered, 90 delivered.")
    type("Name", "Goods in")
    click("Approve and save")
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/workflows\/wf_/)
    )
    expect(saved?.name).toBe("Goods in")
    expect(
      await screen.findByRole("heading", { level: 1, name: "Goods in" })
    ).toBeTruthy()
  })
  it("refuses a webhook that is not https", async () => {
    await open("/workflows/wf_rental/edit")
    fireEvent.click(
      await screen.findByRole("button", { name: "Add an action" })
    )
    fireEvent.click(
      await screen.findByRole("radio", { name: "Call a webhook" })
    )
    type("Address", "http://example.com/hook")
    click("Add action")
    expect(await screen.findByText(/starts with https/)).toBeTruthy()
  })
  it("keeps actions edited by hand when the chat sends a new draft", () => {
    const action = (target: string) => ({
      id: target,
      when: ["pass" as const],
      type: "email" as const,
      target,
    })
    // The person removed "old" and added "mine". The new draft repeats "old" and adds "new".
    const merged = mergeActions(
      [action("mine")],
      [action("old")],
      [action("old"), action("new")]
    )
    expect(merged.map((a) => a.target)).toEqual(["mine", "new"])
  })
})

describe("visitors", () => {
  it("are asked to sign in, and then the action goes on", async () => {
    await open("/workflows/wf_leave", { owner: false })
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }))
    expect(await screen.findByText(/You are visiting/)).toBeTruthy()
    type("Owner key", "wrong")
    click("Sign in")
    expect(await screen.findByText(/That key is not right/)).toBeTruthy()
    type("Owner key", "owner")
    click("Sign in")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull()
    )
    expect(screen.getByRole("link", { name: "Check papers" })).toBeTruthy()
  })
})

describe("a result", () => {
  async function openWaiting() {
    const router = await open("/review")
    const [link] = await screen.findAllByRole("link", {
      name: /line manager's signature/,
    })
    await router.navigate({ to: link!.getAttribute("href")! })
    await screen.findByRole("heading", { level: 1, name: "Not sure" })
  }
  it("keeps the first reading and the first answer after a correction", async () => {
    await openWaiting()
    click("Correct")
    type("Right value for Signed by the line manager", "yes")
    expect(screen.getByText("1 value corrected")).toBeTruthy()
    fireEvent.click(
      within(screen.getByRole("region", { name: "Review" })).getByRole(
        "radio",
        { name: "Pass" }
      )
    )
    click("Save review")
    expect(
      await screen.findByRole("heading", { level: 1, name: "Pass" })
    ).toBeTruthy()
    expect(screen.getByText(/The app's answer was not sure/)).toBeTruthy()
    expect(screen.getByText(/Corrected by a person/).textContent).toContain(
      "could not be read"
    )
  })
  it("cannot be reviewed without an answer", async () => {
    await openWaiting()
    click("Save review")
    expect(await screen.findByText("Choose an answer.")).toBeTruthy()
  })
  it("explains what went wrong on request", async () => {
    await openWaiting()
    click("Explain what went wrong")
    expect(
      await screen.findByText(/Something covers the line manager/)
    ).toBeTruthy()
  })
  it("keeps the message when sending fails", async () => {
    await openWaiting()
    server.use(
      http.post("/api/runs/:id/explain", () =>
        HttpResponse.json(
          {
            error: {
              code: "daily_limit",
              message: "The daily limit is reached.",
            },
          },
          { status: 429 }
        )
      )
    )
    click("Explain what went wrong")
    expect(await screen.findByText("The daily limit is reached.")).toBeTruthy()
  })
})

describe("the API key", () => {
  it("is shown once, also inside the example", async () => {
    await open("/workflows/wf_expenses/settings")
    fireEvent.click(
      await screen.findByRole("button", { name: "Make a new key" })
    )
    click("Make key")
    expect(
      await screen.findByText("Copy the key now. It is not shown again.")
    ).toBeTruthy()
    expect(screen.getByText(/Authorization: Bearer pck_example/)).toBeTruthy()
  })
})

describe("papers", () => {
  const file = (name: string, size = 5, mime = "") =>
    new File([new Uint8Array(size)], name, { type: mime })
  const paper = (name: string, pages: number) => ({
    document: "a",
    original: file(name),
    pages: Array.from({ length: pages }, (_, i) => ({
      url: "",
      file: file(pageName(name, i + 1)),
    })),
  })
  it("names each page after its file", () =>
    expect(pageName("my.order.pdf", 2)).toBe("my.order p2.jpg"))
  it("refuses other kinds, empty files and files over 10 MB", () => {
    expect(refusal(file("a.docx"))).toContain("not a PDF")
    expect(refusal(file("a.pdf", 0))).toContain("empty")
    expect(refusal(file("a.pdf", 10 * 1024 * 1024 + 1))).toContain("10 MB")
    expect(refusal(file("a.PDF"))).toBeNull()
  })
  it("sends one file for each page, or whole PDFs when there would be more than 10 files", () => {
    expect(
      toSend([paper("a.pdf", 3), paper("b.jpg", 1)]).map((f) => f.file.name)
    ).toEqual(["a p1.jpg", "a p2.jpg", "a p3.jpg", "b p1.jpg"])
    expect(
      toSend([paper("a.pdf", 12), paper("b.jpg", 1)]).map((f) => f.file.name)
    ).toEqual(["a.pdf", "b p1.jpg"])
  })
})

describe("photos that can be sent as they are", () => {
  const exif = (direction: number) =>
    new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      0,
      34,
      0x45,
      0x78,
      0x69,
      0x66,
      0,
      0,
      0x4d,
      0x4d,
      0,
      42,
      0,
      0,
      0,
      8,
      0,
      1,
      0x01,
      0x12,
      0,
      3,
      0,
      0,
      0,
      1,
      0,
      direction,
      0,
      0,
      0,
      0,
      0,
      0,
      0xff,
      0xda,
    ])
  it("are upright JPEG, PNG or WebP by their content", () => {
    expect(isPlainImage(exif(1))).toBe(true)
    expect(isPlainImage(exif(6))).toBe(false)
    expect(isPlainImage(new TextEncoder().encode("xPNG data"))).toBe(true)
    expect(isPlainImage(new TextEncoder().encode("xPNG eXIf"))).toBe(false)
    expect(isPlainImage(new TextEncoder().encode("RIFF1234WEBP"))).toBe(true)
    expect(
      isPlainImage(new TextEncoder().encode("GIF89a, named photo.png"))
    ).toBe(false)
  })
  it("samples are offered only for the demo rule they belong to", () => {
    const documents = [{ key: "form", label: "", description: "" }]
    expect(samplesFor({ name: "Leave requests", documents })).toHaveLength(2)
    expect(samplesFor({ name: "Leave requests", documents: [] })).toHaveLength(
      0
    )
    expect(samplesFor({ name: "My own rule", documents })).toHaveLength(0)
  })
})

describe("settings", () => {
  it("are hidden from visitors", async () => {
    await open("/settings", { owner: false })
    expect(await screen.findByText("Only the owner sees these")).toBeTruthy()
  })
  it("name the address that is wrong and save the rest once it is fixed", async () => {
    await open("/settings")
    fireEvent.change(await screen.findByLabelText("Email addresses"), {
      target: { value: "a@b.com\nnot-an-address" },
    })
    click("Save senders")
    expect(
      await screen.findByText("Not a full email address: not-an-address")
    ).toBeTruthy()
    type("Email addresses", "a@b.com, A@b.com")
    click("Save senders")
    expect(await screen.findByText("Approved senders saved.")).toBeTruthy()
  })
})

describe("small texts", () => {
  it("compares a test with the right answer", () => {
    const lastRun = (over: Partial<RunSummary>) =>
      ({ status: "done", verdict: "pass", ...over }) as RunSummary
    expect(outcomeOf({ expected: "pass", lastRun: null })).toBe("never")
    expect(outcomeOf({ expected: "pass", lastRun: lastRun({}) })).toBe("right")
    expect(outcomeOf({ expected: "problem", lastRun: lastRun({}) })).toBe(
      "wrong"
    )
    expect(
      outcomeOf({
        expected: "pass",
        lastRun: lastRun({ status: "failed", verdict: null }),
      })
    ).toBe("stopped")
  })
  it("formats values and times", () => {
    expect(cellText(1234.5, "money")).toBe("1,234.50")
    expect(cellText("2026-12-09", "date")).toBe("9 Dec 2026")
    expect(cellText(false, "boolean")).toBe("No")
    expect(duration(61_000)).toBe("1 min 1 s")
  })
})
