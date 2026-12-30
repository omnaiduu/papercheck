/**
 * What the AI did, drawn inside the conversation: one card for each tool, from the typed tool parts of the
 * AI SDK. Verdicts are only ever those that code put into a tool output.
 */
import { useState } from "react"
import {
  CheckIcon,
  CircleAlertIcon,
  ClipboardCheckIcon,
  ListChecksIcon,
} from "lucide-react"
import type { PaperResult, Tried } from "@shared/chat-types"
import { examples } from "@shared/explain"
import type { Action, TestCase, WorkflowDefinition } from "@shared/types"
import { ActionsEditor } from "@/components/actions-editor"
import { PaperPicture } from "@/components/builder-papers"
import { Documents, Examples, Formula, RuleLines } from "@/components/rule"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { VerdictBadge } from "@/components/verdict"

const card = "w-full rounded-xl border bg-card p-4"

/** A quiet line for what the AI does or did. */
export function Doing({
  busy,
  problem,
  children,
}: {
  busy?: boolean
  problem?: boolean
  children: React.ReactNode
}) {
  return (
    <Marker role={busy ? "status" : undefined} className="text-xs">
      <MarkerIcon>
        {busy ? <Spinner /> : problem ? <CircleAlertIcon /> : <CheckIcon />}
      </MarkerIcon>
      <MarkerContent>{children}</MarkerContent>
    </Marker>
  )
}

/** What may be changed by hand in the newest rule. */
export interface Editing {
  demo: boolean
  workflowId?: string
  name: (name: string) => void
  actions: (actions: Action[]) => void
}

export function RuleCard({
  definition,
  explanation,
  note,
  edit,
  earlier,
}: {
  definition: WorkflowDefinition
  explanation: string[]
  note?: string
  /** Left out on a rule that was replaced, and while the AI works. */
  edit?: Editing
  earlier: boolean
}) {
  const details = (
    <Details definition={definition} edit={edit} label="Details" />
  )
  if (earlier)
    return (
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>An earlier rule, replaced below</span>
        {details}
      </div>
    )
  return (
    <section aria-label="The rule" className={card}>
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <ListChecksIcon className="size-3.5" aria-hidden />
        The rule
      </p>
      <h3 className="mt-1.5 mb-3 text-base font-semibold text-balance">
        {definition.name}
      </h3>
      <RuleLines lines={explanation} />
      {note && <p className="mt-3 text-xs text-muted-foreground">{note}</p>}
      <div className="mt-3 flex justify-end">{details}</div>
    </section>
  )
}

function Details({
  definition,
  edit,
  label,
}: {
  definition: WorkflowDefinition
  edit?: Editing
  label: string
}) {
  // Kept here while typed, so that an empty box stays empty
  const [name, setName] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  return (
    <Sheet
      open={open}
      onOpenChange={(to) => {
        setOpen(to)
        setName(null)
      }}
    >
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm">
          {label}
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{definition.name}</SheetTitle>
          <SheetDescription>{definition.sentence}</SheetDescription>
        </SheetHeader>
        {open && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-8 px-4 pb-8">
            {edit && (
              <div>
                <Label htmlFor="workflow-name" className="mb-1.5">
                  Name
                </Label>
                <Input
                  id="workflow-name"
                  value={name ?? definition.name}
                  onChange={(e) => {
                    setName(e.target.value)
                    edit.name(e.target.value)
                  }}
                />
              </div>
            )}
            <Part
              title="How it would answer"
              hint="Made-up examples. Do you agree with these answers?"
            >
              <Examples examples={examples(definition)} />
            </Part>
            <Part title="Papers and values it reads">
              <Documents definition={definition} />
            </Part>
            {edit && (
              <Part
                title="What happens next"
                hint={
                  edit.demo
                    ? "Optional. Start another workflow when an answer is ready."
                    : "Optional. Send an email, call a webhook or start another workflow when an answer is ready."
                }
              >
                <ActionsEditor
                  demo={edit.demo}
                  workflowId={edit.workflowId}
                  actions={definition.actions}
                  onChange={edit.actions}
                />
              </Part>
            )}
            <Formula definition={definition} />
            {edit && (
              <p className="text-sm text-muted-foreground">
                To keep a change made here, ask in the chat to save.
              </p>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Part({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h3 className="text-sm font-medium">{title}</h3>
      {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export function ResultsCard({
  results,
  passing,
  papers,
  pictures,
}: {
  results: PaperResult[]
  /** Numbers of the papers that the person called a problem and that pass. */
  passing: Tried["passing"]
  papers: TestCase[]
  pictures: Record<string, string>
}) {
  const count = results.length
  return (
    <section aria-label="Results on your papers" className={card}>
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <ClipboardCheckIcon className="size-3.5" aria-hidden />
        Tried by code on {count === 1 ? "your paper" : `your ${count} papers`}
      </p>
      <ul className="mt-2 divide-y">
        {results.map((result) => {
          const test = papers.find((t) => t.id === result.paperId)
          const name = test?.name ?? `Paper ${result.number} (removed)`
          return (
            <li key={result.paperId} className="flex gap-3 py-2.5 last:pb-0">
              {test ? (
                <PaperPicture
                  test={test}
                  picture={pictures[test.id]}
                  className="h-14 w-11 shrink-0 border bg-muted"
                />
              ) : (
                <span className="h-14 w-11 shrink-0 rounded-lg border bg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="min-w-0 truncate text-sm font-medium">
                    {result.number}. {name}
                  </h4>
                  <VerdictBadge verdict={result.verdict} />
                </div>
                <p className="mt-0.5 text-xs/5 text-muted-foreground">
                  {result.reason}
                </p>
                {passing.includes(result.number) && (
                  <p className="text-xs/5 font-medium text-problem">
                    Marked as a problem, and it passes.
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export type SaveState =
  | { is: "asking"; answer?: (approved: boolean) => void }
  | { is: "saving" }
  | { is: "saved"; run?: () => void; send: () => void; open: () => void }
  | { is: "not_saved"; why?: string[] }

export function SaveCard({
  name,
  actions = [],
  state,
}: {
  name: string
  /** What happens after an answer. Saved with the rule, so the card says it. */
  actions?: Action[]
  state: SaveState
}) {
  const then = actions.map((a) => a.name || a.target).join(", ")
  return (
    <div role="group" aria-label="Save this rule" className={card}>
      {state.is === "saved" ? (
        <>
          <p
            role="status"
            className="flex items-center gap-2 text-sm font-medium"
          >
            <CheckIcon className="size-4 text-pass" aria-hidden />
            Saved “{name}” and turned it on.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {state.run && (
              <Button size="sm" onClick={state.run}>
                Run it on these papers
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={state.send}>
              Send other papers
            </Button>
            <Button size="sm" variant="ghost" onClick={state.open}>
              Open the workflow
            </Button>
          </div>
        </>
      ) : state.is === "not_saved" ? (
        <>
          <p className="text-sm font-medium">Not saved.</p>
          {state.why?.map((line) => (
            <p key={line} className="mt-1 text-sm text-muted-foreground">
              {line}
            </p>
          ))}
        </>
      ) : (
        <>
          <p className="text-sm font-medium">Save “{name}”?</p>
          <p className="mt-0.5 text-xs/5 text-muted-foreground">
            Nothing is saved until you press Save. Then it is turned on.
          </p>
          {then && (
            <p className="mt-0.5 text-xs/5 text-muted-foreground">
              After an answer: {then}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            {state.is === "saving" ? (
              <Button size="sm" disabled>
                <Spinner />
                Saving
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  disabled={!state.answer}
                  onClick={() => state.answer?.(true)}
                >
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!state.answer}
                  onClick={() => state.answer?.(false)}
                >
                  Not now
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** Short answers to tap, so that a person can go on without typing. */
export function Replies({
  replies,
  say,
}: {
  replies: string[]
  say: (text: string) => void
}) {
  return (
    <div
      role="group"
      aria-label="Quick replies"
      className="flex flex-wrap justify-end gap-2"
    >
      {replies.slice(0, 3).map((reply) => (
        <Button
          key={reply}
          variant="outline"
          size="sm"
          className="h-auto min-h-8 rounded-full py-1 text-left whitespace-normal"
          onClick={() => say(reply)}
        >
          {reply}
        </Button>
      ))}
    </div>
  )
}
