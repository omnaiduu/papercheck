/** Turns a person's sentence into a workflow, or asks one question. Code checks every draft and writes the explanation. */
import { examples, explain } from "../shared/explain"
import type {
  ChatMessage,
  ChatReply,
  WorkflowDefinition,
} from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { addressPattern, wholePhrase } from "./db"
import {
  listOf,
  object,
  oneOf,
  parseJson,
  TEXT,
  type JsonSchema,
  type Model,
} from "./model"
import { CHAT, writeTalk } from "./prompts"

type Answer = {
  kind: "question" | "draft" | "cannot"
  message: string
  draft: unknown
}
type Named = { id: string; name: string }
/** Enough for one owner, and short enough for the model. */
const MAX_NAMED = 100
/** What the answer is checked against. */
type Talk = {
  messages: ChatMessage[]
  current?: WorkflowDefinition
  workflows: Named[]
}
type Checked = { reply: ChatReply } | { errors: string[] }

const FIELD_TYPE = oneOf("text", "number", "money", "date", "boolean")
const some = (required: string[], properties: Record<string, JsonSchema>) => ({
  ...object(properties),
  required,
})
const SCHEMA = object({
  kind: oneOf("question", "draft", "cannot"),
  message: TEXT,
  draft: {
    ...object({
      name: TEXT,
      sentence: TEXT,
      documents: listOf(object({ key: TEXT, label: TEXT, description: TEXT })),
      fields: listOf(
        some(["name", "type", "description"], {
          name: TEXT,
          type: oneOf("text", "number", "money", "date", "boolean", "table"),
          description: TEXT,
          itemColumn: TEXT,
          columns: listOf(
            object({ name: TEXT, type: FIELD_TYPE, description: TEXT })
          ),
        })
      ),
      // Operations sit inside each other to any depth. validateDefinition checks them.
      formula: { type: "object", additionalProperties: true },
      actions: listOf(
        some(["id", "when", "type", "target"], {
          id: TEXT,
          when: listOf(oneOf("pass", "problem", "not_sure")),
          type: oneOf("email", "webhook", "workflow"),
          target: TEXT,
          subject: TEXT,
          body: TEXT,
        })
      ),
    }),
    type: ["object", "null"],
  },
})

const say = (message: string): ChatReply => ({
  message,
  draft: null,
  explanation: [],
  examples: [],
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
  const { kind, message, draft } = (answer ?? {}) as Partial<Answer>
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
  const errors = inventedTargets(definition, talk)
  if (errors.length) return { errors }
  return {
    reply: {
      message: words || "Here is the rule. Please check it.",
      draft: definition,
      explanation: explain(definition),
      examples: examples(definition),
    },
  }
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
