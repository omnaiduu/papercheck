/** The JSON schema that goes to the model with every chat. A change here changes what the model writes, so it must be on purpose. */
import { expect, it } from "vitest"
import { chat } from "../../worker/chat"
import { scripted } from "./helpers"

const text = { type: "string" }
const oneOf = (...values: string[]) => ({ type: "string", enum: values })
const object = (
  properties: Record<string, unknown>,
  required = Object.keys(properties)
) => ({ type: "object", properties, required, additionalProperties: false })
const listOf = (items: unknown) => ({ type: "array", items })
const types = ["text", "number", "money", "date", "boolean"]

const SENT = object({
  kind: oneOf("question", "draft", "cannot"),
  message: text,
  draft: {
    ...object({
      name: text,
      sentence: text,
      documents: listOf(object({ key: text, label: text, description: text })),
      fields: listOf(
        object(
          {
            name: text,
            type: oneOf(...types, "table"),
            description: text,
            itemColumn: text,
            columns: listOf(
              object({ name: text, type: oneOf(...types), description: text })
            ),
          },
          ["name", "type", "description"]
        )
      ),
      formula: { type: "object", additionalProperties: true },
      actions: listOf(
        object(
          {
            id: text,
            when: listOf(oneOf("pass", "problem", "not_sure")),
            type: oneOf("email", "webhook", "workflow"),
            target: text,
            subject: text,
            body: text,
          },
          ["id", "when", "type", "target"]
        )
      ),
    }),
    type: ["object", "null"],
  },
})

it("sends the model exactly this schema, in this order", async () => {
  const model = scripted({
    chat: () => ({ kind: "question", message: "Which paper?", draft: null }),
  })
  await chat(model, [{ role: "user", content: "Check my forms" }])
  // As text, because the order of the keys is the order in which the model writes
  expect(JSON.stringify(model.calls[0].schema, null, 1)).toBe(
    JSON.stringify(SENT, null, 1)
  )
})
