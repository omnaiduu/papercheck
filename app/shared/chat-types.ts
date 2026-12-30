/** What /api/chat sends to the screen and gets from it. The screen has an exact copy of this file. */
import type { UIMessage } from "ai"
import type { Verdict, WorkflowDefinition } from "./types"

/** One paper of the conversation, numbered in the order it was added. Its id is that of the test paper. */
export interface ChatPaper { id: string; number: number; name: string; pages: number }
/** What code found on one paper. */
export interface PaperResult { paperId: string; number: number; verdict: Verdict; reason: string; findings: string[]
  /** The single values as printed, by their description. So that the AI names no amounts of its own. */
  values: Record<string, string> }
/** A tool that would not do it. The AI gets the reasons and corrects itself. */
export interface Refused { errors: string[] }
/** A rule and what it answers on the papers. */
export interface Tried {
  definition: WorkflowDefinition
  /** The rule in plain sentences, written by code. */
  explanation: string[]
  results: PaperResult[]
  /** Numbers of the papers that the person called a problem and that pass. */
  passing: number[]
  /** Such as: the email was left out. */
  note?: string
}
export type Mark = "fine" | "problem"

/** The typed tool parts, `tool-<name>`. Each draws its own card. */
export type ChatTools = {
  /** The rule card (definition, explanation) and the results card (results). */
  propose_rule: { input: Record<string, unknown>; output: Tried | Refused }
  /** One check joined to the present rule by code, or taken out of it. The same cards as propose_rule. */
  add_check: { input: Record<string, unknown>; output: Tried | Refused }
  remove_check: { input: Record<string, unknown>; output: Tried | Refused }
  /** The results card. */
  try_rule: { input: Record<string, never>; output: Tried | Refused }
  look_again: { input: { paper: number; question: string }; output: { paper: number; seen: string } | Refused }
  /** Pages of one document that came as separate papers. The papers are numbered anew. */
  join_papers: { input: { papers: number[] }; output: { paper: number; now: number } | Refused }
  note_paper: { input: { paper: number; is: Mark; why?: string }; output: { paper: number; is: Mark; now: Verdict | null } | Refused }
  /**
   * The save card. It waits in "approval-requested": answer with `addToolApprovalResponse` and send with
   * `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`. The server saves what the card showed.
   */
  save_rule: { input: { name: string }; output: { workflowId: string; name: string } | Refused }
  /** Short answers to tap. A tap sends the words as a message. */
  suggest_replies: { input: { replies: string[] }; output: { replies: string[] } }
}
export type RuleChatMessage = UIMessage<never, never, ChatTools>

/**
 * The body of a request, with `body` of the transport holding all but `messages`. `workflowId` is always there: see
 * NO_RULE. `draft` is the definition of the newest rule card. `newPapers` are test paper ids added since the last turn.
 */
export interface ChatRequest { messages: RuleChatMessage[]; workflowId: string; draft?: WorkflowDefinition; newPapers?: string[] }

/**
 * Papers are kept as test papers of a workflow, so a conversation begins by making one with `workflows.create` and
 * this definition: a draft that the server keeps out of all lists, does not let go live and never tries.
 * `save_rule` puts the rule in its place.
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
