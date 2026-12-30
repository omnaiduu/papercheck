/** Turns a person's sentence into a workflow, or asks one question. Code checks every draft and writes the explanation. */
import { z } from "zod"
import { bareDiscounts } from "../shared/discount-guard"
import { explain } from "../shared/explain"
import { borrowedNumbers, ruleNumbers } from "../shared/helper"
import type { Example } from "../shared/helper-types"
import * as shape from "../shared/shape"
import type {
  ChatMessage,
  ChatReply,
  WorkflowDefinition,
} from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { addressPattern, wholePhrase } from "./db"
import { jsonOf, parseJson, type Model } from "./model"
import { CHAT, writeTalk } from "./prompts"

export type Named = { id: string; name: string }
/** Enough for one owner, and short enough for the model. */
const MAX_NAMED = 100
/** What the answer is checked against. */
type Talk = {
  messages: ChatMessage[]
  current?: WorkflowDefinition
  workflows: Named[]
}
type Checked = { reply: ChatReply } | { errors: string[] }

/** The workflow as the model writes it: one shape for both kinds of field, and no names, because the server sets those. */
export const Draft = shape.WorkflowDefinition.extend({
  fields: z.array(
    shape.ScalarField.extend({
      type: z.enum([...shape.FieldType.options, "table"]),
      itemColumn: shape.TableField.shape.itemColumn,
      columns: shape.TableField.shape.columns.optional(),
    })
  ),
  // Operations sit inside each other to any depth. validateDefinition checks them.
  formula: z.unknown().meta({ type: "object", additionalProperties: true }),
  actions: z.array(shape.Action.omit({ name: true })),
})
const Answer = z.object({
  kind: z.enum(["question", "draft", "cannot"]),
  message: z.string(),
  // check() reads it with validateDefinition. Here is only what the model is told to write
  draft: z.unknown().meta({ ...jsonOf(Draft), type: ["object", "null"] }),
})
const SCHEMA = jsonOf(Answer)

const say = (message: string): ChatReply => ({
  message,
  draft: null,
  explanation: [],
})
const GIVE_UP =
  "I could not turn that into a rule I can check. Please say it again in other words, one condition at a time."

export async function chat(
  model: Model,
  messages: ChatMessage[],
  current?: WorkflowDefinition,
  /** Other workflows of the owner, which an action may start. */
  workflows: Named[] = [],
  /** YYYY-MM-DD where the person is. */
  today = new Date().toISOString().slice(0, 10)
): Promise<ChatReply> {
  const prompt = [
    CHAT,
    `Today is ${today}.`,
    `WORKFLOWS THAT EXIST, as JSON:\n${JSON.stringify(workflows.slice(0, MAX_NAMED).map(({ id, name }) => ({ id, name })))}`,
    current &&
      `The person is changing this workflow. Keep everything they did not ask to change and give the whole definition:\n${JSON.stringify(current)}`,
    `${writeTalk(messages)}\n\nAnswer the last message with the JSON only.`,
  ]
    .filter(Boolean)
    .join("\n\n")

  let repair = ""
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, finish } = await model.complete({
      prompt: prompt + repair,
      images: [],
      schema: SCHEMA,
      maxTokens: 4096,
      tag: "chat",
    })
    const checked: Checked =
      finish === "stop"
        ? check(parseJson(text), { messages, current, workflows })
        : {
            errors: [
              "The answer was too long and was cut off. Make it shorter.",
            ],
          }
    if ("reply" in checked) return checked.reply
    repair = `\n\nYour last answer was:\n${text}\n\nIt cannot be used:\n${checked.errors.map((e) => `- ${e}`).join("\n")}\nCorrect this and answer again with the whole JSON. If the rule itself is unclear, ask one question instead.`
  }
  return say(GIVE_UP)
}

function check(answer: unknown, talk: Talk): Checked {
  const { kind, message, draft } = (answer ?? {}) as Partial<
    z.infer<typeof Answer>
  >
  const words = typeof message === "string" ? message.trim() : ""
  if (kind === "cannot") return { reply: say(cannot(words)) }
  if (kind === "question")
    return words
      ? { reply: say(words) }
      : { errors: ["The question in message is empty."] }
  if (kind !== "draft")
    return {
      errors: [
        'The answer must be JSON with kind "question", "draft" or "cannot".',
      ],
    }

  const result = validateDefinition(draft)
  if (!result.ok) return { errors: result.errors }
  const { definition } = result
  const errors = draftErrors(definition, talk)
  if (errors.length) return { errors }
  return {
    reply: {
      message: words || "Here is the rule. Please check it.",
      draft: definition,
      explanation: explain(definition),
    },
  }
}

/** What a draft of the AI may not do, beyond its shape. */
export const draftErrors = (def: WorkflowDefinition, talk: Talk) => [
  ...inventedTargets(def, talk),
  ...signedDiscounts(def),
]

/** A limit taken from a paper would fit that paper and no other. The person has to say it. */
export function copiedNumbers(
  def: WorkflowDefinition,
  examples: Example[],
  { messages, current }: Pick<Talk, "messages" | "current">
) {
  const typed = [
    ...messages.filter((m) => m.role === "user").map((m) => m.content),
    // The rule on screen is the person's own already
    current?.sentence ?? "",
    ruleNumbers(current?.formula).join("; "),
  ]
  return borrowedNumbers(def, examples, typed).map(
    (n) =>
      `The number ${n} was read from a paper, and the person never typed it. Do not put it in the rule: compare amounts of the paper with each other, or ask the person for the limit.`
  )
}

/** So that no new rule adds a discount back because it is printed with a minus. */
function signedDiscounts(def: WorkflowDefinition) {
  return bareDiscounts(def).map(
    (name) =>
      `The field ${name} is a discount: give it type "money" and use it only inside {"taken_off":...}, or in "present" and "missing". Never {"sum":...} of discounts alone: write {"taken_off":{"sum":...}}.`
  )
}

function cannot(what: string) {
  if (/can(no|')t check this yet/i.test(what)) return what
  return `I can't check this yet. ${what}`.trim()
}

/** Papers may be sent only to an address that the person typed, or to a workflow that they named. */
function inventedTargets(
  def: WorkflowDefinition,
  { messages, current, workflows }: Talk
) {
  const before = (current?.actions ?? []).map((a) => a.target)
  const said = messages.filter((m) => m.role === "user").map((m) => m.content)
  const typed = [...said, ...before].join("\n")
  const wasNamed = (id: string) =>
    before.includes(id) ||
    workflows.some((w) => w.id === id && wholePhrase(w.name).test(typed))
  // The whole address, not a part of a longer one
  const wasTyped = (target: string) =>
    new RegExp(
      `(?<![\\w.+%@-])${addressPattern(target)}(?![\\w@%-]|[./?#:=&][\\w%?#=&])`,
      "i"
    ).test(typed)
  return def.actions.flatMap(({ type, target }) => {
    if (type === "workflow")
      return wasNamed(target)
        ? []
        : [
            `The person never named the workflow ${target}, or it does not exist. Leave the action out, or ask which workflow they mean.`,
          ]
    return wasTyped(target)
      ? []
      : [
          `The person never gave the address ${target}. Leave the action out, or ask for the address.`,
        ]
  })
}
