/** What the app understood from the sentence: shown while writing a rule and on the workflow page. */
import { useState } from "react"
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  FileTextIcon,
} from "lucide-react"
import type { WorkedExample, WorkflowDefinition } from "@shared/types"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { VerdictBadge } from "@/components/verdict"
import { typeLabel } from "@/lib/format"

export function RuleLines({ lines }: { lines: string[] }) {
  return (
    <ol className="grid gap-2.5">
      {lines.map((line, i) => (
        <li key={line} className="grid grid-cols-[1.5rem_1fr] text-sm/6">
          <span className="text-faint tabular-nums" aria-hidden>
            {i + 1}
          </span>
          <span className="max-w-[64ch]">{line}</span>
        </li>
      ))}
    </ol>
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

export function CopyButton({
  text,
  label = "Copy",
}: {
  text: string
  label?: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1600)
      }}
    >
      {copied ? (
        <CheckIcon data-icon="inline-start" />
      ) : (
        <CopyIcon data-icon="inline-start" />
      )}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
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
