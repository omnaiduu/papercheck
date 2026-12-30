/** Puts a failure into words. Code has already found its kind, and has words of its own when the model gives none. */
import { z } from "zod"
import { usesToday } from "../shared/day"
import { fieldsUsed } from "../shared/derive"
import { explain } from "../shared/explain"
import type { Explanation, FailureKind, RunDetail } from "../shared/types"
import { completeJson, type Model } from "./model"
import { PAPER_IS_DATA } from "./prompts"

const Words = z.object({ summary: z.string(), suggestion: z.string() })
type Words = z.infer<typeof Words> & Omit<Explanation, "kind">
export type ExplainedRun = Pick<
  RunDetail,
  "definition" | "readings" | "evaluation" | "error" | "today"
>

const PLAIN: Record<FailureKind, Words> = {
  none: {
    summary:
      "Nothing went wrong: the papers were read and the rule was applied.",
    suggestion: "",
  },
  reading: {
    summary: "A value was read differently from what the paper says.",
    suggestion: "Correct the value, or send a sharper picture.",
  },
  matching: {
    summary:
      "An item could not be matched with certainty to an item on another paper.",
    suggestion: "Compare the item names on the papers and decide yourself.",
  },
  rule: {
    summary:
      "The papers were read, but the rule did not give the expected answer.",
    suggestion:
      "Read the rule again and change it if it says something else than you mean.",
  },
  judgement: {
    summary: "The answer rests on an AI opinion about the wording of a paper.",
    suggestion: "Read that part of the paper and decide yourself.",
  },
  unreadable: {
    summary: "Something the rule needs could not be read.",
    suggestion: "Send a clearer picture that shows the whole page.",
  },
  missing_document: {
    summary: "A paper that the rule needs was not sent.",
    suggestion: "Send the papers again together with the missing one.",
  },
  system: {
    summary: "The check stopped because of a technical fault.",
    suggestion: "Run it again in a few minutes.",
  },
}

const BROKEN: Words = {
  summary: "The papers were read, and they do not follow the rule.",
  suggestion:
    "Check these values on the papers, and ask the sender about them if they are right.",
}

/** Never throws. */
export async function explainRun(
  model: Model,
  kind: FailureKind,
  run: ExplainedRun
): Promise<Explanation> {
  // The check itself went well, but the person still wants to know what is wrong with the papers
  const broken = kind === "none" && run.evaluation?.verdict === "problem"
  const plain = broken ? BROKEN : PLAIN[kind]
  const fine = kind === "none" && !broken
  const known =
    kind === "system" ? run.error : fine ? null : run.evaluation?.reason
  const own = {
    kind,
    summary: [plain.summary, known].filter(Boolean).join(" "),
    suggestion: plain.suggestion,
  }
  // Nothing on the papers can explain these two, and after a fault the model may be what is down
  if (fine || kind === "system") return own

  const words = await completeJson(model, {
    prompt: [
      "A program checked papers against a rule. Explain to the person, in plain and short words, what went wrong and what they can do about it.",
      `What went wrong, found by code: ${plain.summary}`,
      `Facts, as JSON:\n${JSON.stringify(facts(run))}`,
      "Use only these facts. Do not change the result, do not give one of your own, and do not guess at causes. 'summary' is one or two sentences and names the paper, value or item. 'suggestion' is one sentence that starts with a verb.",
      PAPER_IS_DATA,
    ].join("\n\n"),
    images: [],
    schema: Words,
    maxTokens: 512,
    tag: "explain",
  }).catch(() => null)
  if (!words?.summary.trim()) return own
  return {
    kind,
    summary: words.summary.trim(),
    suggestion: words.suggestion.trim() || own.suggestion,
  }
}

function facts({ definition, readings, evaluation, today }: ExplainedRun) {
  const label = (key: string) =>
    definition.documents.find((d) => d.key === key)?.label ?? key
  return {
    rule: explain(definition),
    today: usesToday(definition) ? today : undefined,
    result: evaluation?.verdict,
    findings: evaluation?.findings
      // Beside a problem, what passed is not what went wrong
      .filter((f) => evaluation.verdict !== "problem" || f.verdict !== "pass")
      .slice(0, 10)
      .map((f) => f.text),
    papers_not_sent: readings?.missingDocuments.map(label),
    values_in_doubt: fieldsUsed(definition).flatMap((f) => {
      if (f.type === "table") return readings?.tables[f.name]?.note ?? []
      const cell = readings?.cells[f.name]
      return cell && cell.status !== "found"
        ? `${f.description}: ${cell.status}`
        : []
    }),
  }
}
