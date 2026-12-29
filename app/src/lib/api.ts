import type {
  Analytics,
  ApiError,
  ChatMessage,
  ChatReply,
  Delivery,
  EmailLog,
  Explanation,
  RunDetail,
  RunMode,
  RunSummary,
  Session,
  TestCase,
  Verdict,
  Workflow,
  WorkflowDefinition,
  WorkflowStatus,
  WorkflowSummary,
} from "@shared/types"

/** An answer from the server that is not a success. The message is written for people. */
export class ApiFailure extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  const headers = new Headers(init?.headers)
  // A rule may use "today", and a visitor's today is the day where their browser is
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  if (init?.method && timeZone) headers.set("X-Time-Zone", timeZone)
  try {
    response = await fetch(new URL(path, window.location.origin), {
      ...init,
      headers,
    })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiFailure(
      0,
      "offline",
      "We could not reach the server. Check your connection and try again."
    )
  }
  if (response.status === 204) return undefined as T
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const known = (body as ApiError | null)?.error
    throw new ApiFailure(
      response.status,
      known?.code ?? "unknown",
      known?.message ?? "Something went wrong on the server. Try again."
    )
  }
  if (body === null)
    throw new ApiFailure(
      response.status,
      "bad_answer",
      "The server sent an answer we could not read. Try again."
    )
  return body as T
}

const send = <T>(method: string, path: string, body?: unknown) =>
  call<T>(path, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  })

export interface PaperFile {
  file: File
  /** Document key, or null to let the app decide. */
  document: string | null
}
function papers(files: PaperFile[]) {
  const form = new FormData()
  for (const f of files) form.append("files[]", f.file, f.file.name)
  form.append("documents", JSON.stringify(files.map((f) => f.document)))
  return form
}
const post = <T>(path: string, form: FormData, headers?: HeadersInit) =>
  call<T>(path, { method: "POST", body: form, headers })

export interface RunFilters {
  mode?: RunMode
  verdict?: Verdict
  review?: boolean
  /** For the owner: what visitors sent, which is left out otherwise. */
  guests?: boolean
}

export interface Settings {
  approvedSenders: string[]
  webhookSecret: string
  /** Empty when email is not set up. */
  emailDomain: string
  /** Where the owner is, such as "Asia/Kolkata". */
  timeZone: string
}

export const api = {
  health: () => call<{ ok: boolean; fake: boolean }>("/api/health"),
  session: () => call<Session>("/api/session"),
  signIn: (key: string) => send<Session>("POST", "/api/session", { key }),
  signOut: () => send<Session | undefined>("DELETE", "/api/session"),

  workflows: () => call<WorkflowSummary[]>("/api/workflows"),
  workflow: (id: string) => call<Workflow>(`/api/workflows/${id}`),
  createWorkflow: (definition: WorkflowDefinition) =>
    send<Workflow>("POST", "/api/workflows", { definition }),
  updateWorkflow: (id: string, definition: WorkflowDefinition) =>
    send<Workflow>("PUT", `/api/workflows/${id}`, { definition }),
  deleteWorkflow: (id: string) => send<void>("DELETE", `/api/workflows/${id}`),
  setStatus: (
    id: string,
    change: { status: WorkflowStatus; public?: boolean }
  ) => send<Workflow>("POST", `/api/workflows/${id}/status`, change),
  createKey: (id: string) =>
    send<{ key: string }>("POST", `/api/workflows/${id}/key`),
  giveAddress: (id: string) =>
    send<Workflow>("POST", `/api/workflows/${id}/address`),
  emails: () => call<EmailLog>("/api/emails"),
  chat: (
    messages: ChatMessage[],
    workflowId?: string,
    /** The rule on the screen, so that the next answer changes only what was asked. */
    draft?: WorkflowDefinition
  ) => send<ChatReply>("POST", "/api/chat", { messages, workflowId, draft }),

  runs: (workflowId: string, filters: RunFilters = {}, before?: string) => {
    const q = new URLSearchParams()
    if (filters.mode) q.set("mode", filters.mode)
    if (filters.verdict) q.set("verdict", filters.verdict)
    if (filters.review) q.set("review", "1")
    if (filters.guests) q.set("guests", "1")
    if (before) q.set("before", before)
    const query = q.size ? `?${q}` : ""
    return call<RunSummary[]>(`/api/workflows/${workflowId}/runs${query}`)
  },
  startRun: (
    workflowId: string,
    files: PaperFile[],
    mode: RunMode,
    expected: Verdict | null,
    /** The same key never starts a second run. */
    key: string
  ) => {
    const form = papers(files)
    form.append("mode", mode)
    if (expected) form.append("expected", expected)
    return post<RunSummary>(`/api/workflows/${workflowId}/runs`, form, {
      "Idempotency-Key": key,
    })
  },
  run: (id: string) => call<RunDetail>(`/api/runs/${id}`),
  explainRun: (id: string) =>
    send<Explanation>("POST", `/api/runs/${id}/explain`),
  reviewRun: (
    id: string,
    review: {
      verdict: Verdict
      note: string
      corrections?: Record<string, string>
    }
  ) => send<RunDetail>("POST", `/api/runs/${id}/review`, review),
  retryDelivery: (id: string) =>
    send<Delivery>("POST", `/api/deliveries/${id}/retry`),

  waiting: () => call<RunSummary[]>("/api/runs?review=1"),

  settings: () => call<Settings>("/api/settings"),
  /** What is left out stays as it was. */
  saveSettings: (
    change: Partial<Pick<Settings, "approvedSenders" | "timeZone">>
  ) => send<Settings>("PUT", "/api/settings", change),

  tests: (workflowId: string) =>
    call<TestCase[]>(`/api/workflows/${workflowId}/tests`),
  addTest: (
    workflowId: string,
    name: string,
    expected: Verdict,
    files: PaperFile[]
  ) => {
    const form = papers(files)
    form.append("name", name)
    form.append("expected", expected)
    return post<TestCase>(`/api/workflows/${workflowId}/tests`, form)
  },
  deleteTest: (id: string) => send<void>("DELETE", `/api/tests/${id}`),
  runTest: (id: string) => send<RunSummary>("POST", `/api/tests/${id}/run`),
  runTests: (workflowId: string) =>
    send<RunSummary[]>("POST", `/api/workflows/${workflowId}/tests/run`),

  analytics: (workflowId: string, days: number) =>
    call<Analytics>(`/api/workflows/${workflowId}/analytics?days=${days}`),
}
