/**
 * What the example papers say about the rule, all worked out here by code: every paper at every change,
 * the checks that would make the rule safer, and the sums that almost fit.
 */
import { useRef, useState } from "react"
import { ChevronDownIcon, PlusIcon, TriangleAlertIcon } from "lucide-react"
import {
  nearMisses,
  suggestChecks,
  tryBroken,
  tryRule,
  type BrokenCopy,
  type NearMiss,
  type Suggestion,
} from "@shared/helper"
import type { AmountKind, Example } from "@shared/helper-types"
import type { WorkflowDefinition } from "@shared/types"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemFooter,
} from "@/components/ui/item"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { VerdictBadge } from "@/components/verdict"
import { list } from "@shared/derive"
import { cn } from "@/lib/utils"

const MARKED = { pass: "Fine", problem: "Problem", not_sure: "Not said" }

export function Results({
  definition,
  before,
  examples,
  loosened,
  unread,
  onAdd,
  onUndo,
  onMarkFine,
  onSetKind,
}: {
  definition: WorkflowDefinition
  /** The rule before the last change. */
  before?: WorkflowDefinition
  /** Every one of them marked. */
  examples: Example[]
  /** Papers marked "problem" that pass now and did not before. */
  loosened: string[]
  /** The rule reads something that was not read on these papers. */
  unread: boolean
  onAdd: (suggestion: Suggestion) => void
  onUndo: () => void
  onMarkFine: (testId: string) => void
  onSetKind: (field: string, kind: AmountKind) => void
}) {
  const [skipped, setSkipped] = useState<string[]>([])
  const [asked, setAsked] = useState<string | null>(null)
  // A card or an alert goes away when it is answered: the keyboard stays in this part of the page
  const title = useRef<HTMLHeadingElement>(null)
  const then = (act: () => void) => {
    title.current?.focus({ preventScroll: true })
    act()
  }
  const now = tryRule(definition, examples)
  const old = before && tryRule(before, examples)
  const nameOf = (testId: string) =>
    examples.find((x) => x.testId === testId)?.name ?? ""
  const names = (ids: string[]) => list(ids.map(nameOf))
  const skip = (id: string) => then(() => setSkipped((s) => [...s, id]))
  // Not while the papers lack something: every answer would rest on half of them
  const suggestions = unread
    ? []
    : suggestChecks(definition, examples).filter((s) => !skipped.includes(s.id))
  const misses = unread
    ? []
    : nearMisses(definition, examples).filter((m) => !skipped.includes(m.id))

  return (
    <section aria-labelledby="examples-title" className="grid gap-4">
      <div>
        <h3
          ref={title}
          id="examples-title"
          tabIndex={-1}
          className="scroll-mt-16 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Your example papers
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Tried again at every change. Other papers can still differ.
        </p>
      </div>

      {unread && (
        <p role="status" className="text-sm text-unsure">
          The rule now reads something new. Press “Find safer checks” to read it
          on your papers.
        </p>
      )}

      {loosened.map((testId) => (
        <Alert
          key={testId}
          className="border-problem/40 bg-problem/10"
          role="alert"
        >
          <TriangleAlertIcon className="text-problem" />
          <AlertDescription className="text-foreground">
            <p>
              {nameOf(testId)} is marked “Has a problem”, but the rule now
              passes it. It cannot be saved like this.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => then(onUndo)}>
                Undo the change
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAsked(testId)}
              >
                Change the mark
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ))}

      <div className="rounded-lg border">
        <Table aria-label="Your examples">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-3">Paper</TableHead>
              <TableHead>Marked</TableHead>
              {old && <TableHead>Before</TableHead>}
              <TableHead>{old ? "Now" : "The rule says"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {now.map((tried, i) => {
              const red = loosened.includes(tried.testId)
              return (
                <TableRow
                  key={tried.testId}
                  data-test={tried.testId}
                  data-loosened={red || undefined}
                  className={cn(red && "bg-problem/10 hover:bg-problem/15")}
                >
                  <th
                    scope="row"
                    className="max-w-28 truncate py-2 pl-3 text-left font-medium sm:max-w-48"
                    title={nameOf(tried.testId)}
                  >
                    {nameOf(tried.testId)}
                  </th>
                  <TableCell className="text-muted-foreground">
                    {MARKED[tried.expected]}
                  </TableCell>
                  {old && (
                    <TableCell>
                      <VerdictBadge verdict={old[i]!.verdict} />
                    </TableCell>
                  )}
                  <TableCell>
                    <VerdictBadge verdict={tried.verdict} />
                    {!tried.agrees && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Not as marked
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {(suggestions.length > 0 || misses.length > 0) && (
        <div className="grid gap-2">
          <h3 className="text-sm font-medium">Checks you could add</h3>
          <ul className="grid gap-2">
            {misses.map((miss) => (
              <li key={miss.id}>
                <Miss
                  miss={miss}
                  examples={examples}
                  answer={(field, kind) => then(() => onSetKind(field, kind))}
                  skip={() => skip(miss.id)}
                  names={names}
                />
              </li>
            ))}
            {suggestions.map((s) => (
              <li key={s.id}>
                <Offer
                  suggestion={s}
                  broken={tryBroken(definition, s.definition, examples)}
                  names={names}
                  nameOf={nameOf}
                  add={() => then(() => onAdd(s))}
                  skip={() => skip(s.id)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      {!unread &&
        !suggestions.length &&
        !misses.length &&
        examples.some((x) => x.extras.length) && (
          <p className="text-sm text-muted-foreground">
            No other check fits your fine papers.
          </p>
        )}

      <AlertDialog
        open={asked !== null}
        onOpenChange={(open) => !open && setAsked(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Mark {asked && nameOf(asked)} as Fine?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Only if the paper really is right. A rule that passes it then
              counts as right.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the mark</AlertDialogCancel>
            <AlertDialogAction onClick={() => asked && onMarkFine(asked)}>
              Mark as Fine
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function Offer({
  suggestion: { sentence, fits, misfits },
  broken,
  names,
  nameOf,
  add,
  skip,
}: {
  suggestion: Suggestion
  broken: BrokenCopy[]
  names: (ids: string[]) => string
  nameOf: (id: string) => string
  add: () => void
  skip: () => void
}) {
  const stops = broken.filter((b) => b.after !== "pass").length
  const alone = broken.filter((b) => b.before !== "pass").length
  return (
    <Item variant="outline" className="items-start">
      <ItemContent className="min-w-0 basis-full">
        <h4 className="text-sm leading-snug font-medium text-pretty">
          {sentence}
        </h4>
        <p className="text-sm text-muted-foreground">
          Adds up on {names(fits)}.
          {misfits.length > 0 && ` Not on ${names(misfits)}.`}
        </p>
        {broken.length > 0 && (
          <p className="text-sm">
            Stops {stops} of {broken.length} wrong copies; your rule alone stops{" "}
            {alone}.
          </p>
        )}
      </ItemContent>
      <ItemFooter className="flex-wrap">
        {broken.length > 0 ? (
          <Collapsible className="min-w-0 basis-full">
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
                See the wrong copies
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <p className="pt-1 text-xs text-muted-foreground">
                Copies of your papers, made wrong on purpose.
              </p>
              <ul className="mt-1.5 grid gap-1.5 text-xs/5">
                {broken.map((b) => (
                  <li
                    key={`${b.testId} ${b.what}`}
                    className="flex justify-between gap-3"
                  >
                    <span className="min-w-0 wrap-break-word">
                      {nameOf(b.testId)}: {b.what}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {b.after === "pass" ? "Still passes" : "Stopped"}
                    </span>
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        ) : null}
        <ItemActions className="ml-auto">
          <Button size="sm" variant="ghost" onClick={skip}>
            Skip
          </Button>
          <Button size="sm" onClick={add}>
            <PlusIcon data-icon="inline-start" />
            Add
          </Button>
        </ItemActions>
      </ItemFooter>
    </Item>
  )
}

/** A sum that fits some papers, and on a fine one does not come out. */
function Miss({
  miss,
  examples,
  names,
  answer,
  skip,
}: {
  miss: NearMiss
  examples: Example[]
  names: (ids: string[]) => string
  answer: (field: string, kind: AmountKind) => void
  skip: () => void
}) {
  return (
    <Item variant="outline">
      <ItemContent className="min-w-0 basis-full gap-2">
        <h4 className="text-sm leading-snug font-medium text-pretty">
          {miss.sentence}?
        </h4>
        <p className="text-sm text-muted-foreground">
          It adds up on {names(miss.fits)}.
        </p>
        {miss.misses.map(({ testId, difference, candidates }) => {
          const paper = examples.find((x) => x.testId === testId)
          // A sum that is too high has something to take off, one that is too low something to add
          const off = difference > 0
          return (
            <div key={testId}>
              <p className="text-sm text-pretty">
                On {paper?.name} it comes out{" "}
                {Math.abs(difference).toLocaleString("en")} too{" "}
                {off ? "high" : "low"}.{" "}
                {candidates.length
                  ? `Is ${candidates.length > 1 ? "one of these" : "this"} ${off ? "taken off" : "added on"} there?`
                  : "If something explains that, say so in the chat."}
              </p>
              {candidates.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {candidates.map((field) => (
                    <Button
                      key={field}
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-7 py-1 whitespace-normal"
                      onClick={() =>
                        answer(field, off ? "discount" : "service")
                      }
                    >
                      {paper?.extras.find((e) => e.field.name === field)?.label}{" "}
                      is {off ? "taken off" : "added on"}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </ItemContent>
      <ItemActions className="ml-auto">
        <Button size="sm" variant="ghost" onClick={skip}>
          Skip
        </Button>
      </ItemActions>
    </Item>
  )
}
