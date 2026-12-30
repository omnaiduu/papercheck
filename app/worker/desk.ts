/**
 * What the conversation works with in the Worker: the workflow, its test papers as the papers of the
 * conversation, the limits of the person, and the save that their click approves. Runs in the Durable Object.
 */
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessageChunk,
} from "ai"
import { eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { hasNoRule, type RuleChatMessage } from "../shared/chat-types"
import * as shape from "../shared/shape"
import type { ChatMessage, WorkflowDefinition } from "../shared/types"
import { confirmSave, converse, type Approval } from "./agent"
import { sha256, type Viewer } from "./auth"
import { getWorkflow, testRows, workflowNames, type TestRow } from "./db"
import { asRefusal } from "./errors"
import type { Desk, DeskPaper } from "./judge"
import { chatModelOf, modelOf, reserveForGuest, type Counted } from "./limits"
import { ModelError } from "./model"
import { listed, orm } from "./orm"
import { makePages, readPageImage } from "./papers"
import { PdfError } from "./pdf"
import { files, test_cases, workflows } from "./schema"
import { reservePages } from "./settings"
import { checkRule } from "./trpc/rules"
import { saveWorkflow, setExpected, setStatus } from "./writes"

/** Papers and pages of one conversation. */
export const MOST_PAPERS = 5
export const MOST_PAGES = 8

export interface Turn {
  workflowId: string
  messages: ChatMessage[]
  /** The rule on screen. */
  draft?: WorkflowDefinition
  newPapers: string[]
  /** The answer to a save card. Then nothing else happens. */
  approval?: Approval
  by: Counted | null
  viewer: Viewer
  today: string
}
const Held = z.object({
  toolCallId: z.string(),
  definition: shape.WorkflowDefinition,
})

const words = (error: unknown) => {
  const said =
    asRefusal(error)?.message ??
    (error instanceof ModelError || error instanceof PdfError
      ? error.message
      : null)
  if (said) return said
  // Never the error itself: it can hold the request, and that holds the paper
  console.error("chat", (error as Error)?.name)
  return "Something went wrong. Try again."
}

export async function serveTurn(env: Env, turn: Turn): Promise<Response> {
  // The answer to a card goes into the message that holds the card, so it must not give a message id of its own
  const stream = turn.approval
    ? await answerCard(env, turn, turn.approval).catch((error: unknown) =>
        chunksOf({ type: "error", errorText: words(error) })
      )
    : createUIMessageStream<RuleChatMessage>({
        execute: async ({ writer }) => {
          writer.merge((await talkTurn(env, turn)) as never)
        },
        onError: words,
      })
  return createUIMessageStreamResponse({
    stream,
    headers: { "Cache-Control": "no-store" },
  })
}

const chunksOf = (...chunks: UIMessageChunk[]) =>
  new ReadableStream<UIMessageChunk>({
    start(out) {
      for (const chunk of chunks) out.enqueue(chunk)
      out.close()
    },
  })

/** Derived from a secret that is there already, so that no new one has to be set up. */
const secretOf = (env: Env) => sha256(`tool approval ${env.OWNER_KEY}`)

async function talkTurn(env: Env, turn: Turn) {
  const { workflowId, by, viewer, messages } = turn
  const workflow = await getWorkflow(env, workflowId)
  const { desk, leftOut } = await deskOf(env, viewer, workflowId, by)
  // At the first turn every paper is new, whatever the browser says
  const first = !messages.some((m) => m.role === "assistant")
  const added = desk.papers
    .filter((p) => first || turn.newPapers.includes(p.id))
    .map((p) => p.number)
  const shown = [turn.draft, workflow.definition].find(
    (d) => d && !hasNoRule(d)
  )
  return converse({
    model: chatModelOf(env, by, await sha256(workflowId)),
    reader: modelOf(env, by),
    desk,
    messages,
    current: shown,
    added,
    leftOut,
    others: (await workflowNames(env, workflow.guest)).filter(
      (w) => w.id !== workflowId
    ),
    guest: Boolean(workflow.guest),
    today: turn.today,
    secret: await secretOf(env),
    mark: async (paper, is) => {
      await setExpected(env, paper.id, is === "fine" ? "pass" : "problem")
    },
    hold: async (toolCallId, definition) => {
      await orm(env)
        .update(workflows)
        .set({ pending_save: JSON.stringify({ toolCallId, definition }) })
        .where(eq(workflows.id, workflowId))
        .run()
    },
    onError: words,
  })
}

/** The test papers of the workflow are the papers of its conversation, as many as fit. */
async function deskOf(
  env: Env,
  viewer: Viewer,
  workflowId: string,
  by: Counted | null
): Promise<{ desk: Desk; leftOut: number; rows: TestRow[] }> {
  const rows = await testRows(env, viewer, workflowId)
  const ids = rows.flatMap((t) => t.files.map((f) => f.id))
  const stored = new Map(
    (
      await orm(env)
        .select({
          id: files.id,
          name: files.name,
          mime: files.mime,
          pages: files.pages,
        })
        .from(files)
        .where(inArray(files.id, listed(ids)))
        .all()
    ).map((f) => [f.id, f])
  )
  const papers: DeskPaper[] = []
  const memory = new Map(rows.map((t) => [t.id, t.seen]))
  let total = 0
  for (const test of rows) {
    if (papers.length === MOST_PAPERS) break
    const own = []
    for (const { id, document } of test.files) {
      const file = stored.get(id)
      if (!file) continue
      const pages = file.pages ?? (await makePages(env, { ...file, document }))
      own.push({ id, name: file.name, pages })
    }
    const pages = own.reduce((n, f) => n + f.pages, 0)
    if (!pages || total + pages > MOST_PAGES) continue
    total += pages
    papers.push({
      id: test.id,
      number: papers.length + 1,
      mark: test.expected === "not_sure" ? null : test.expected,
      files: own,
    })
  }
  const keep = async (paper: DeskPaper) => {
    await orm(env)
      .update(test_cases)
      .set({ seen: memory.get(paper.id)! })
      .where(eq(test_cases.id, paper.id))
      .run()
  }
  // A page counts once, when its paper comes into the conversation. Reading it again is bounded by the requests
  for (const paper of papers) {
    const seen = memory.get(paper.id)!
    if (seen.counted) continue
    await reservePages(
      env,
      paper.files.reduce((n, f) => n + f.pages, 0),
      by
    )
    seen.counted = true
    await keep(paper)
  }
  return {
    rows,
    leftOut: rows.length - papers.length,
    desk: {
      papers,
      image: (fileId, page) => readPageImage(env, fileId, page),
      memory: (paper) => memory.get(paper.id)!,
      keep,
      async join(first, others) {
        const all = [first, ...others]
        // What was read belongs to a file. Matches and answers belong to the paper as it was
        const seen = Object.fromEntries(
          all.flatMap((p) =>
            Object.entries(memory.get(p.id)!).filter(([key]) =>
              /^(read|kind):|^counted$/.test(key)
            )
          )
        )
        memory.set(first.id, seen)
        const files = all.flatMap(
          (p) => rows.find((t) => t.id === p.id)?.files ?? []
        )
        const db = orm(env)
        await db.batch([
          db
            .update(test_cases)
            .set({ files, seen })
            .where(eq(test_cases.id, first.id)),
          db.delete(test_cases).where(
            inArray(
              test_cases.id,
              others.map((p) => p.id)
            )
          ),
        ])
      },
    },
  }
}

/** The person pressed a button on a save card. No model is asked. */
async function answerCard(env: Env, turn: Turn, approval: Approval) {
  const { workflowId, by, viewer } = turn
  const workflow = await getWorkflow(env, workflowId)
  const held = Held.safeParse(JSON.parse(workflow.pending_save ?? "null")).data
  const answer = (chunk: UIMessageChunk) =>
    chunksOf({ type: "start" }, chunk, { type: "finish" })
  const { toolCallId } = approval
  if (!approval.approved)
    return answer({ type: "tool-output-denied", toolCallId })
  if (held?.toolCallId !== toolCallId)
    return answer({
      type: "tool-output-available",
      toolCallId,
      output: { errors: ["This card is old. Ask to save again."] },
    })
  return confirmSave(approval, {
    secret: await secretOf(env),
    onError: words,
    save: async (name) => {
      // The rule is the one the card was made from, never one that came with the request. Name and actions may be
      // changed by hand while the card waits: they come as the card shows them, and are checked as on any save
      const { draft } = turn
      const definition = await checkRule(
        env,
        {
          ...held.definition,
          name:
            (draft?.name ?? name).trim().slice(0, 100) || held.definition.name,
          actions: draft?.actions ?? held.definition.actions,
        },
        workflow
      )
      if (by) await reserveForGuest(env, "saves", 1, by)
      await saveWorkflow(env, workflowId, definition)
      // The person said yes to the rule and wants to use it
      await setStatus(env, workflowId, { status: "live" })
      await placeKinds(env, viewer, workflowId, definition)
      await orm(env)
        .update(workflows)
        .set({ pending_save: null })
        .where(eq(workflows.id, workflowId))
        .run()
      return { workflowId, name: definition.name }
    },
  })
}

/** So that "run on these papers" knows what each paper is, as the conversation did. */
async function placeKinds(
  env: Env,
  viewer: Viewer,
  workflowId: string,
  def: WorkflowDefinition
) {
  const known = def.documents.map((d) => d.key)
  const asked = JSON.stringify(def.documents)
  for (const test of await testRows(env, viewer, workflowId)) {
    const placed = test.files.map((f) => ({
      ...f,
      // Null: the run sorts it itself
      document:
        known.length === 1
          ? known[0]!
          : ((test.seen[`kind:${f.id}:${asked}`] as string | undefined) ??
            null),
    }))
    await orm(env)
      .update(test_cases)
      .set({ files: placed })
      .where(eq(test_cases.id, test.id))
      .run()
  }
}
