/**
 * Holds whole conversations with the app's own loop, outside the Worker, with a simulated person, and writes each as
 * a file. The format of the scenarios and of those files: eval/conversation/FORMAT.md.
 *
 *   MODEL_URL=http://host:8000/v1 MODEL_KEY=... MODEL_NAME=Qwen/... node scripts/try-chat.mjs \
 *     --scenarios ../eval/conversation/scenarios.json --pages W/pages --out W/runs [--split dev] [--priority 1] [--only id]
 *
 * The address is any that speaks the OpenAI chat API with tool calls (vLLM, or Workers AI at
 * https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1). Without MODEL_URL the practice model answers, which
 * costs nothing and shows only that the script works. Without --scenarios three built-in conversations are held
 * about the sample papers. Real papers and a paid model are for the person who runs it to decide.
 */
import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { readUIMessageStream, wrapLanguageModel } from "ai"
import { runnerImport } from "vite"

const app = fileURLToPath(new URL("..", import.meta.url))
const load = async (path) =>
  (await runnerImport(join(app, path), { root: app, logLevel: "error" })).module
const { converse, confirmSave } = await load("worker/agent.ts")
const models = await load("worker/model.ts")
const { fakeChatModel } = await load("worker/fake-chat.ts")
const { fakeModel } = await load("worker/fake-model.ts")
const { neurons } = await load("worker/limits.ts")

const { values: args } = parseArgs({
  options: {
    scenarios: { type: "string" },
    pages: { type: "string", default: join(app, "public/samples") },
    out: { type: "string" },
    split: { type: "string" },
    priority: { type: "string" },
    only: { type: "string" },
    /** The person says yes to a check that is recommended with a reason. PLAN.md, "Two kinds of person". */
    agrees: { type: "boolean" },
  },
})
const { MODEL_URL, MODEL_KEY, MODEL_NAME } = process.env

const paper = (...files) => ({ name: files[0], files })
const BUILT_IN = [
  {
    id: "receipts",
    papers: [1, 2, 3].map((n) => paper(`receipt-${n}.png`)),
    person: {
      goal: "Check shop receipts before they are paid back.",
      knows: [
        "The total must be what the subtotal and the tax give.",
        "MEMBER SAVE on receipt 3 is a discount, and receipt 3 is right.",
      ],
      style: "Short and casual.",
      first_message: "I want to check these receipts.",
      max_turns: 6,
      practice: ["Yes, check that", "Yes, it is a discount", "Save it"],
    },
  },
  {
    id: "leave",
    papers: [paper("leave-signed.png"), paper("leave-over-balance.png")],
    person: {
      goal: "Check leave forms.",
      knows: [
        "Employee and manager must sign.",
        "Nobody may take more days than they have left, so the second form is wrong.",
      ],
      style: "Short.",
      first_message: "",
      max_turns: 6,
      practice: ["Yes, both", "Save it"],
    },
  },
  {
    id: "no-papers",
    papers: [],
    person: {
      goal: "Check delivery notes against orders, without showing papers yet.",
      knows: ["Nothing may arrive that was not ordered, and never more of it."],
      style: "Short.",
      first_message: "I want to check deliveries against what we ordered.",
      max_turns: 4,
      practice: ["yes", "Save it"],
    },
  },
]

// ---------------------------------------------------------------- the model at the other address
/** Stands where env.AI stands in the Worker, so that the requests are those that the app sends. */
const binding = {
  async run(_, input, { signal } = {}) {
    const answer = await fetch(`${MODEL_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(MODEL_KEY && { Authorization: `Bearer ${MODEL_KEY}` }),
      },
      body: JSON.stringify({ ...input, model: MODEL_NAME }),
      signal,
    })
    if (!answer.ok)
      throw new Error(`${answer.status} ${(await answer.text()).slice(0, 300)}`)
    return input.stream ? answer : answer.json()
  },
}
/** The reader hands the binding's answer on as it is, and the chat wants the response. */
const reading = {
  run: async (model, input, options) => {
    const got = await binding.run(model, input, options)
    return got instanceof Response ? got.json() : got
  },
}

let calls
const count = (kind, usage) =>
  calls.push({ kind, input: usage?.input ?? 0, output: usage?.output ?? 0 })
const chatModel = () =>
  wrapLanguageModel({
    model: MODEL_URL
      ? models.cloudflareChatModel(binding, "try-chat")
      : fakeChatModel,
    middleware: {
      specificationVersion: "v4",
      async wrapStream({ doStream }) {
        const got = await doStream()
        return {
          ...got,
          stream: got.stream.pipeThrough(
            new TransformStream({
              transform(part, out) {
                if (part.type === "finish")
                  count("chat", {
                    input: part.usage.inputTokens.total,
                    output: part.usage.outputTokens.total,
                  })
                out.enqueue(part)
              },
            })
          ),
        }
      },
    },
  })
const inner = MODEL_URL ? models.cloudflareModel(reading) : fakeModel
const reader = {
  async complete(request) {
    const answer = await inner.complete(request)
    count("read", answer.usage)
    return answer
  },
}

/** One turn of the simulated person. */
async function person(told, transcript, turn) {
  if (!MODEL_URL) return told.practice?.[turn - 1] ?? "DONE"
  const got = await binding.run("", {
    messages: [
      {
        role: "system",
        content: `You play a person who is setting up a check for their papers in a chat with an assistant. You are not the assistant.
Your goal: ${told.goal}
What you know, and nothing else:
${told.knows.map((k) => `- ${k}`).join("\n")}
How you write: ${told.style}
Answer the assistant's last message only. At most 20 words. Do not suggest checks, fields or improvements yourself.
If you are asked something that is not in what you know, say "you decide" or "not sure".
${args.agrees ? "If the assistant recommends a check and gives a reason, say yes to it.\n" : ""}When the rule does what you want, say "yes, save it". If there is nothing left to say, answer only DONE.`,
      },
      { role: "user", content: transcript },
    ],
    temperature: 0,
    max_tokens: 80,
    chat_template_kwargs: { enable_thinking: false },
  })
  count("person", {
    input: got.usage?.prompt_tokens,
    output: got.usage?.completion_tokens,
  })
  return got.choices[0].message.content?.trim() || "DONE"
}

// ---------------------------------------------------------------- what is shown
const textOf = (message) =>
  message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n")
/** The cards of a message in words, for the screen of this script and for the simulated person. */
function cards(message) {
  return message.parts.flatMap((p) => {
    if (!p.type.startsWith("tool-")) return []
    const name = p.type.slice(5)
    const out = p.output
    if (name === "suggest_replies")
      return [`Quick answers offered: ${out?.replies.join(" | ")}`]
    if (out?.errors) return []
    return [
      ...(out?.explanation ? [`Rule shown: ${out.explanation.join(" ")}`] : []),
      ...(out?.results ?? []).map(
        (r) => `Paper ${r.number}: ${r.verdict}. ${r.reason}`
      ),
      ...(name === "save_rule" ? ["A card asks to save the rule."] : []),
    ]
  })
}
const show = (message) => {
  console.log(`AI: ${textOf(message)}`)
  for (const p of message.parts.filter((p) => p.type.startsWith("tool-")))
    console.log(
      `  [${p.type.slice(5)} ${p.state}] ${JSON.stringify(p.input)?.slice(0, 200)}${p.output?.errors ? ` errors: ${p.output.errors.join(" ")}` : ""}${p.errorText ? ` error: ${p.errorText}` : ""}`
    )
  for (const line of cards(message)) console.log(`    ${line}`)
}

// ---------------------------------------------------------------- one conversation
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" }
async function hold(scenario) {
  calls = []
  const memory = new Map()
  const files = new Map()
  const papers = scenario.papers.map((p, i) => ({
    id: `paper-${i + 1}`,
    number: i + 1,
    mark: null,
    files: p.files.map((file) => {
      const id = `file-${files.size + 1}`
      files.set(id, file)
      return { id, name: p.name, pages: 1 }
    }),
  }))
  const desk = {
    papers,
    async image(id) {
      const file = files.get(id)
      return {
        mime: MIME[file.split(".").pop().toLowerCase()],
        bytes: new Uint8Array(await readFile(join(args.pages, file))),
      }
    },
    memory: (p) => memory.get(p.id) ?? memory.set(p.id, {}).get(p.id),
    keep: async () => {},
    async join(first, others) {
      for (const p of others)
        memory.set(first.id, { ...memory.get(first.id), ...memory.get(p.id) })
    },
  }
  const messages = []
  const transcript = []
  let held, current
  let saved = null
  let error = null
  let ruleSeen = false
  const failed = []
  const onError = (e) => {
    failed.push(e?.message ?? String(e))
    return "The turn failed."
  }
  async function answerOf(stream, last) {
    let message = last && structuredClone(last)
    for await (const m of readUIMessageStream({ stream, message, onError }))
      message = m
    return message
  }
  let words = scenario.person.first_message
  const today = new Date().toISOString().slice(0, 10)
  try {
    for (let turn = 1; turn <= scenario.person.max_turns; turn++) {
      console.log(`\nPERSON: ${words}`)
      messages.push({
        id: `u${turn}`,
        role: "user",
        parts: [{ type: "text", text: words }],
      })
      transcript.push(`Person: ${words}`)
      const stream = await converse({
        model: chatModel(),
        reader,
        desk,
        messages: messages.map((m) => ({ role: m.role, content: textOf(m) })),
        current,
        added: turn === 1 ? papers.map((p) => p.number) : [],
        leftOut: 0,
        others: [],
        guest: true,
        today,
        secret: "try-chat",
        mark: async () => {},
        hold: async (_, definition) => {
          held = definition
        },
        onError,
      })
      let message = await answerOf(stream)
      if (!message || failed.length) throw new Error(failed.join(" "))
      messages.push(message)
      show(message)
      transcript.push(
        `Assistant: ${textOf(message)}`,
        ...cards(message).map((c) => `  ${c}`)
      )
      for (const p of message.parts)
        if (p.output?.definition) current = p.output.definition

      const card = message.parts.find(
        (p) => p.type === "tool-save_rule" && p.state === "approval-requested"
      )
      if (card) {
        const approved = ruleSeen && !/^\s*no\b|do not save|don't/i.test(words)
        console.log(`  (the card is ${approved ? "approved" : "denied"})`)
        card.state = "approval-responded"
        card.approval = { ...card.approval, approved }
        if (approved) {
          const done = await confirmSave(
            {
              toolCallId: card.toolCallId,
              approvalId: card.approval.id,
              signature: card.approval.signature,
              input: card.input,
              approved,
            },
            {
              secret: "try-chat",
              onError,
              save: async (name) => {
                saved = { ...held, name }
                return { workflowId: scenario.id, name }
              },
            }
          )
          message = await answerOf(done, message)
          messages[messages.length - 1] = message
          break
        }
        card.state = "output-denied"
      }
      ruleSeen ||= message.parts.some((p) => p.output?.definition)
      if (turn === scenario.person.max_turns) break
      words = await person(scenario.person, transcript.join("\n"), turn)
      if (/^done\W*$/i.test(words)) break
    }
  } catch (caught) {
    error = caught.message
    console.log(`STOPPED: ${error}`)
  }
  const used = (kind) => calls.filter((c) => c.kind === kind)
  const total = (list) =>
    list.reduce((n, c) => n + neurons({ input: c.input, output: c.output }), 0)
  console.log(
    `\n${scenario.id}: ${saved ? "saved" : "not saved"}. Model calls: chat ${used("chat").length}, read ${used("read").length}, person ${used("person").length}. Neurons of the app (without the person): ${Math.round(total([...used("chat"), ...used("read")]))}`
  )
  return { messages, saved, calls, error }
}

const all = args.scenarios
  ? JSON.parse(await readFile(args.scenarios, "utf8"))
  : BUILT_IN
const chosen = all.filter(
  (s) =>
    (!args.split || s.split === args.split) &&
    (!args.priority || s.priority <= Number(args.priority)) &&
    (!args.only || s.id === args.only)
)
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: app })
  .toString()
  .trim()
if (args.out) await mkdir(args.out, { recursive: true })
for (const scenario of chosen) {
  console.log(`\n=== ${scenario.id} ===`)
  const run = await hold(scenario)
  if (args.out)
    await writeFile(
      join(args.out, `${scenario.id}.json`),
      JSON.stringify({ id: scenario.id, commit, ...run }, null, 2)
    )
}
