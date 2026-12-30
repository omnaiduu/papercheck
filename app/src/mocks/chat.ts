/**
 * The scripted conversation of the made-up server: the same typed tool parts as the real one, with verdicts
 * worked out by the engine where the paper is a sample. No model is asked.
 */
import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import type {
  ChatRequest,
  PaperResult,
  RuleChatMessage,
  Tried,
} from "@shared/chat-types"
import { textOf } from "@shared/chat-text"
import { fieldsUsed } from "@shared/derive"
import { evaluate } from "@shared/engine"
import { explain } from "@shared/explain"
import type { ChatReply, Verdict, WorkflowDefinition } from "@shared/types"
import { receiptReadings } from "./receipts"

export interface MockPaper {
  id: string
  name: string
  file: string
  expected: Verdict | null
}

/** What the script needs from the made-up server. */
export interface Scripted {
  papers: MockPaper[]
  reply: (words: string[]) => Promise<ChatReply>
  save: (definition: WorkflowDefinition, name: string) => void
}

type Writer = Parameters<
  Parameters<typeof createUIMessageStream<RuleChatMessage>>[0]["execute"]
>[0]["writer"]

let calls = 0

function resultOn(
  def: WorkflowDefinition,
  paper: MockPaper,
  number: number
): PaperResult {
  const at = { paperId: paper.id, number, findings: [], values: {} }
  if (/^receipt-\d\.png$/.test(paper.file)) {
    const { verdict, reason } = evaluate(def, {
      readings: receiptReadings(
        paper.file,
        fieldsUsed(def).map((f) => f.name)
      ),
      matches: [],
      answers: [],
      today: new Date().toISOString().slice(0, 10),
    })
    return { ...at, verdict, reason }
  }
  const bad = /over|high|blot/.test(paper.file)
  return {
    ...at,
    verdict: bad ? "problem" : "pass",
    reason: bad ? "One check failed." : "Every check passed.",
  }
}

function tried(def: WorkflowDefinition, papers: MockPaper[]): Tried {
  const results = papers.map((p, i) => resultOn(def, p, i + 1))
  return {
    definition: def,
    explanation: explain(def),
    results,
    passing: results
      .filter(
        (r, i) => r.verdict === "pass" && papers[i]!.expected === "problem"
      )
      .map((r) => r.number),
  }
}

export function scriptedChat(sent: ChatRequest, script: Scripted) {
  const { papers } = script
  const last = sent.messages.at(-1)!
  const stream = createUIMessageStream<RuleChatMessage>({
    // So that the answer to an approval goes on in the message that asked for it
    originalMessages: sent.messages,
    execute: async ({ writer }) => {
      writer.write({ type: "start" })
      if (last.role === "assistant") answered(writer, sent, last, script)
      else await answer(writer, sent, textOf(last), script, papers)
      writer.write({ type: "finish" })
    },
  })
  return createUIMessageStreamResponse({ stream })
}

function say(writer: Writer, text: string) {
  const id = `text-${++calls}`
  writer.write({ type: "text-start", id })
  writer.write({ type: "text-delta", id, delta: text })
  writer.write({ type: "text-end", id })
}

function callTool(
  writer: Writer,
  toolName: string,
  input: unknown,
  output: unknown
) {
  const toolCallId = `call-${++calls}-${Date.now()}`
  writer.write({ type: "tool-input-available", toolCallId, toolName, input })
  writer.write({ type: "tool-output-available", toolCallId, output })
}

const replies = (writer: Writer, list: string[]) =>
  callTool(writer, "suggest_replies", { replies: list }, { replies: list })

/** The person pressed a button on the save card. */
function answered(
  writer: Writer,
  sent: ChatRequest,
  last: RuleChatMessage,
  script: Scripted
) {
  for (const part of last.parts) {
    if (part.type !== "tool-save_rule" || part.state !== "approval-responded")
      continue
    if (!part.approval.approved || !sent.draft) {
      writer.write({
        type: "tool-output-denied",
        toolCallId: part.toolCallId,
      })
      say(writer, "Not saved. Say what you would change.")
      continue
    }
    // The name as the card showed it
    const name = sent.draft.name
    script.save(sent.draft, name)
    writer.write({
      type: "tool-output-available",
      toolCallId: part.toolCallId,
      output: { workflowId: sent.workflowId, name },
    })
  }
}

async function answer(
  writer: Writer,
  sent: ChatRequest,
  words: string,
  script: Scripted,
  papers: MockPaper[]
) {
  const marked = /(?:paper|receipt|form)\s*(\d)\b.*\b(wrong|problem|bad)/i.exec(
    words
  )
  if (/\bsave\b/i.test(words) && sent.draft) {
    say(writer, "Here it is to save.")
    const toolCallId = `call-${++calls}-${Date.now()}`
    writer.write({
      type: "tool-input-available",
      toolCallId,
      toolName: "save_rule",
      input: { name: sent.draft.name },
    })
    writer.write({
      type: "tool-approval-request",
      toolCallId,
      approvalId: `approval-${calls}`,
    })
    return
  }
  if (marked && sent.draft) {
    const number = Number(marked[1])
    const paper = papers[number - 1]
    if (paper) paper.expected = "problem"
    const now = paper ? resultOn(sent.draft, paper, number).verdict : null
    callTool(
      writer,
      "note_paper",
      { paper: number, is: "problem" },
      { paper: number, is: "problem", now }
    )
    callTool(writer, "try_rule", {}, tried(sent.draft, papers))
    say(
      writer,
      now === "pass"
        ? `Paper ${number} passes, but you told me it is wrong. What gives it away?`
        : `Good: the rule does not pass paper ${number}.`
    )
    return
  }
  if (sent.newPapers?.length && !words && !sent.draft) {
    const all = sent.newPapers.length
    say(
      writer,
      `I see ${all === 1 ? "one paper" : `${all} papers`}. What should be true of ${all === 1 ? "it" : "them"}?`
    )
    replies(writer, ["Both signatures must be there", "Check the amounts"])
    return
  }
  const said = sent.messages
    .filter((m) => m.role === "user")
    .map(textOf)
    .concat(papers.map((p) => p.file))
  const reply = await script.reply(said)
  if (!reply.draft) {
    say(writer, reply.message)
    return
  }
  callTool(
    writer,
    "propose_rule",
    { definition: reply.draft },
    tried(reply.draft, papers)
  )
  say(writer, reply.message)
  replies(writer, ["Save it", "What could be better?"])
}
