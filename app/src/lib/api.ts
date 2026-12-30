import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server"
import type { AmountKind } from "@shared/helper-types"
import type {
  RunMode,
  RunSummary,
  TestCase,
  Verdict,
  WorkflowDefinition,
} from "@shared/types"
import type { AppRouter } from "../../worker/trpc/router"
import { ask, client } from "./trpc"

export { ApiFailure } from "./trpc"

type In = inferRouterInputs<AppRouter>
type Out = inferRouterOutputs<AppRouter>

/** Plain addresses, which tRPC does not check: files, and the health check. */
const call = async <T>(path: string, init?: RequestInit) =>
  (await ask(new URL(path, window.location.origin), init)) as T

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

export type RunFilters = Omit<In["runs"]["list"], "workflowId" | "cursor">
export type Settings = Out["settings"]["get"]

/** What the website changes, and its uploads. What it only reads is in queries.ts. */
export const api = {
  health: () => call<{ ok: boolean; fake: boolean }>("/api/health"),
  signIn: (key: string) => client.session.signIn.mutate({ key }),
  signOut: () => client.session.signOut.mutate(),

  createWorkflow: (definition: WorkflowDefinition) =>
    client.workflows.create.mutate({ definition }),
  updateWorkflow: (id: string, definition: WorkflowDefinition) =>
    client.workflows.update.mutate({ id, definition }),
  deleteWorkflow: (id: string) => client.workflows.delete.mutate({ id }),
  setStatus: (id: string, change: Omit<In["workflows"]["setStatus"], "id">) =>
    client.workflows.setStatus.mutate({ id, ...change }),
  createKey: (id: string) => client.workflows.createKey.mutate({ id }),
  giveAddress: (id: string) => client.workflows.giveAddress.mutate({ id }),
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
  explainRun: (id: string) => client.runs.explain.mutate({ id }),
  reviewRun: (id: string, review: Omit<In["runs"]["review"], "id">) =>
    client.runs.review.mutate({ id, ...review }),
  retryDelivery: (id: string) => client.deliveries.retry.mutate({ id }),

  /** What is left out stays as it was. */
  saveSettings: (change: In["settings"]["save"]) =>
    client.settings.save.mutate(change),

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
  deleteTest: (id: string) => client.tests.delete.mutate({ id }),
  runTest: (id: string) => client.tests.run.mutate({ id }),
  /** With `alsoRead` the amounts that were named on the examples are read too. */
  runTests: (workflowId: string, alsoRead?: true) =>
    client.tests.runAll.mutate({ workflowId, alsoRead }),
  setExpected: (id: string, expected: Verdict) =>
    client.tests.setExpected.mutate({ id, expected }),
  /** Names the amounts on the example papers. One request to the AI. */
  lookAtExamples: (workflowId: string) =>
    client.tests.look.mutate({ workflowId }),
  trySamples: () => client.tests.trySamples.mutate(),
  /** The person says what a named amount is. */
  setKind: (workflowId: string, field: string, kind: AmountKind) =>
    // STAND-IN cast until the server has this call: then `client.tests.setKind.mutate(...)`
    (
      client.tests as unknown as {
        setKind: {
          mutate: (input: {
            workflowId: string
            field: string
            kind: AmountKind
          }) => Promise<void>
        }
      }
    ).setKind.mutate({ workflowId, field, kind }),
}
