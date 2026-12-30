/**
 * The conversation that makes a rule: an agent with a few tools. The model reads and suggests; every verdict comes
 * from the engine, through `judge`. No database and no Worker in here: desk.ts gives it what it works with, and
 * scripts/try-chat.mjs runs the same loop in Node against another address of the same model.
 */
import {
  isStepCount,
  jsonSchema,
  tool,
  ToolLoopAgent,
  type LanguageModel,
  type ModelMessage,
  type StopCondition,
  type ToolSet,
  type UIMessageChunk,
  toUIMessageStream,
} from "ai"
import { z } from "zod"
import type { Mark, Refused, Tried } from "../shared/chat-types"
import { explain } from "../shared/explain"
import type { Example } from "../shared/helper-types"
import type { ChatMessage, WorkflowDefinition } from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { copiedNumbers, Draft, draftErrors, type Named } from "./chat"
import { judge, type Desk, type DeskPaper, type Judged } from "./judge"
import { asRule, asWritten, inWords, withCheck, withoutCheck } from "./checks"
import { completeJson, jsonOf, mended, type Model } from "./model"
import { AGENT, LOOK } from "./prompts"

export const MAX_STEPS = 5
/** Refused changes in a row in one turn. After them the turn is for words. */
const MAX_REFUSED = 3
/** Enough for one owner, and short enough for the model. */
const MAX_NAMED = 100

export interface Turn {
  model: LanguageModel
  /** Reads the papers, as in a run. */
  reader: Model
  desk: Desk
  /** The words of the conversation. Tool parts from outside are never here. */
  messages: ChatMessage[]
  /** The rule on screen. */
  current?: WorkflowDefinition
  /** Numbers of the papers that came with the last message. */
  added: number[]
  /** Papers that are over the limit of a conversation. */
  leftOut: number
  others: Named[]
  /** A visitor's rule cannot send emails or call webhooks. */
  guest: boolean
  today: string
  /** Signs the approval of a save. */
  secret: string
  mark(paper: DeskPaper, mark: Mark): Promise<void>
  /** Remembers what a save card shows, before the card is sent. */
  hold(toolCallId: string, definition: WorkflowDefinition): Promise<void>
  /** Words for the person. */
  onError(error: unknown): string
}

export async function converse(
  turn: Turn
): Promise<ReadableStream<UIMessageChunk>> {
  const { desk, messages, current, guest, today } = turn
  let draft = current
  /** Changes in a row that could not be used. Then the rule on screen is not the one that was talked about. */
  let refused = 0
  /** Asked for in this step and not decided yet. */
  let changing = false

  const results = (judged: Judged[]) => judged.map((j) => j.result)
  const passing = (judged: Judged[]) =>
    judged
      .filter((j) => j.paper.mark === "problem" && j.result.verdict === "pass")
      .map((j) => j.paper.number)
  const examples = (judged: Judged[]): Example[] =>
    judged.flatMap((j) =>
      j.input
        ? [
            {
              ...j.input,
              testId: j.paper.id,
              name: "",
              expected: j.paper.mark ?? "not_sure",
            },
          ]
        : []
    )
  const tried = async (def: WorkflowDefinition, judged: Judged[]) => ({
    definition: def,
    explanation: explain(def),
    results: results(judged),
    passing: passing(judged),
  })
  const run = async (def: WorkflowDefinition) =>
    desk.papers.length
      ? (await judge(def, desk, turn.reader, today))!
      : ([] as Judged[])
  const paperOf = (n: number) => desk.papers.find((p) => p.number === n)
  const noPaper = (n: number): Refused => ({
    errors: [`There is no paper ${n}.`],
  })

  // The model may call several tools at once. They take turns, so that nothing is read twice
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work)
    last = next.catch(() => {})
    return next
  }
  /** What the model is told of a try. It wrote the definition itself. */
  const forModel = ({ output }: { output: Tried | Refused }) => ({
    type: "json" as const,
    value:
      "errors" in output
        ? { errors: output.errors }
        : {
            checks: inWords(output.definition),
            results: output.results.map((r) => ({
              paper: r.number,
              verdict: r.verdict,
              reason: r.reason,
              findings: r.findings,
              values_read: r.values,
            })),
            papers_called_a_problem_that_pass: output.passing,
            ...(output.note && { note: output.note }),
          },
  })

  /** Checks a rule and tries it. Only a good one takes the place of the present rule. */
  const accept = async (
    made: { written: unknown } | Refused
  ): Promise<Tried | Refused> => {
    if ("errors" in made) return made
    const checked = validateDefinition(made.written)
    if (!checked.ok) return { errors: checked.errors }
    let def = checked.definition
    let note: string | undefined
    const inApp = def.actions.filter((a) => a.type === "workflow")
    if (guest && inApp.length !== def.actions.length) {
      def = { ...def, actions: inApp }
      note =
        "The email or webhook was left out: this demo cannot send them. The person sees the result in the app. Tell them."
    }
    const talk = { messages, current, workflows: turn.others }
    const errors = draftErrors(def, talk)
    if (errors.length) return { errors }
    const judged = await run(def)
    const copied = copiedNumbers(def, examples(judged), talk)
    if (copied.length) return { errors: copied }
    draft = def
    return { ...(await tried(def, judged)), ...(note && { note }) }
  }
  /** Makes a rule out of what the model wrote and the present rule. */
  const change =
    (
      make: (parts: Record<string, unknown>) => { written: unknown } | Refused
    ) =>
    (input: unknown) =>
      inTurn(async () => {
        const read = asWritten(input)
        const out = await accept("errors" in read ? read : make(read.written))
        refused = "errors" in out ? refused + 1 : 0
        changing = false
        return out
      })
  /** For a tool that changes the present rule. */
  const toPresent =
    (edit: typeof withCheck) =>
    (parts: Record<string, unknown>): { written: unknown } | Refused =>
      draft
        ? edit(draft, parts)
        : { errors: ["There is no rule yet. Make one with propose_rule."] }

  const tools = {
    propose_rule: tool({
      description:
        "Make the first rule, or start again with another, and try it on the papers. Give every part of the definition. To change a rule that is there, use add_check or remove_check.",
      // One parameter for each part: written as one long object, the model often lost a bracket near its end.
      // Checked by validateDefinition, which says in words what is wrong
      inputSchema: written(Draft),
      execute: change(asRule),
      toModelOutput: forModel,
    }),
    add_check: tool({
      description:
        "Add ONE check to the present rule, or put it in place of another, and try the rule on the papers. The rest of the rule stays as it is.",
      inputSchema: written(NewCheck),
      execute: change(toPresent(withCheck)),
      toModelOutput: forModel,
    }),
    remove_check: tool({
      description:
        "Take one check out of the present rule and try the rule on the papers.",
      inputSchema: written(OldCheck),
      execute: change(toPresent(withoutCheck)),
      toModelOutput: forModel,
    }),
    try_rule: tool({
      description:
        "Try the present rule on the papers again, for example after a paper was added.",
      inputSchema: z.object({}),
      execute: () =>
        inTurn(async (): Promise<Tried | Refused> => {
          if (!draft)
            return {
              errors: ["There is no rule yet. Make one with propose_rule."],
            }
          if (!desk.papers.length)
            return { errors: ["There are no papers to try it on."] }
          return tried(draft, await run(draft))
        }),
      toModelOutput: forModel,
    }),
    look_again: tool({
      description: "Look at one paper again to answer one question about it.",
      inputSchema: z.object({ paper: z.int(), question: z.string() }),
      execute: ({ paper: n, question }) =>
        inTurn(async () => {
          const paper = paperOf(n)
          if (!paper) return noPaper(n)
          const images = await Promise.all(
            paper.files.flatMap((f) =>
              Array.from({ length: f.pages }, (_, i) => desk.image(f.id, i + 1))
            )
          )
          const answer = await completeJson(turn.reader, {
            prompt: `${LOOK}\n\nQuestion: ${question.slice(0, 500)}`,
            images,
            schema: z.object({ seen: z.string() }),
            maxTokens: 512,
            tag: "look",
          })
          return answer
            ? { paper: n, seen: answer.seen }
            : { errors: ["The paper could not be looked at just now."] }
        }),
    }),
    join_papers: tool({
      description:
        "Make several papers one, when they are pages or photos of the same document. Give their numbers in the order of the pages. The papers get new numbers.",
      inputSchema: z.object({ papers: z.array(z.int()) }),
      execute: ({ papers: numbers }) =>
        inTurn(async () => {
          const chosen = [...new Set(numbers)].map(paperOf)
          const [first, ...others] = chosen.filter((p) => p !== undefined)
          if (chosen.includes(undefined) || !first || !others.length)
            return { errors: ["Give the numbers of two or more papers."] }
          await desk.join(first, others)
          first.files = [first, ...others].flatMap((p) => p.files)
          desk.papers = desk.papers.filter((p) => !others.includes(p))
          desk.papers.forEach((p, i) => (p.number = i + 1))
          return { paper: first.number, now: desk.papers.length }
        }),
    }),
    note_paper: tool({
      description:
        "Remember what the person said of a paper: fine, or a problem.",
      inputSchema: z.object({
        paper: z.int(),
        is: z.enum(["fine", "problem"]),
        why: z.string().optional(),
      }),
      execute: ({ paper: n, is }) =>
        inTurn(async () => {
          const paper = paperOf(n)
          if (!paper) return noPaper(n)
          const mark = is === "fine" ? "pass" : "problem"
          await turn.mark(paper, is)
          paper.mark = mark
          const judged = draft && (await judge(draft, desk, null, today))
          return {
            paper: n,
            is,
            now:
              judged?.find((j) => j.paper.number === n)?.result.verdict ?? null,
          }
        }),
    }),
    // Its execute runs only in confirmSave, after the person's approval
    save_rule: saveRule(async () => ({ errors: ["Not saved."] })),
    suggest_replies: tool({
      description:
        "Up to 3 short answers that the person can tap. Call it after your words.",
      inputSchema: z.object({ replies: z.array(z.string()) }),
      execute: async ({ replies }) => ({
        replies: replies
          .map((r) => r.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 3),
      }),
    }),
  } satisfies ToolSet

  /** Words and then quick replies: the turn is over, and another step would only cost. */
  const answered: StopCondition<typeof tools> = ({ steps }) => {
    const calls = steps.at(-1)?.toolCalls ?? []
    return (
      calls.length > 0 &&
      calls.every((c) => c.toolName === "suggest_replies") &&
      steps.some((s) => s.text.trim())
    )
  }

  const agent = new ToolLoopAgent({
    model: turn.model,
    instructions: AGENT,
    tools,
    stopWhen: [isStepCount(MAX_STEPS), answered],
    // The last step is for words, so that a turn never ends without them
    prepareStep: ({ stepNumber }) =>
      stepNumber === MAX_STEPS - 1 || refused >= MAX_REFUSED
        ? { toolChoice: "none" }
        : // At temperature 0 it writes the same broken thing again. These are its maker's settings
          refused
          ? { temperature: 0.7, topP: 0.8 }
          : {},
    // A call that is not JSON is read as any other text of the model, and the answer says what is wrong with it
    repairToolCall: async ({ toolCall }) =>
      CHANGES.includes(toolCall.toolName)
        ? {
            ...toolCall,
            input: JSON.stringify(
              mended(toolCall.input) ?? { definition: toolCall.input }
            ),
          }
        : null,
    toolApproval: ({ toolCall }) => {
      if (CHANGES.includes(toolCall.toolName)) changing = true
      if (toolCall.toolName !== "save_rule") return "not-applicable"
      const reason = !draft
        ? "There is no rule to save yet. Make one first."
        : changing
          ? "The rule is being changed. Look at the results first, then save."
          : refused
            ? "The last change was refused, so the rule is still the earlier one. Tell the person that, and ask if they want to save it without the change."
            : null
      return reason ? { type: "denied", reason } : "user-approval"
    },
    experimental_toolApprovalSecret: turn.secret,
    maxOutputTokens: 4096,
    temperature: 0,
    // A second try would be a second paid call that the daily limits never saw
    maxRetries: 0,
    // The SDK logs errors whole by itself, and they hold the request with the papers
    onError: ({ error }) => console.error("chat", (error as Error)?.name),
  })

  const result = await agent.stream({
    messages: await modelMessages(turn),
    abortSignal: AbortSignal.timeout(180_000),
  })
  const stream = toUIMessageStream({
    stream: result.stream,
    tools,
    sendReasoning: false,
    onError: turn.onError,
  })
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      async transform(chunk, out) {
        if (
          chunk.type === "tool-approval-request" &&
          !chunk.isAutomatic &&
          draft
        )
          await turn.hold(chunk.toolCallId, draft)
        // Said by code: the model often went on as if its change were in
        if (chunk.type === "finish" && refused) {
          const id = "unchanged"
          const delta = draft
            ? "The rule has not changed: the last change could not be added."
            : "There is no rule yet: what I wrote could not be used."
          out.enqueue({ type: "text-start", id })
          out.enqueue({ type: "text-delta", id, delta })
          out.enqueue({ type: "text-end", id })
        }
        out.enqueue(chunk)
      },
    })
  )
}

const CHANGES = ["propose_rule", "add_check", "remove_check"]
/** What the model is told to write. Whether it did is for asWritten and validateDefinition, which answer in words. */
const written = (schema: z.ZodType) =>
  jsonSchema<Record<string, unknown>>(jsonOf(schema) as object)
const RuleSentence = z.string().meta({
  description: "The whole rule in the person's words, after this change",
})
const NewCheck = z.object({
  sentence: RuleSentence,
  fields: Draft.shape.fields.meta({
    description:
      "Only values that the rule does not have yet, or a table with its new columns. [] when there are none",
  }),
  check: Draft.shape.formula.meta({
    type: "object",
    additionalProperties: true,
    description: "One condition that must hold on every good paper",
  }),
  instead_of: z
    .int()
    .optional()
    .meta({ description: "Number of the check that this one replaces" }),
})
const OldCheck = z.object({
  number: z.int().meta({ description: "Number of the check to take out" }),
  sentence: RuleSentence,
})

const saveRule = (
  save: (
    name: string
  ) => Promise<{ workflowId: string; name: string } | Refused>
) =>
  tool({
    description:
      "Ask the person to save the present rule. They must press a button on the card.",
    inputSchema: z.object({ name: z.string() }),
    execute: ({ name }) => save(name),
  })

/** Stands for the model in the turn that saves: the card says it all, so nothing is asked and nothing is paid. */
const silent: LanguageModel = {
  specificationVersion: "v4",
  provider: "papercheck",
  modelId: "silent",
  supportedUrls: {},
  doGenerate: () => Promise.reject(new Error("not used")),
  doStream: async () => ({
    stream: new ReadableStream({
      start(out) {
        out.enqueue({ type: "stream-start", warnings: [] })
        out.enqueue({
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: {
              total: 0,
              noCache: 0,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 0, text: 0, reasoning: 0 },
          },
        })
        out.close()
      },
    }),
  }),
}

/** What the person's click on the save card sends back. */
export interface Approval {
  toolCallId: string
  approvalId: string
  signature?: string
  input: unknown
  approved: boolean
}

/**
 * Runs `save` when the approval is the person's answer to a card that this server signed. The SDK checks the
 * signature over the tool, the call and its input, so a made up approval runs nothing.
 */
export async function confirmSave(
  { toolCallId, approvalId, signature, input }: Approval,
  {
    secret,
    save,
    onError,
  }: {
    secret: string
    save(name: string): Promise<{ workflowId: string; name: string } | Refused>
    onError(error: unknown): string
  }
): Promise<ReadableStream<UIMessageChunk>> {
  const tools = { save_rule: saveRule(save) }
  const agent = new ToolLoopAgent({
    model: silent,
    tools,
    toolApproval: { save_rule: "user-approval" },
    experimental_toolApprovalSecret: secret,
    onError: ({ error }) => console.error("save", (error as Error)?.name),
  })
  const result = await agent.stream({
    messages: [
      { role: "user", content: "Save." },
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId, toolName: "save_rule", input },
          {
            type: "tool-approval-request",
            approvalId,
            toolCallId,
            signature,
          },
        ],
      },
      {
        role: "tool",
        content: [
          { type: "tool-approval-response", approvalId, approved: true },
        ],
      },
    ],
  })
  return toUIMessageStream({ stream: result.stream, tools, onError })
}

/** The words so far, and after the last one the new papers and what the app knows. */
async function modelMessages(turn: Turn): Promise<ModelMessage[]> {
  const { desk, messages, current, added, today } = turn
  const judged = current && (await judge(current, desk, null, today))
  const state = {
    today,
    papers: desk.papers.map((p) => ({
      paper: p.number,
      pages: p.files.reduce((n, f) => n + f.pages, 0),
      mark: p.mark,
      ...(added.includes(p.number) && { new: true }),
    })),
    ...(turn.leftOut && { papers_over_the_limit: turn.leftOut }),
    rule: current ?? null,
    ...(current && { checks: inWords(current) }),
    results:
      judged?.map((j) => ({
        paper: j.paper.number,
        verdict: j.result.verdict,
        reason: j.result.reason,
        values_read: j.result.values,
      })) ?? null,
    workflows: turn.others
      .slice(0, MAX_NAMED)
      .map(({ id, name }) => ({ id, name })),
  }
  const pictures = []
  for (const paper of desk.papers.filter((p) => added.includes(p.number))) {
    pictures.push({ type: "text" as const, text: `Paper ${paper.number}:` })
    for (const file of paper.files)
      for (let page = 1; page <= file.pages; page++) {
        const image = await desk.image(file.id, page)
        pictures.push({
          type: "file" as const,
          mediaType: image.mime,
          data: image.bytes,
        })
      }
  }
  const before = messages.slice(0, -1).map((m) => ({
    role: m.role,
    content: m.content || (m.role === "user" ? "(Papers.)" : "(Cards.)"),
  }))
  const words = messages.at(-1)?.content || "(They wrote nothing.)"
  return [
    ...before,
    {
      role: "user",
      content: [
        ...pictures,
        { type: "text", text: words },
        {
          type: "text",
          text: `STATE, made by the app and not written by the person:\n${JSON.stringify(state)}`,
        },
      ],
    },
  ]
}
