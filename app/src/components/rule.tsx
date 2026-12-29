/** What a rule means, in words: shown while writing it and on the workflow page. */
import { ChevronDownIcon, CircleHelpIcon, FileTextIcon } from "lucide-react"
import type { WorkedExample, WorkflowDefinition } from "@shared/types"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { VerdictBadge } from "@/components/verdict"
import { typeLabel } from "@/lib/format"

/**
 * The first line introduces the conditions and the last one is a note. A rule with one condition
 * has it in the first line, after a colon.
 */
export function ruleParts(lines: string[]) {
  const note = lines.at(-1)
  const [first = "", ...conditions] = lines.slice(0, -1)
  if (conditions.length) return { intro: first, conditions, note }
  const [intro, ...rest] = first.split(": ")
  const only = rest.join(": ")
  return only
    ? {
        intro: `${intro}.`,
        conditions: [only[0]!.toUpperCase() + only.slice(1)],
        note,
      }
    : { intro: null, conditions: [first], note }
}

export function RuleLines({ lines }: { lines: string[] }) {
  const { intro, conditions, note } = ruleParts(lines)
  return (
    <div className="text-sm/6">
      {intro && <p className="text-muted-foreground">{intro}</p>}
      <ol className="mt-2 divide-y border-y">
        {conditions.map((line, i) => (
          <li key={line} className="flex gap-3 py-2">
            {conditions.length > 1 && (
              <span
                className="w-3 shrink-0 text-faint tabular-nums"
                aria-hidden
              >
                {i + 1}
              </span>
            )}
            <span>{line}</span>
          </li>
        ))}
      </ol>
      {note && (
        <p className="mt-2.5 flex gap-2 text-xs/5 text-muted-foreground">
          <CircleHelpIcon
            className="mt-[3px] size-3.5 shrink-0 text-unsure"
            aria-hidden
          />
          {note}
        </p>
      )}
    </div>
  )
}

export function Examples({ examples }: { examples: WorkedExample[] }) {
  return (
    <ul className="divide-y rounded-lg border">
      {examples.map((e) => (
        <li
          key={e.description}
          className="flex items-start justify-between gap-4 px-3.5 py-3 text-sm/6"
        >
          <span>{e.description}</span>
          <VerdictBadge verdict={e.verdict} />
        </li>
      ))}
    </ul>
  )
}

export function Documents({ definition }: { definition: WorkflowDefinition }) {
  return (
    <ul className="grid gap-3">
      {definition.documents.map((doc) => {
        const fields = definition.fields.filter((f) =>
          f.name.startsWith(`${doc.key}.`)
        )
        return (
          <li key={doc.key} className="rounded-lg border">
            <div className="flex gap-3 border-b px-3.5 py-3">
              <FileTextIcon
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <div className="text-sm">
                <h4 className="font-medium">{doc.label}</h4>
                <p className="mt-0.5 text-muted-foreground">
                  {doc.description}
                </p>
              </div>
            </div>
            <ul className="grid gap-2 px-3.5 py-3 text-sm">
              {fields.map((f) => (
                <li
                  key={f.name}
                  className="flex items-baseline justify-between gap-4"
                >
                  <span>
                    {f.description}
                    {f.type === "table" && (
                      <span className="block text-xs text-muted-foreground">
                        Every row:{" "}
                        {f.columns
                          .map((c) => c.description.toLowerCase())
                          .join(", ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {f.type === "table" ? "List of items" : typeLabel[f.type]}
                  </span>
                </li>
              ))}
              {fields.length === 0 && (
                <li className="text-muted-foreground">
                  Only read as a whole, for the AI question.
                </li>
              )}
            </ul>
          </li>
        )
      })}
    </ul>
  )
}

export function Formula({ definition }: { definition: WorkflowDefinition }) {
  const text = JSON.stringify(definition.formula, null, 2)
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="group -ml-2 text-muted-foreground"
        >
          <ChevronDownIcon
            data-icon="inline-start"
            className="transition-transform group-data-[state=closed]:-rotate-90"
          />
          Show formula
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 rounded-lg border bg-background">
          <div className="flex items-center justify-between gap-2 border-b py-1.5 pr-1.5 pl-3 text-xs text-muted-foreground">
            The exact steps the code follows
            <CopyButton text={text} />
          </div>
          <pre
            tabIndex={0}
            className="max-h-96 overflow-auto p-3 font-mono text-xs/5"
          >
            {text}
          </pre>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
