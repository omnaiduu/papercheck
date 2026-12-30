/**
 * Stands in for the model of the conversation when MODEL is "fake": a script that calls the real tools, so that the
 * verdicts are those of the engine. It follows the sample receipts and the leave form, and the sample rules in words.
 */
import samples from "../seed/samples.json"
import { sha256 } from "./auth"
import { closeness } from "./fake-model"
import type { ChatModel } from "./model"
import { SAMPLES } from "./samples"

type Prompt = Parameters<ChatModel["doStream"]>[0]["prompt"]
type Call = { tool: string; input: unknown }
type Move = { words?: string; calls?: Call[] }
type Result = { paper: number; verdict: string; reason: string }
interface State {
  papers: { paper: number }[]
  rule: { name: string; documents: { key: string }[]; formula: unknown } | null
  results: Result[] | null
}
interface Out {
  errors?: string[]
  results?: Result[]
  seen?: string
  now?: string | null
  paper?: number
}

const money = (name: string, description: string) => ({
  name: `receipt.${name}`,
  type: "money",
  description,
})
const sum = {
  eq: [
    { field: "receipt.total" },
    {
      add: [{ field: "receipt.subtotal" }, { field: "receipt.tax" }],
    },
  ],
}
const receipts = (discount: boolean) => ({
  name: "Receipt sums",
  sentence: discount
    ? "Subtotal plus tax, less a member discount if there is one, must give the total."
    : "Subtotal plus tax must give the total.",
  documents: [samples.receipts.definition.documents[0]],
  fields: [
    money("subtotal", "Subtotal"),
    money("tax", "Tax"),
    ...(discount ? [money("member_save", "Member discount")] : []),
    money("total", "Total to pay"),
  ],
  formula: discount
    ? {
        and: [
          {
            if: [
              { present: { field: "receipt.member_save" } },
              {
                eq: [
                  { field: "receipt.total" },
                  {
                    sub: [
                      {
                        add: [
                          { field: "receipt.subtotal" },
                          { field: "receipt.tax" },
                        ],
                      },
                      { taken_off: { field: "receipt.member_save" } },
                    ],
                  },
                ],
              },
            ],
          },
          { if: [{ missing: { field: "receipt.member_save" } }, sum] },
        ],
      }
    : sum,
  actions: [],
})
const leave = samples.workflows[0]!.definition

const call = (tool: string, input: unknown = {}): Call => ({ tool, input })
const replies = (...list: string[]) =>
  call("suggest_replies", { replies: list })

/** The words of the person, what the app said, and whether pictures came with them. */
async function lastTurn(prompt: Prompt) {
  const message = prompt.findLast((m) => m.role === "user")!
  const parts = typeof message.content === "string" ? [] : message.content
  const texts = parts.flatMap((p) => (p.type === "text" ? [p.text] : []))
  const state = JSON.parse(texts.at(-1)!.split("\n")[1]!) as State
  const files = await Promise.all(
    parts.flatMap((p) => {
      if (p.type !== "file") return []
      const data = (p.data as { data?: unknown }).data ?? p.data
      const bytes =
        typeof data === "string"
          ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          : (data as Uint8Array<ArrayBuffer>)
      return [sha256(bytes as never).then((hash) => SAMPLES.get(hash))]
    })
  )
  return { words: texts.at(-2) ?? "", state, files }
}
function familyOf(prompt: Prompt, state: State, files: (string | undefined)[]) {
  const said = JSON.stringify(prompt.filter((m) => m.role === "assistant"))
  const hint = `${files.join()} ${state.rule?.documents[0]?.key} ${said}`
  return /receipt/i.test(hint)
    ? "receipts"
    : /leave|\bform\b/i.test(hint)
      ? "leave"
      : null
}

async function answer(prompt: Prompt): Promise<Move> {
  const last = prompt.at(-1)!
  const { words, state, files } = await lastTurn(prompt)
  const family = familyOf(prompt, state, files)
  if (last.role === "tool") return afterTool(last.content, state)

  const has = (pattern: RegExp) => pattern.test(words)
  if (state.rule && has(/\b(save|that is all|that's all|done)\b/i))
    return {
      words: "Press save on the card if this is the rule you want.",
      calls: [call("save_rule", { name: state.rule.name })],
    }
  const marked =
    /(?:paper|receipt|form) (\d+)\b.*?\b(wrong|bad|problem|fine|good|ok)\b/i.exec(
      words
    )
  if (marked)
    return {
      calls: [
        call("note_paper", {
          paper: Number(marked[1]),
          is: /fine|good|ok/i.test(marked[2]!) ? "fine" : "problem",
          why: words,
        }),
      ],
    }
  const known = samples.workflows.find(
    (w) => closeness(words, w.definition.sentence) >= 0.6
  )
  if (known)
    return { calls: [call("propose_rule", { definition: known.definition })] }
  if (has(/\b(look|read)\b/i) && state.papers.length)
    return { calls: [call("look_again", { paper: 1, question: words })] }
  if (has(/\btry\b/i)) return { calls: [call("try_rule")] }

  const rule = JSON.stringify(state.rule?.formula ?? null)
  if (family === "receipts") {
    if (rule.includes("receipt.subtotal") && has(/discount|member|^yes/i))
      return {
        calls: [call("propose_rule", { definition: receipts(true) })],
      }
    if (has(/^(yes|sure|ok)|\b(add|sum|subtotal|tax)\b/i))
      return {
        calls: [call("propose_rule", { definition: receipts(false) })],
      }
    return {
      words:
        "These are receipts from a shop, each with a subtotal, a tax and a total. Should I check that subtotal plus tax gives the total?",
      calls: [replies("Yes, check that", "Check something else")],
    }
  }
  if (family === "leave") {
    if (has(/^(yes|sure|ok)|\b(sign|signature|balance)/i))
      return { calls: [call("propose_rule", { definition: leave })] }
    return {
      words:
        "This is a leave form with two signatures, the days asked for and the days left. Should both have signed, and the days be no more than what is left?",
      calls: [replies("Yes, both", "Check something else")],
    }
  }
  return {
    words: `${state.papers.length ? "I see your papers, but practice mode does not know them." : "Practice mode knows a few rules."} Which one do you want to try?\n${samples.workflows.map((w) => `- ${w.definition.sentence}`).join("\n")}`,
  }
}

function afterTool(content: unknown, state: State): Move {
  const results = content as { toolName: string; output: { value: Out } }[]
  const { toolName, output } = results.at(-1)!
  const out = output.value
  if (out.errors) return { words: `That did not work. ${out.errors[0]}` }
  if (toolName === "look_again") return { words: out.seen }
  if (toolName === "note_paper")
    return {
      words: `Noted.${out.now ? ` The rule answers ${out.now === "not_sure" ? "not sure" : out.now} for paper ${out.paper}. Tell me if it should change.` : ""}`,
    }
  if (!out.results?.length)
    return {
      words: "Here is the rule. Add papers and I will try it on them.",
    }
  const bad = out.results.filter((r) => r.verdict !== "pass")
  if (!bad.length)
    return {
      words:
        "All your papers pass now. Say save when the rule is right, or tell me what else to check.",
      calls: [replies("Save it", "Check something else")],
    }
  const { paper, reason } = bad[0]!
  if (paper === 3 && JSON.stringify(state).includes("receipt"))
    return {
      words:
        "Receipt 3 does not add up: it has a line MEMBER SAVE that is taken off. Is that a discount?",
      calls: [replies("Yes, it is a discount", "No, that is wrong")],
    }
  return { words: `Paper ${paper}: ${reason} Is that right?` }
}

let calls = 0
export const fakeChatModel: ChatModel = {
  specificationVersion: "v4",
  provider: "papercheck",
  modelId: "practice",
  supportedUrls: {},
  doGenerate: () => Promise.reject(new Error("the conversation streams")),
  async doStream({ prompt }) {
    const move = await answer(prompt)
    return {
      stream: new ReadableStream({
        start(out) {
          out.enqueue({ type: "stream-start", warnings: [] })
          if (move.words) {
            out.enqueue({ type: "text-start", id: "words" })
            for (const delta of move.words.split(/(?<= )/))
              out.enqueue({ type: "text-delta", id: "words", delta })
            out.enqueue({ type: "text-end", id: "words" })
          }
          for (const { tool, input } of move.calls ?? [])
            out.enqueue({
              type: "tool-call",
              toolCallId: `call_${Date.now()}_${++calls}`,
              toolName: tool,
              input: JSON.stringify(input),
            })
          out.enqueue({
            type: "finish",
            finishReason: {
              unified: move.calls ? "tool-calls" : "stop",
              raw: undefined,
            },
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
    }
  },
}
