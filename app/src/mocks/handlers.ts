import { HttpResponse, delay, http } from "msw"
import type {
  Counts,
  Delivery,
  RunDetail,
  RunMode,
  RunSource,
  RunStatus,
  RunStep,
  RunSummary,
  TestCase,
  TestRound,
  Verdict,
  Workflow,
} from "@shared/types"
import type { ExtraAmount } from "@shared/helper-types"
import { hasNoRule, type ChatRequest } from "@shared/chat-types"
import { explain } from "@shared/explain"
import { scriptedChat } from "./chat"
import { mockWorkflows, type MockWorkflow } from "./data"
import { drawPaper } from "./paper"
import {
  extrasOf,
  receiptReadings,
  receiptRule,
  receiptTests,
} from "./receipts"
import { inWords, mockCalls, MockError, type Mocks } from "./trpc"

type StoredRun = Omit<
  RunDetail,
  | "steps"
  | "status"
  | "verdict"
  | "reason"
  | "durationMs"
  | "needsReview"
  | "startedBy"
  | "started"
> & {
  outcome: Verdict
  broken: boolean
  started: number
  totalMs: number
}
type Stored = Workflow & { source: MockWorkflow }

const OWNERS = { madeBy: "owner", canEdit: true, expiresAt: null } as const
const madeByVisitor = () =>
  ({
    madeBy: "visitor",
    canEdit: true,
    expiresAt: new Date(Date.now() + DAY).toISOString(),
  }) as const

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Fresh data for every call, so tests cannot disturb each other. */
export function makeHandlers({
  owner = true,
  wait = 180,
  now = Date.now(),
  empty = false,
} = {}) {
  let isOwner = owner
  let next = 100
  const id = (prefix: string) => `${prefix}_${(next++).toString(36)}x7q`
  const iso = (t: number) => new Date(t).toISOString()

  const settings = {
    approvedSenders: [
      "hannah@marlowstreet.example",
      "yard@harbouryard.example",
    ],
    webhookSecret: "whsec_example_not_a_real_secret",
    emailDomain: "papers.papercheck.example",
    timeZone: "UTC",
  }

  const flows: Stored[] = empty
    ? []
    : mockWorkflows.map((source, i) => ({
        ...OWNERS,
        emailOn: true,
        source,
        id: source.id,
        status: (["paused", "live", "live", "live"] as const)[i]!,
        version: [3, 2, 1, 5][i]!,
        definition: structuredClone(source.definition),
        explanation: explain(source.definition),
        public: i !== 0,
        emailAddress: `check+${source.id.slice(3)}4f9a@papers.papercheck.example`,
        createdAt: iso(now - (60 - i * 9) * DAY),
        updatedAt: iso(now - (i * 3 + 1) * DAY),
      }))

  function makeRun(
    flow: Stored,
    outcome: Verdict,
    started: number,
    extra: {
      mode?: RunMode
      source?: RunSource
      broken?: boolean
      expected?: Verdict | null
      totalMs?: number
    } = {}
  ): StoredRun {
    const scenario = flow.source.scenarios[outcome]
    const mode = extra.mode ?? "live"
    const runId = id("run")
    return {
      ...(isOwner ? OWNERS : madeByVisitor()),
      id: runId,
      workflowId: flow.id,
      workflowName: flow.definition.name,
      version: flow.version,
      mode,
      source: extra.source ?? "website",
      expected: extra.expected ?? null,
      createdAt: iso(started),
      today: iso(started).slice(0, 10),
      definition: flow.definition,
      files: scenario.files.map((f, i) => ({
        id: `${runId}-${i}`,
        name: f.name,
        mime: "image/jpeg",
        document: f.document,
        pages: [{ page: 1, url: drawPaper(f.paper) }],
      })),
      readings: scenario.readings,
      matches: scenario.matches ?? [],
      answers: scenario.answers ?? [],
      evaluation: scenario.evaluation,
      deliveries: flow.definition.actions
        .filter((a) => a.when.includes(outcome))
        .map((a, i): Delivery => {
          const failed =
            mode === "live" && a.type === "webhook" && outcome === "problem"
          return {
            id: `${runId}-d${i}`,
            type: a.type,
            target: a.target,
            status:
              mode === "test" ? "skipped_test" : failed ? "failed" : "sent",
            attempts: mode === "test" ? 0 : failed ? 5 : 1,
            response:
              mode === "test"
                ? null
                : failed
                  ? "503 Service Unavailable"
                  : a.type === "email"
                    ? "Accepted"
                    : "200 OK",
            reply:
              mode === "live" && a.type === "webhook"
                ? failed
                  ? "The stock system is being updated. Try again at 14:00."
                  : '{ "received": true }'
                : null,
            updatedAt: iso(started + 9000),
          }
        }),
      review: null,
      error: null,
      explanation: null,
      outcome,
      broken: extra.broken ?? false,
      started,
      totalMs: extra.totalMs ?? 6400 + ((started / MINUTE) % 60) * 90,
    }
  }

  const runs: StoredRun[] = []
  const cycle: Verdict[] = [
    "pass",
    "pass",
    "problem",
    "pass",
    "pass",
    "not_sure",
    "pass",
    "problem",
    "pass",
    "pass",
    "pass",
  ]
  const sources: RunSource[] = ["email", "website", "email", "api", "email"]
  flows.forEach((flow, w) => {
    if (flow.status === "draft") return
    for (let i = 0; i < [44, 27, 0, 63][w]!; i++) {
      const started =
        now -
        (w + 1) * 13 * MINUTE -
        i * [15, 24, 0, 10][w]! * 60 * MINUTE -
        (i % 4) * 47 * MINUTE
      const run = makeRun(
        flow,
        cycle[(i * 3 + w * 2 + 2) % cycle.length]!,
        started,
        { source: sources[(i + w) % sources.length], broken: i === 17 }
      )
      const waiting = run.outcome === "not_sure" || run.broken
      if (waiting && i > 12)
        run.review = {
          verdict: run.broken ? "problem" : "pass",
          note: "Checked against the paper.",
          at: iso(started + 4 * 60 * MINUTE),
        }
      runs.push(run)
    }
  })

  const tests: (TestCase & {
    workflowId: string
    outcome: Verdict
    runId: string | null
    /** For the rule helper: what was named, and what the last run asked for. */
    extras?: ExtraAmount[]
    asked?: string[]
  })[] = []
  const caseNames: [string, Verdict, Verdict][] = [
    ["Everything in order", "pass", "pass"],
    ["One clear mistake", "problem", "problem"],
    ["Part of the page is covered", "not_sure", "not_sure"],
    ["Small print difference", "pass", "not_sure"],
  ]
  flows.forEach((flow) => {
    caseNames.forEach(([name, expected, outcome], i) => {
      const run =
        i === 2 && flow.status === "draft"
          ? null
          : makeRun(flow, outcome, now - 2 * DAY - i * MINUTE, {
              mode: "test",
              expected,
            })
      if (run) runs.push(run)
      tests.push({
        id: id("test"),
        workflowId: flow.id,
        name,
        expected,
        outcome,
        runId: run?.id ?? null,
        lastRun: null,
        files: flow.source.scenarios[outcome].files.map((f, n) => ({
          id: `f${n}`,
          name: f.name,
          document: f.document,
        })),
      })
    })
  })

  function steps(run: StoredRun): RunStep[] {
    const tables = run.definition.fields.some((f) => f.type === "table")
    const all: [RunStep["kind"], string, string, number][] = [
      [
        "prepare",
        "Prepare the pages",
        `${run.files.length} ${run.files.length === 1 ? "page" : "pages"}`,
        0.08,
      ],
      ...run.files.map((f): [RunStep["kind"], string, string, number] => [
        "read",
        `Read ${f.name}`,
        "Every needed value was looked for",
        0.52 / run.files.length,
      ]),
      ...(tables
        ? ([["match", "Match the items", "3 items compared by name", 0.18]] as [
            RunStep["kind"],
            string,
            string,
            number,
          ][])
        : []),
      ...(run.answers.length
        ? ([["ask", "Answer 1 question", "AI opinion", 0.18]] as [
            RunStep["kind"],
            string,
            string,
            number,
          ][])
        : []),
      ["decide", "Decide", "Worked out by code from the formula", 0.02],
      [
        "act",
        run.mode === "test" ? "Skip the actions" : "Send the actions",
        run.mode === "test"
          ? "Test runs send nothing"
          : `${run.deliveries.length} to send`,
        0.1,
      ],
    ]
    const passed = Date.now() - run.started
    let at = 0
    const out: RunStep[] = []
    for (const [i, [kind, title, detail, share]] of all.entries()) {
      if (at > passed) break
      const ms = Math.round(share * run.totalMs)
      const fails = run.broken && kind === "read"
      out.push({
        seq: i + 1,
        kind,
        title,
        status: at + ms > passed ? "running" : fails ? "failed" : "done",
        ms: at + ms > passed ? null : ms,
        detail:
          at + ms > passed
            ? null
            : fails
              ? "The reading service did not answer after 3 tries."
              : detail,
      })
      if (fails) break
      at += ms
    }
    return out
  }
  function view(run: StoredRun): RunDetail {
    const { outcome, broken, started, totalMs, ...rest } = run
    const done = Date.now() - started > totalMs
    const status: RunStatus = !done ? "running" : broken ? "failed" : "done"
    const visible = status === "done"
    return {
      ...rest,
      status,
      verdict: visible ? outcome : null,
      reason: visible ? run.evaluation!.reason : null,
      error:
        status === "failed"
          ? "The reading service did not answer after 3 tries. Nothing was decided and nothing was sent."
          : null,
      needsReview:
        done &&
        !run.review &&
        run.mode === "live" &&
        (outcome === "not_sure" || broken),
      durationMs: done ? totalMs : null,
      steps: steps(run),
      readings: visible ? run.readings : null,
      matches: visible ? run.matches : [],
      answers: visible ? run.answers : [],
      evaluation: visible ? run.evaluation : null,
      deliveries: visible ? run.deliveries : [],
      startedBy: null,
      started: [],
    }
  }
  function summary(run: StoredRun): RunSummary {
    const {
      id,
      workflowId,
      workflowName,
      version,
      mode,
      source,
      status,
      verdict,
      reason,
      expected,
      needsReview,
      createdAt,
      durationMs,
      madeBy,
      canEdit,
      expiresAt,
    } = view(run)
    return {
      madeBy,
      canEdit,
      expiresAt,
      id,
      workflowId,
      workflowName,
      version,
      mode,
      source,
      status,
      verdict,
      reason,
      expected,
      needsReview,
      createdAt,
      durationMs,
    }
  }
  const count = (list: RunSummary[]): Counts => ({
    total: list.length,
    pass: list.filter((r) => r.verdict === "pass").length,
    problem: list.filter((r) => r.verdict === "problem").length,
    not_sure: list.filter((r) => r.verdict === "not_sure").length,
    failed: list.filter((r) => r.status === "failed").length,
  })
  const of = (workflowId: string, mode: RunMode) =>
    runs
      .filter((r) => r.workflowId === workflowId && r.mode === mode)
      .map(summary)
  const testView = ({
    id,
    name,
    expected,
    files,
    runId,
  }: (typeof tests)[number]): TestCase => {
    const run = runs.find((r) => r.id === runId)
    return { id, name, expected, files, lastRun: run ? summary(run) : null }
  }
  /** The rule got better with each version. The rental rule was tested only twice. */
  const testRounds = (flow: Stored): TestRound[] =>
    [
      [1, 1, 2],
      [2, 1, 1],
      [2, 2, 0],
      [3, 1, 0],
      [3, 0, 1],
    ]
      .slice(flow.id === "wf_rental" ? 3 : 0)
      .map(([right, wrong, unsure], i, all) => ({
        at: iso(now - (all.length - i) * 2 * DAY),
        version: Math.max(1, flow.version - all.length + 1 + i),
        right: right!,
        wrong: wrong!,
        unsure: unsure!,
        failed: 0,
      }))
  const strip = ({ source, ...flow }: Stored): Workflow => {
    void source
    if (isOwner || flow.madeBy === "visitor") return flow
    return {
      ...flow,
      canEdit: false,
      emailAddress: addresses.get(flow.id) ?? null,
      definition: {
        ...flow.definition,
        actions: flow.definition.actions.map((a) => ({
          ...a,
          target: "(hidden)",
        })),
      },
    }
  }
  /** The addresses this visitor asked for. */
  const addresses = new Map<string, string>()

  const session = () => ({ owner: isOwner, pagesLeft: isOwner ? 31 : null })
  const missing = () =>
    new MockError(404, "not_found", "We could not find that.")
  const closed = () => {
    if (!isOwner)
      throw new MockError(401, "sign_in", "Sign in as the owner to do that.")
  }
  const visible = (f: Stored) => isOwner || f.public || f.madeBy === "visitor"
  const flowOf = (flowId: unknown) => {
    const flow = flows.find((f) => f.id === flowId && visible(f))
    if (!flow) throw missing()
    return flow
  }
  /** One that this person may change. */
  const mine = (flowId: unknown) => {
    const flow = flowOf(flowId)
    if (!isOwner && flow.madeBy !== "visitor")
      throw new MockError(
        403,
        "not_yours",
        "Only the person who made this can change it."
      )
    return flow
  }
  const runOf = (runId: string) => {
    const run = runs.find((r) => r.id === runId)
    if (!run) throw missing()
    return run
  }

  function start(
    flow: Stored,
    mode: RunMode,
    outcome: Verdict,
    expected: Verdict | null = null
  ) {
    const run = makeRun(flow, outcome, Date.now(), {
      mode,
      expected,
      totalMs: 7000,
    })
    runs.unshift(run)
    return run
  }

  const answerChat: Mocks["chat"] = async ({ messages, workflowId }) => {
    await delay(wait * 4)
    const flow = workflowId ? flowOf(workflowId) : undefined
    const source =
      flow?.source ??
      mockWorkflows.find((w) =>
        messages.some((m) =>
          m.content
            .toLowerCase()
            .includes(
              w.definition.documents[0]!.label.toLowerCase().split(" ")[0]!
            )
        )
      ) ??
      mockWorkflows[3]!
    if (!flow && messages.length === 1)
      return {
        message:
          "I think I have most of it. One question: if a quantity on the delivery note is smaller than on the order, is that always a problem, or is a small difference fine?",
        draft: null,
        explanation: [],
      }
    return {
      message:
        "Here is what I understood. Check the examples. If they match what you expect, approve it.",
      draft: flow?.definition ?? source.definition,
      explanation: explain(source.definition),
    }
  }
  /** A run of a test paper. It is over at once in the tests of the website, and soon in practice. */
  function runTest(flow: Stored, test: (typeof tests)[number], extra = false) {
    const run = start(flow, "test", test.outcome, test.expected)
    run.totalMs = wait ? 2500 : -1
    test.runId = run.id
    test.asked = [
      ...flow.definition.fields.map((f) => f.name),
      // Every amount that was named on any of the papers, as the server does
      ...(extra
        ? new Set(
            testsOf(flow.id).flatMap((t) =>
              (t.extras ?? []).map((e) => e.field.name)
            )
          )
        : []),
    ]
    return summary(run)
  }
  const testsOf = (workflowId: string) =>
    tests.filter((t) => t.workflowId === workflowId)

  const calls: Mocks = {
    session: {
      get: session,
      signIn: ({ key }) => {
        if (key !== "owner")
          throw new MockError(
            401,
            "wrong_key",
            "That key is not right. Check it and try again."
          )
        isOwner = true
        return session()
      },
      signOut: () => {
        isOwner = false
        return session()
      },
    },
    workflows: {
      list: () =>
        flows
          .filter((f) => visible(f) && !hasNoRule(f.definition))
          .map((f) => ({
            madeBy: f.madeBy,
            canEdit: isOwner || f.madeBy === "visitor",
            expiresAt: f.expiresAt,
            id: f.id,
            name: f.definition.name,
            sentence: f.definition.sentence,
            status: f.status,
            version: f.version,
            public: f.public,
            updatedAt: f.updatedAt,
            counts: count(of(f.id, "live")),
          })),
      create: ({ definition }) => {
        const source =
          mockWorkflows.find((w) => w.definition.name === definition.name) ??
          mockWorkflows[0]!
        const flow: Stored = {
          ...(isOwner ? OWNERS : madeByVisitor()),
          emailOn: true,
          id: id("wf"),
          source,
          status: "draft",
          version: 1,
          definition,
          explanation: explain(definition),
          public: false,
          emailAddress: null,
          createdAt: iso(Date.now()),
          updatedAt: iso(Date.now()),
        }
        flows.unshift(flow)
        return strip(flow)
      },
      get: ({ id }) => strip(flowOf(id)),
      update: ({ id, definition }) => {
        const flow = mine(id)
        Object.assign(flow, {
          definition,
          version: flow.version + 1,
          status: "draft",
          updatedAt: iso(Date.now()),
        })
        return strip(flow)
      },
      delete: ({ id }) => {
        flows.splice(flows.indexOf(mine(id)), 1)
      },
      setStatus: ({ id, ...change }) => strip(Object.assign(mine(id), change)),
      createKey: () => ({ key: "pck_example_not_a_real_key_7Jm2" }),
      giveAddress: ({ id: flowId }) => {
        const flow = flowOf(flowId)
        const address = `check+${id("v")}@papers.papercheck.example`
        if (flow.madeBy === "visitor") flow.emailAddress = address
        else addresses.set(flow.id, address)
        return strip(flow)
      },
      analytics: ({ id, days = 30 }) => {
        const flow = flowOf(id)
        const live = of(id, "live").filter(
          (r) => Date.parse(r.createdAt) > Date.now() - days * DAY
        )
        const cases = tests.filter((t) => t.workflowId === id)
        const ran = cases
          .map(testView)
          .flatMap((t) =>
            t.lastRun && t.lastRun.status !== "running" ? [t.lastRun] : []
          )
        const reasons = new Map<string, number>()
        for (const r of live)
          if (r.reason && r.verdict !== "pass")
            reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1)
        const times = live.flatMap((r) =>
          r.durationMs === null ? [] : [r.durationMs]
        )
        return {
          live: count(live),
          days: Array.from({ length: days }, (_, i) => {
            const day = iso(Date.now() - (days - 1 - i) * DAY).slice(0, 10)
            return {
              day,
              ...count(live.filter((r) => r.createdAt.startsWith(day))),
            }
          }),
          sources: {
            website: live.filter((r) => r.source === "website").length,
            email: live.filter((r) => r.source === "email").length,
            api: live.filter((r) => r.source === "api").length,
            workflow: live.filter((r) => r.source === "workflow").length,
          },
          averageMs: times.length
            ? times.reduce((a, b) => a + b, 0) / times.length
            : null,
          waitingForReview: live.filter((r) => r.needsReview).length,
          topReasons: [...reasons]
            .map(([text, n]) => ({ text, count: n }))
            .sort((a, b) => b.count - a.count),
          tests: {
            total: cases.length,
            right: ran.filter((r) => r.verdict === r.expected).length,
            wrong: ran.filter(
              (r) => r.verdict !== r.expected && r.verdict !== "not_sure"
            ).length,
            unsure: ran.filter(
              (r) => r.verdict !== r.expected && r.verdict === "not_sure"
            ).length,
            failed: 0,
            lastRunAt: ran[0]?.createdAt ?? null,
          },
          testRounds: testRounds(flow),
        }
      },
    },
    emails: {
      log: () => ({
        emails:
          !isOwner || empty
            ? []
            : [
                {
                  id: "e2",
                  workflowId: "wf_expenses",
                  workflowName: "Expense claims",
                  at: iso(now - 9 * MINUTE),
                  runId: null,
                  reason:
                    "A photo was in the HEIC format. Send it as JPG or PDF.",
                  reply: {
                    status: "failed",
                    attempts: 5,
                    response: "The email could not be sent.",
                  },
                },
              ],
        refused: isOwner
          ? [
              {
                reason: "The sender is not approved.",
                count: 2,
                lastAt: iso(now - DAY),
              },
            ]
          : [],
      }),
    },
    chat: answerChat,
    runs: {
      list: ({ workflowId, mode, verdict, review, cursor }) =>
        runs
          .filter((r) => !workflowId || r.workflowId === workflowId)
          .map(summary)
          .filter(
            (r) =>
              (!mode || r.mode === mode) &&
              (!verdict || r.verdict === verdict) &&
              (!review || r.needsReview) &&
              (!cursor || r.createdAt < cursor)
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 50),
      get: ({ id }) => view(runOf(id)),
      explain: async ({ id }) => {
        const run = runOf(id)
        await delay(wait * 4)
        const explanation = run.broken
          ? {
              kind: "system" as const,
              summary:
                "The service that reads the pages did not answer. This has nothing to do with your papers or your rule.",
              suggestion: "Send the same papers again in a few minutes.",
            }
          : mockWorkflows.find(
              (w) => w.id === flowOf(run.workflowId).source.id
            )!.scenarios[run.outcome].explanation
        run.explanation = explanation
        return explanation
      },
      review: ({ id, verdict, note = "", corrections }) => {
        const run = runOf(id)
        run.readings = structuredClone(run.readings)
        for (const [ref, typed] of Object.entries(corrections ?? {})) {
          const part = /^(.+)\[(\d+)\]\.(.+)$/.exec(ref)
          const holder = part
            ? run.readings!.tables[part[1]!]!.rows[Number(part[2])]!
            : run.readings!.cells
          const key = part ? part[3]! : ref
          const { status, value, source, page } = holder[key]!
          const n = Number(typed.replace(/,/g, ""))
          holder[key] = {
            status: "found",
            value: Number.isNaN(n) ? typed : n,
            source: typed,
            page,
            correctedBy: "person",
            original: { status, value, source },
          }
        }
        run.review = { verdict, note, at: iso(Date.now()) }

        return view(run)
      },
    },
    settings: {
      get: () => {
        closed()
        return settings
      },
      save: (change) => {
        closed()
        Object.assign(settings, change)
        return settings
      },
    },
    tests: {
      list: ({ workflowId }) => testsOf(workflowId).map(testView),
      runAll: ({ workflowId, alsoRead }) => {
        const flow = flowOf(workflowId)
        mine(workflowId)
        return testsOf(workflowId).map((t) => runTest(flow, t, alsoRead))
      },
      run: ({ id }) => {
        const test = tests.find((t) => t.id === id)
        if (!test) throw missing()
        closed()
        return runTest(flowOf(test.workflowId), test)
      },
      examples: ({ workflowId }) =>
        testsOf(workflowId).flatMap((t) => {
          const run = runs.find((r) => r.id === t.runId)
          if (!run || !t.asked || view(run).status !== "done") return []
          return [
            {
              testId: t.id,
              name: t.name,
              expected: t.expected,
              extras: testsOf(workflowId)
                .flatMap((other) => other.extras ?? [])
                .filter((e) => t.asked!.includes(e.field.name)),
              readings: receiptReadings(t.files[0]?.name ?? "", t.asked),
              matches: [],
              answers: [],
              today: run.today,
            },
          ]
        }),
      look: ({ workflowId }) => {
        mine(workflowId)
        const all = testsOf(workflowId)
        // What the person corrected stays
        for (const t of all) t.extras ??= extrasOf(t.files[0]?.name ?? "")
        return all.flatMap((t) => t.extras!)
      },
      setKind: ({ workflowId, field, kind }) => {
        mine(workflowId)
        for (const t of testsOf(workflowId))
          t.extras = t.extras?.map((e) =>
            e.field.name === field ? { ...e, kind } : e
          )
      },
      trySamples: () => {
        const flow: Stored = {
          ...(isOwner ? OWNERS : madeByVisitor()),
          emailOn: true,
          id: id("wf"),
          source: mockWorkflows[0]!,
          status: "draft",
          version: 1,
          definition: structuredClone(receiptRule),
          explanation: explain(receiptRule),
          public: false,
          emailAddress: null,
          createdAt: iso(Date.now()),
          updatedAt: iso(Date.now()),
        }
        flows.unshift(flow)
        for (const sample of receiptTests) {
          const test = {
            id: id("test"),
            workflowId: flow.id,
            name: sample.name,
            expected: sample.expected,
            outcome: sample.expected,
            runId: null,
            lastRun: null,
            extras: extrasOf(sample.file),
            files: [{ id: id("f"), name: sample.file, document: "receipt" }],
          }
          tests.push(test)
        }
        for (const test of testsOf(flow.id)) runTest(flow, test, true)
        return { workflowId: flow.id }
      },
      setExpected: ({ id, expected }) => {
        const test = tests.find((t) => t.id === id)
        if (!test) throw missing()
        closed()
        test.expected = expected
      },
      delete: ({ id }) => {
        closed()
        tests.splice(
          tests.findIndex((t) => t.id === id),
          1
        )
      },
    },
    deliveries: {
      retry: ({ id }) => {
        closed()
        const item = runs.flatMap((r) => r.deliveries).find((d) => d.id === id)
        if (!item) throw missing()
        return Object.assign(item, {
          status: "sent",
          attempts: item.attempts + 1,
          response: "200 OK",
          updatedAt: iso(Date.now()),
        } as const)
      },
    },
  }

  return [
    http.all("/api/*", async () => {
      await delay(wait)
    }),
    http.get("/api/health", () => HttpResponse.json({ ok: true, fake: true })),
    ...mockCalls(calls),
    http.post("/api/chat", async ({ request }) =>
      inWords(async () => {
        const sent = (await request.json()) as ChatRequest
        const flow = mine(sent.workflowId)
        const ruled = hasNoRule(flow.definition) ? undefined : flow
        await delay(wait * 4)
        const answer = scriptedChat(sent, {
          papers: testsOf(flow.id).map((t) =>
            Object.assign(t, { file: t.files[0]?.name ?? "" })
          ),
          reply: (words) =>
            Promise.resolve(
              answerChat({
                messages: words.map((content) => ({ role: "user", content })),
                workflowId: ruled?.id,
              })
            ),
          save: (definition, name) =>
            Object.assign(flow, {
              definition: { ...definition, name },
              explanation: explain(definition),
              updatedAt: iso(Date.now()),
            }),
        })
        return new HttpResponse(answer.body, answer)
      })
    ),
    // ---------------------------------------------------------------- uploads
    http.post("/api/workflows/:id/runs", async ({ params, request }) =>
      inWords(async () => {
        const flow = flowOf(params.id)
        const form = await request.formData()
        const run = start(
          flow,
          isOwner || flow.madeBy === "visitor"
            ? (form.get("mode") as RunMode)
            : "test",
          (form.get("expected") as Verdict | null) ?? "problem",
          (form.get("expected") as Verdict | null) ?? null
        )
        return HttpResponse.json(summary(run), { status: 202 })
      })
    ),
    http.post("/api/workflows/:id/tests", async ({ params, request }) =>
      inWords(async () => {
        const form = await request.formData()
        const documents = JSON.parse(String(form.get("documents"))) as (
          string | null
        )[]
        const expected = form.get("expected") as Verdict
        const test = {
          id: id("test"),
          workflowId: String(params.id),
          name: String(form.get("name")),
          expected,
          outcome: expected,
          runId: null,
          lastRun: null,
          files: (form.getAll("files[]") as File[]).map((f, i) => ({
            id: `f${i}`,
            name: f.name,
            document: documents[i] ?? null,
          })),
        }
        mine(params.id)
        tests.push(test)
        return HttpResponse.json(testView(test), { status: 201 })
      })
    ),
  ]
}
