import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { http, HttpResponse } from "msw"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { evaluate } from "@shared/engine"
import type {
  AskAnswer,
  RunDetail,
  RunSummary,
  ScalarField,
  WorkflowDefinition,
} from "@shared/types"
import { parseCell } from "@shared/values"
import { SHOWN } from "@/components/first-look"
import { mergeActions } from "@/components/builder"
import { ruleParts } from "@/components/rule"
import { toSend } from "@/components/paper-picker"
import { duration, cellText } from "@/lib/format"
import { isPlainImage, pageName, refusal } from "@/lib/papers"
import { samplesFor } from "@/lib/samples"
import { client } from "@/lib/trpc"
import { mockCalls, MockError } from "@/mocks/trpc"
import { outcomeOf } from "@/routes/workflows.$id.tests"
import seed from "../../seed/samples.json"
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
    ).closest("li")!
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
  it("says so when an address leads nowhere", async () => {
    await open("/workflows/unknown")
    expect(
      await screen.findByRole("heading", { name: "There is nothing here" })
    ).toBeTruthy()
  })
  it("loads the page again when a person tries again", async () => {
    const router = await open("/settings")
    server.use(
      ...mockCalls(
        {
          workflows: {
            get: () => {
              throw new MockError(429, "busy", "Too many requests.")
            },
          },
        },
        { once: true }
      )
    )
    await router.navigate({ to: "/workflows/$id", params: { id: "wf_leave" } })
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Too many requests."
    )
    click("Try again")
    expect(
      await screen.findByRole("heading", { level: 1, name: "Leave requests" })
    ).toBeTruthy()
  })
})

/** Opens the details of the rule card. */
async function details() {
  const card = await screen.findByRole("region", { name: "The rule" })
  fireEvent.click(within(card).getByRole("button", { name: "Details" }))
  await screen.findByRole("dialog")
}
async function closeSheet() {
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
}

describe("writing a rule", () => {
  it("offers to save only when asked, and saves what is shown", async () => {
    const router = await open("/workflows/new")
    type(
      "Your rule",
      "Everything on the purchase order must be on the delivery note."
    )
    click("Send")
    await screen.findByText(/One question/)
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
    type("Your answer", "Always a problem.")
    click("Send")
    await details()
    type("Name", "Goods in")
    await closeSheet()
    type("Your answer", "Save it")
    click("Send")
    fireEvent.click(await screen.findByRole("button", { name: "Save" }))
    fireEvent.click(
      await screen.findByRole("button", { name: "Open the workflow" })
    )
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/workflows\/wf_/)
    )
    expect(
      await screen.findByRole("heading", { level: 1, name: "Goods in" })
    ).toBeTruthy()
  })
  it("refuses a webhook that is not https", async () => {
    await open("/workflows/wf_rental/edit")
    await details()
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
  it("write a rule, save it and get to its page without signing in", async () => {
    const router = await open("/", { owner: false })
    fireEvent.click(
      within(screen.getByRole("main")).getByRole("link", {
        name: "Write your own rule",
      })
    )
    await screen.findByLabelText("Your rule")
    type(
      "Your rule",
      "Everything on the purchase order must be on the delivery note."
    )
    click("Send")
    await screen.findByText(/One question/)
    type("Your answer", "Always a problem.")
    click("Send")
    await screen.findByRole("region", { name: "The rule" })
    type("Your answer", "Save it")
    click("Send")
    fireEvent.click(await screen.findByRole("button", { name: "Save" }))
    fireEvent.click(
      await screen.findByRole("button", { name: "Open the workflow" })
    )
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/workflows\/wf_/)
    )
    expect(await screen.findByText(/Made by a visitor/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Edit rule" })).toBeTruthy()
  })
  it("see public workflows only, the easiest first, and what the app does", async () => {
    await open("/", { owner: false })
    const main = within(screen.getByRole("main"))
    expect(
      main.getByRole("heading", {
        level: 1,
        name: "Write a rule. Send a paper. See if it passes.",
      })
    ).toBeTruthy()
    expect(main.getByText(/Ordinary code checks your rule/)).toBeTruthy()
    expect(main.queryByText("Leave requests")).toBeNull()
  })
  it("get their first result with one click", async () => {
    await open("/", { owner: false })
    const sent: { path: string; form: FormData }[] = []
    server.events.on("request:start", async ({ request }) => {
      if (request.method === "POST")
        sent.push({
          path: new URL(request.url).pathname,
          form: await request.clone().formData(),
        })
    })
    click("Try a sample")
    expect(
      await screen.findByRole("heading", { level: 1, name: "Checking" })
    ).toBeTruthy()
    expect(sent.map((x) => x.path)).toEqual(["/api/workflows/wf_rental/runs"])
    expect((sent[0]!.form.get("files[]") as File).name).toBe(
      "rental-high-deposit.png"
    )
    expect(sent[0]!.form.get("mode")).toBe("test")
  })
  it("are not asked whether their paper is a test, and find email and API beside the upload", async () => {
    await open("/workflows/wf_expenses/check", { owner: false })
    expect(await screen.findByLabelText("Choose papers")).toBeTruthy()
    expect(screen.getByText(/deleted after 24 hours/)).toBeTruthy()
    expect(screen.queryByText(/only a test/)).toBeNull()
    expect(screen.queryByText(/Right answer/)).toBeNull()
    for (const name of ["Upload", "Email", "API"])
      expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy()
    expect(screen.getByText(/waits up to 90 seconds/)).toBeTruthy()
  })
  it("check a sample from the page of the workflow, and always have a next step", async () => {
    await open("/workflows/wf_expenses", { owner: false })
    fireEvent.click(
      await screen.findByRole("button", { name: /One amount blotted out/ })
    )
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "Checking" },
        { timeout: 10_000 }
      )
    ).toBeTruthy()
    expect(screen.getByText("This can take a minute.")).toBeTruthy()
    expect(
      await screen.findByRole(
        "link",
        { name: "Try another sample" },
        { timeout: 15_000 }
      )
    ).toBeTruthy()
    const main = screen.getByRole("main")
    expect(
      within(main).getByRole("link", { name: "Write your own rule" })
    ).toBeTruthy()
    click(/How it was checked/)
    expect(main.textContent).toContain("Sent by website")
    expect(main.textContent).not.toMatch(/version \d/i)
    expect(screen.queryByText("Test")).toBeNull()
  }, 20_000)
  it("go on to send a paper from a result of their own rule", async () => {
    const run = await firstRun()
    const workflow = await client.workflows.get.query({ id: "wf_expenses" })
    cleanup()
    router = await open("/", { owner: false })
    server.use(
      ...mockCalls({
        workflows: { get: () => ({ ...workflow, canEdit: true }) },
        runs: { get: () => run },
      })
    )
    await openRun(run.id)
    expect(
      await screen.findByRole("link", { name: "Send another paper" })
    ).toBeTruthy()
  })
  it("are told when they get an earlier result again", async () => {
    const run: RunDetail = {
      ...(await firstRun()),
      expected: "pass",
      verdict: "pass",
    }
    cleanup()
    await open("/workflows/wf_expenses", { owner: false })
    server.use(
      http.post("/api/workflows/:id/runs", () => HttpResponse.json(run)),
      ...mockCalls({ runs: { get: () => run } })
    )
    fireEvent.click(await screen.findByRole("button", { name: /Adds up/ }))
    expect(await screen.findByText(/checked earlier today/)).toBeTruthy()
  })
  it("are not offered emails and webhooks", async () => {
    await open("/workflows/new", { owner: false })
    type("Your rule", "The rental agreement must be signed.")
    click("Send")
    await screen.findByText(/One question/)
    type("Your answer", "Yes.")
    click("Send")
    await details()
    expect(screen.queryByRole("switch")).toBeNull()
    fireEvent.click(
      await screen.findByRole("button", { name: "Start another workflow" })
    )
    const dialog = await screen.findByRole("dialog")
    expect(
      within(dialog).getByRole("combobox", { name: "Workflow" })
    ).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/webhook|send an email/i)
  })
  it("see an email result appear by itself, and are told it is not in their inbox", async () => {
    await open("/workflows/wf_expenses/check", { owner: false })
    fireEvent.click(
      await screen.findByRole("button", { name: "Get an email address" })
    )
    expect(await screen.findByText(/^check\+v_/)).toBeTruthy()
    expect(screen.getByText(/not in your inbox/)).toBeTruthy()
    expect(await screen.findByText(/Waiting for your first email/)).toBeTruthy()
    server.use(
      ...mockCalls({
        emails: {
          log: () => ({
            emails: [
              {
                id: "e",
                workflowId: "wf_expenses",
                workflowName: "Expense claims",
                at: new Date().toISOString(),
                runId: "run_1",
                reason: null,
                reply: null,
              },
            ],
            refused: [],
          }),
        },
      })
    )
    const link = await screen.findByRole(
      "link",
      { name: "See the result" },
      { timeout: 8_000 }
    )
    expect(link.getAttribute("href")).toBe("/runs/run_1")
  }, 15_000)
  it("are never told how many pages are left", async () => {
    await open("/", { owner: false })
    expect(await screen.findByText("Demo on a free plan")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/left today|\d+ pages/)
  })
  it("the owner can still sign in with the key", async () => {
    await open("/settings", { owner: false })
    click("Owner sign in")
    type("Owner key", "wrong")
    click("Sign in")
    expect(await screen.findByText(/That key is not right/)).toBeTruthy()
    type("Owner key", "owner")
    click("Sign in")
    expect(await screen.findByLabelText("Email addresses")).toBeTruthy()
  })
})

describe("two clicks in the same tick", () => {
  const posts = (path: RegExp) => {
    const seen: Request[] = []
    server.events.on("request:start", ({ request }) => {
      if (request.method === "POST" && path.test(new URL(request.url).pathname))
        seen.push(request)
    })
    return seen
  }
  const twice = (button: HTMLElement) =>
    act(() => {
      button.click()
      button.click()
    })
  it("start one run, with a key that a repeat would share", async () => {
    await open("/workflows/wf_expenses/check")
    const sent = posts(/\/runs$/)
    twice(await screen.findByRole("button", { name: /Adds up/ }))
    await screen.findByRole("heading", { level: 1, name: "Checking" })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.headers.get("Idempotency-Key")).toMatch(/^[\w-]{36}$/)
  })
  it("save one review", async () => {
    await openWaiting()
    const sent = posts(/\/runs\.review$/)
    fireEvent.click(
      within(screen.getByRole("region", { name: "Review" })).getByRole(
        "radio",
        { name: "Pass" }
      )
    )
    twice(screen.getByRole("button", { name: "Save review" }))
    await screen.findByRole("heading", { level: 1, name: "Pass" })
    expect(sent).toHaveLength(1)
  })
})

async function openWaiting() {
  const router = await open("/review")
  const [link] = await screen.findAllByRole("link", {
    name: /line manager's signature/,
  })
  await router.navigate({ to: link!.getAttribute("href")! })
  await screen.findByRole("heading", { level: 1, name: "Not sure" })
}

describe("the rule in lines", () => {
  const note = "If it cannot be read, the answer is “not sure”."
  it("keeps the introduction and the note apart from the conditions", () => {
    expect(
      ruleParts(["All of these.", "A is there.", "B is there.", note])
    ).toEqual({
      intro: "All of these.",
      conditions: ["A is there.", "B is there."],
      note,
    })
    expect(
      ruleParts(["The papers pass when this is true: a: b.", note])
    ).toEqual({
      intro: "The papers pass when this is true.",
      conditions: ["A: b."],
      note,
    })
  })
})

describe("a result", () => {
  it("keeps the first reading and the first answer after a correction", async () => {
    await openWaiting()
    click("Correct a value")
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
    click("Explain in simple words")
    expect(
      await screen.findByText(/Something covers the line manager/)
    ).toBeTruthy()
  })
  it("keeps the message when sending fails", async () => {
    await openWaiting()
    server.use(
      ...mockCalls({
        runs: {
          explain: () => {
            throw new MockError(
              429,
              "daily_limit",
              "The daily limit is reached."
            )
          },
        },
      })
    )
    click("Explain in simple words")
    expect(await screen.findByText("The daily limit is reached.")).toBeTruthy()
  })
})

describe("many workflows by visitors", () => {
  /** The usual ones, and five more that visitors made, newest first. */
  async function withFive(owner: boolean) {
    await open("/settings", { owner })
    const list = await client.workflows.list.query()
    cleanup()
    const five = [1, 2, 3, 4, 5].map((n) => ({
      ...list[0]!,
      id: `other_${n}`,
      name: `Other ${n}`,
      madeBy: "visitor" as const,
      canEdit: owner,
    }))
    await open(
      "/",
      { owner },
      mockCalls({ workflows: { list: () => [...list, ...five] } })
    )
    await screen.findByRole("heading", { level: 2, name: "Made by visitors" })
    return {
      main: within(screen.getByRole("main")),
      side: within(screen.getByRole("navigation", { name: "Main" })),
    }
  }
  it("show the three newest on the home page until all are asked for, and none in a visitor's sidebar", async () => {
    const { main, side } = await withFive(false)
    expect(main.getByRole("link", { name: "Other 3" })).toBeTruthy()
    expect(main.queryByRole("link", { name: "Other 4" })).toBeNull()
    expect(side.queryByRole("link", { name: /Other/ })).toBeNull()
    fireEvent.click(main.getByRole("button", { name: "Show all" }))
    expect(main.getByRole("link", { name: "Other 5" })).toBeTruthy()
  })
  it("are also three at first for the owner, in the sidebar too", async () => {
    const { main, side } = await withFive(true)
    for (const part of [main, side]) {
      expect(part.queryByRole("link", { name: "Other 5" })).toBeNull()
      fireEvent.click(part.getByRole("button", { name: "Show all" }))
      expect(part.getByRole("link", { name: "Other 5" })).toBeTruthy()
    }
  })
})

describe("the example on the home page", () => {
  it("says what the engine really answers for that sample", () => {
    const { definition } = seed.workflows.find((w) => w.key === "rental")!
    const file = seed.files["rental-high-deposit.png"]
    const { fields } = definition as WorkflowDefinition
    const printed = file.readings as Record<string, { source: string }>
    const cells = Object.fromEntries(
      fields.map((f) => [
        f.name,
        parseCell(
          (f as ScalarField).type,
          "found",
          printed[f.name]!.source,
          "dot"
        ),
      ])
    )
    const got = evaluate(definition as WorkflowDefinition, {
      readings: { cells, tables: {}, missingDocuments: [] },
      matches: [],
      answers: [
        {
          id: "sublet",
          ...seed.answers["rental-high-deposit.png"].sublet,
        } as AskAnswer,
      ],
      today: "2026-12-29",
    })
    expect(got.verdict).toBe("problem")
    expect(got.reason).toBe(SHOWN.reason)
    for (const [name, value] of SHOWN.read) {
      const field = fields.find((f) => f.description === name)!
      expect(cellText(cells[field.name]!.value, "money")).toBe(value)
    }
  })
})

describe("a check that stopped", () => {
  it("is not called wrong: there was no answer", async () => {
    const run: RunDetail = {
      ...(await firstRun()),
      mode: "test",
      status: "failed",
      verdict: null,
      reason: null,
      review: null,
      expected: "problem",
      error: "The papers could not be read.",
    }
    server.use(...mockCalls({ runs: { get: () => run } }))
    await openRun(run.id)
    await screen.findByRole("heading", { level: 1, name: /Stopped/ })
    expect(screen.queryByText(/looks wrong/)).toBeNull()
  })
})

describe("the API key", () => {
  it("is shown once, also inside the example", async () => {
    await open("/workflows/wf_expenses/check")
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
      turns: 0,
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
      toSend([paper("a.pdf", 3), paper("b.jpg", 1)])!.map((f) => f.file.name)
    ).toEqual(["a p1.jpg", "a p2.jpg", "a p3.jpg", "b p1.jpg"])
    expect(
      toSend([paper("a.pdf", 12), paper("b.jpg", 1)])!.map((f) => f.file.name)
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
    const rule = (
      name: string,
      documents = [{ key: "form", label: "", description: "" }]
    ) => ({ definition: { name, documents } as WorkflowDefinition })
    expect(samplesFor(rule("Leave requests"))).toHaveLength(2)
    expect(samplesFor(rule("Leave requests", []))).toHaveLength(0)
    expect(samplesFor(rule("My own rule"))).toHaveLength(0)
  })
})

describe("settings", () => {
  it("are hidden from visitors", async () => {
    await open("/settings", { owner: false })
    expect(
      await screen.findByText("This part is only for the owner")
    ).toBeTruthy()
  })
  it("show recent emails, why papers were refused and what became of the reply", async () => {
    await open("/settings")
    expect(await screen.findByText(/HEIC format/)).toBeTruthy()
    expect(screen.getByText(/The reply was not sent/)).toBeTruthy()
    expect(screen.getByText(/sender is not approved\. 2 times/)).toBeTruthy()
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

describe("rounds of tests", () => {
  it("shows plain numbers for one or two rounds", async () => {
    await open("/workflows/wf_rental/tests")
    const rounds = await screen.findByRole("region", { name: "Last rounds" })
    const lines = within(rounds).getAllByRole("listitem")
    expect(lines).toHaveLength(2)
    expect(lines[0]!.textContent).toMatch(/3 right.*1 not sure/)
    expect(lines[1]!.textContent).toMatch(/3 right.*1 wrong/)
  })
  it("shows a chart for more, and the same numbers as a table", async () => {
    await open("/workflows/wf_expenses/tests")
    const rounds = await screen.findByRole("region", { name: "Last rounds" })
    expect(within(rounds).queryAllByRole("listitem")).toEqual([])
    fireEvent.click(
      within(rounds).getByRole("button", { name: "Show as table" })
    )
    const rows = await within(rounds).findAllByRole("row")
    expect(rows).toHaveLength(6)
    expect(rows[1]!.textContent).toMatch(/Version \d+/)
  })
})

describe("an action that starts another workflow", () => {
  it("lets the owner choose one of the others", async () => {
    await open("/workflows/wf_rental/edit")
    await details()
    fireEvent.click(
      await screen.findByRole("button", { name: "Add an action" })
    )
    fireEvent.click(
      await screen.findByRole("radio", { name: "Start a workflow" })
    )
    click("Add action")
    expect(await screen.findByText("Choose a workflow.")).toBeTruthy()
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Workflow" }), {
      key: "Enter",
    })
    const options = await screen.findAllByRole("option")
    const names = options.map((o) => o.textContent)
    expect(names).toContain("Expense claims")
    expect(names.join()).not.toContain("Rental")
    fireEvent.keyDown(
      options.find((o) => o.textContent === "Expense claims")!,
      { key: "Enter" }
    )
    click("Add action")
    expect(await screen.findByText("Start Expense claims")).toBeTruthy()
  })
  it("links the runs both ways", async () => {
    const run: RunDetail = {
      ...(await firstRun()),
      source: "workflow",
      startedBy: { id: "r0", workflowId: "w0", workflowName: "Intake" },
      started: [{ id: "r2", workflowId: "wf_leave", workflowName: "Leave" }],
      deliveries: [
        { ...delivery, id: "d1", target: "wf_leave", status: "sent" },
        {
          ...delivery,
          id: "d2",
          target: "wf_gone",
          status: "failed",
          response: "This workflow does not exist.",
        },
      ],
    }
    server.use(...mockCalls({ runs: { get: () => run } }))
    await openRun(run.id)
    const link = (name: string) =>
      screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href"))
    expect(link("Intake")).toEqual(["/runs/r0"])
    expect(link("Leave")).toEqual(["/runs/r2"])
    expect(await screen.findByText("a workflow that was deleted")).toBeTruthy()
    expect(
      screen.getByText("Not started. This workflow does not exist.")
    ).toBeTruthy()
  })
  const delivery = {
    type: "workflow" as const,
    attempts: 1,
    response: null,
    reply: null,
    updatedAt: new Date().toISOString(),
  }
})

describe("the reply of a webhook", () => {
  it("is shown to the owner as plain text", async () => {
    const run: RunDetail = {
      ...(await firstRun()),
      deliveries: [
        {
          id: "d",
          type: "webhook",
          target: "https://hooks.example.com/x",
          status: "sent",
          attempts: 1,
          response: "The address answered 200.",
          reply: "<b>Got it</b>",
          updatedAt: new Date().toISOString(),
        },
      ],
    }
    server.use(...mockCalls({ runs: { get: () => run } }))
    await openRun(run.id)
    click("What it answered")
    expect(await screen.findByText("<b>Got it</b>")).toBeTruthy()
    expect(screen.getByText("The address answered 200.")).toBeTruthy()
  })
})

let router: Awaited<ReturnType<typeof open>>
/** One of the made-up runs, to be changed by a test. */
async function firstRun() {
  router = await open("/workflows/wf_expenses")
  const [run] = await client.runs.list.query({ workflowId: "wf_expenses" })
  return client.runs.get.query({ id: run!.id })
}
const openRun = (id: string) =>
  router.navigate({ to: "/runs/$id", params: { id } })
