/** Turns a person's sentence into a workflow, or asks one question. Code checks every draft and writes the explanation. */
import { examples, explain } from "../shared/explain"
import type {
  ChatMessage,
  ChatReply,
  WorkflowDefinition,
} from "../shared/types"
import { validateDefinition } from "../shared/validate"
import { addressPattern } from "./db"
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
          type: oneOf("email", "webhook"),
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
  current?: WorkflowDefinition
): Promise<ChatReply> {
  const prompt = [
    CHAT,
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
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
        ? check(parseJson(text), messages, current)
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

function check(
  answer: unknown,
  messages: ChatMessage[],
  current?: WorkflowDefinition
): Checked {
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
  const errors = inventedTargets(definition, messages, current)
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

/** Papers may be sent only to an address that the person typed. */
function inventedTargets(
  def: WorkflowDefinition,
  messages: ChatMessage[],
  current?: WorkflowDefinition
) {
  const typed = [
    ...messages.filter((m) => m.role === "user").map((m) => m.content),
    ...(current?.actions ?? []).map((a) => a.target),
  ].join("\n")
  // The whole address, not a part of a longer one
  const wasTyped = (target: string) =>
    new RegExp(
      `(?<![\\w.+%@-])${addressPattern(target)}(?![\\w@%-]|[./?#:=&][\\w%?#=&])`,
      "i"
    ).test(typed)
  return def.actions
    .filter((a) => !wasTyped(a.target))
    .map(
      (a) =>
        `The person never gave the address ${a.target}. Leave the action out, or ask for the address.`
    )
}
