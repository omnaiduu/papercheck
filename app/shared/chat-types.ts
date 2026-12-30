/** What /api/chat sends to the screen and gets from it. The screen has an exact copy of this file. */
import type { UIMessage } from "ai"
import type { Verdict, WorkflowDefinition } from "./types"

/** One paper of the conversation, numbered in the order it was added. */
export interface ChatPaper { id: string; number: number; name: string; pages: number; mark: "pass" | "problem" | null }
export interface PaperResult { paperId: string; number: number; verdict: Verdict; reason: string }
/** Typed data parts of the UI message stream. */
export type ChatData = {
  /** A new draft. */
  rule: { definition: WorkflowDefinition; explanation: string[] }
  /** Tried by code. A higher version is newer. */
  results: { version: number; results: PaperResult[] }
  /** Transient. */
  working: { what: "looking" | "writing" | "trying" }
  offerSave: Record<string, never>
}
export type RuleChatMessage = UIMessage<never, ChatData>

/** The body of a request. `newPapers` are test paper ids added since the last turn. */
export interface ChatRequest { messages: RuleChatMessage[]; workflowId?: string; draft?: WorkflowDefinition; newPapers?: string[] }

/**
 * Papers are kept as test papers of a workflow, so the first paper needs one. It is made with `workflows.create` and
 * this definition: a draft that the server keeps out of all lists, does not let go live and never tries.
 */
export const NO_RULE: WorkflowDefinition = {
  name: "New rule",
  sentence: "No rule yet.",
  documents: [{ key: "paper", label: "Paper", description: "Any paper" }],
  fields: [{ name: "paper.anything", type: "boolean", description: "Anything is written on it" }],
  formula: { is_true: { field: "paper.anything" } },
  actions: [],
}
export const hasNoRule = (def: { sentence: string }) => def.sentence === NO_RULE.sentence
