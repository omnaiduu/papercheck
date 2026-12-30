import { useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import { ChevronDownIcon, Undo2Icon } from "lucide-react"
import { toast } from "sonner"
import { textOf } from "@shared/chat-text"
import { examples, explain } from "@shared/explain"
import { loosened, tryRule, type Suggestion } from "@shared/helper"
import type {
  Action,
  ChatUIMessage,
  Verdict,
  WorkedExample,
  Workflow,
  WorkflowDefinition,
} from "@shared/types"
import { ActionsEditor } from "@/components/actions-editor"
import { useOwner } from "@/components/owner"
import { Documents, Examples, Formula, RuleLines } from "@/components/rule"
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
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { useAction } from "@/hooks/use-action"
import { covers, MOST_EXAMPLES, useExamples } from "@/hooks/use-examples"
import { api } from "@/lib/api"
import { chatTransport } from "@/lib/chat"
import { workflowQuery, workflowsQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Chat } from "@/components/builder-chat"
import { Papers } from "@/components/builder-papers"
import { Results } from "@/components/builder-results"

interface Understood {
  definition: WorkflowDefinition
  explanation: string[]
  examples: WorkedExample[]
}
/** The rule on the screen, what was changed by hand, and the rules before it. */
interface Draft {
  understood: Understood | null
  actions: Action[] | null
  past: { understood: Understood; actions: Action[] | null }[]
}
/** What a change of rule is. A new name or a new email address is none. */
const ruleOf = (d: WorkflowDefinition) =>
  JSON.stringify([d.documents, d.fields, d.formula])
/** A new rule on the screen, with the one before it kept. */
const changed = (
  now: Draft,
  understood: Understood,
  actions = now.actions
): Draft => ({
  understood,
  actions,
  past:
    now.understood &&
    ruleOf(now.understood.definition) !== ruleOf(understood.definition)
      ? [...now.past, { understood: now.understood, actions: now.actions }]
      : now.past,
})
/** What the last check of the own papers found. */
interface Checked {
  /** The rule and the marks that were checked. */
  of: string
  total: number
  wrong: string[]
  wrongPass: boolean
}
const same = (a: Action, b: Action) =>
  a.type === b.type && a.target === b.target

/**
 * Actions edited by hand survive a new draft from the chat. Only actions the last draft did not have are added.
 * They get new ids, because each draft starts again at "a1".
 */
export function mergeActions(
  edited: Action[],
  lastDraft: Action[],
  newDraft: Action[]
) {
  return [
    ...edited,
    ...newDraft
      .filter(
        (n) =>
          !lastDraft.some((o) => same(o, n)) && !edited.some((e) => same(e, n))
      )
      .map((n) => ({ ...n, id: crypto.randomUUID().slice(0, 8) })),
  ]
}

export function Builder({
  workflow,
  samples = false,
}: {
  workflow?: Workflow
  /** The draft was just made from the sample receipts. */
  samples?: boolean
}) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner } = useOwner()
  /** Visitors' workflows cannot send emails or call webhooks. */
  const demo = workflow ? workflow.madeBy === "visitor" : !owner
  /** Example papers are for new rules and drafts: a rule in use would stop being used. */
  const helps = !workflow || (workflow.status === "draft" && workflow.canEdit)
  const [draft, setDraft] = useState<Draft>(() => ({
    understood: workflow
      ? {
          definition: workflow.definition,
          explanation: workflow.explanation,
          // Worked out here: it takes more time than a request to the server may.
          examples: examples(workflow.definition),
        }
      : null,
    actions: null,
    past: [],
  }))
  const { understood, actions, past } = draft
  const setActions = (actions: Action[]) =>
    setDraft((now) => ({ ...now, actions }))
  const [name, setName] = useState<string | null>(null)
  // A changed rule stays off when the workflow was off
  const [turnOn, setTurnOn] = useState(
    !workflow || workflow.status === "live" || samples
  )
  const draftPanel = useRef<HTMLDivElement>(null)

  const definition = understood && {
    ...understood.definition,
    name: (name ?? understood.definition.name).trim(),
    actions: actions ?? understood.definition.actions,
  }
  /** What is stored or read must have a name, also while a new one is being typed. */
  const sendable = definition && {
    ...definition,
    name: definition.name || understood.definition.name,
  }

  // ---------------------------------------------------------------- the example papers
  const helper = useExamples(helps ? workflow : undefined)
  const { tests } = helper
  const withPapers = helps && tests.length > 0
  const marked = tests.every((t) => t.expected !== "not_sure")
  const shown = withPapers && marked ? helper.examples : []
  /** The rule looks at something that was not read on these papers. */
  const newToRead =
    definition !== null && shown.some((x) => !covers(definition, x))
  // Also after a reload, when the page no longer knows that a paper was added: own papers have file names
  const sampleOnly =
    samples &&
    !helper.added &&
    tests.every((t) => /^Receipt [123]$/.test(t.name))
  const unread =
    helper.ready &&
    definition !== null &&
    (tests.some((t) => {
      const read = helper.examples.find((x) => x.testId === t.id)
      return !read || !covers(definition, read)
    }) ||
      // Read once, but the other amounts were never looked for
      (!sampleOnly &&
        !helper.looked &&
        helper.examples.every((x) => !x.extras.length)))
  // Against every rule that there was, so that a second change does not hide the first
  const nowPassing = definition
    ? [
        ...new Set(
          past.flatMap(({ understood: { definition: was } }) =>
            loosened(
              was,
              definition,
              shown.filter((x) => covers(was, x))
            )
          )
        ),
      ]
    : []

  const undo = () =>
    setDraft((now) => {
      const last = now.past.at(-1)
      return last ? { ...last, past: now.past.slice(0, -1) } : now
    })
  const add = ({ definition }: Suggestion) =>
    setDraft((now) =>
      changed(now, {
        definition,
        explanation: explain(definition),
        examples: examples(definition),
      })
    )
  const toDraft = () => {
    if (window.innerWidth < 1024)
      draftPanel.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      })
  }
  /** On a narrow screen the results are far below the papers. */
  const toResults = () => {
    const title = document.getElementById("examples-title")
    title?.focus({ preventScroll: true })
    title?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  const find = async () => {
    if (!sendable) return
    await helper.find(sendable)
    toDraft()
  }

  const { report } = useOwner()
  const chat = useChat<ChatUIMessage>({
    transport: chatTransport,
    onData: ({ data: reply }) => {
      const next = reply.draft
      if (!next) return
      const understood = {
        definition: next,
        explanation: reply.explanation,
        examples: examples(next),
      }
      setDraft((now) =>
        changed(
          now,
          understood,
          now.actions &&
            mergeActions(
              now.actions,
              now.understood?.definition.actions ?? [],
              next.actions
            )
        )
      )
      toDraft()
    },
    onError: report,
  })
  const busy = chat.status === "submitted" || chat.status === "streaming"
  const messages = chat.messages.map((m) => ({
    role: m.role === "user" ? ("user" as const) : ("assistant" as const),
    content: textOf(m),
  }))
  /** What goes with each question: the rule as it is on the screen now. */
  const screen = () => ({
    body: {
      workflowId: workflow?.id ?? helper.id,
      draft: sendable ?? undefined,
      // The server looks at the examples itself
      withExamples: withPapers || undefined,
    },
  })
  // One question at a time, also for two clicks in the same tick: each is a paid call
  const asking = useRef(false)
  const once = async (ask: () => Promise<void>) => {
    if (asking.current) return
    asking.current = true
    await ask().finally(() => (asking.current = false))
  }
  const say = (text: string) =>
    void once(() => chat.sendMessage({ text }, screen()))

  const save = useAction({
    mutationFn: async ({
      definition,
      on,
    }: {
      definition: WorkflowDefinition
      on: boolean
    }) => {
      let saved: Workflow
      // With example papers the draft is there already
      if (withPapers || (!workflow && helper.id))
        saved = await client.query(
          workflowQuery(await helper.store(definition))
        )
      else
        saved = workflow
          ? await api.updateWorkflow(workflow.id, definition)
          : await api.createWorkflow(definition)
      if (!on) return { saved, on, meant: on }
      // The rule is stored by now, so a failure here must not look like a lost rule.
      return api.setStatus(saved.id, { status: "live" }).then(
        (live) => ({ saved: live, on: true, meant: on }),
        () => ({ saved, on: false, meant: on })
      )
    },
    onSuccess: async ({ saved, on, meant }) => {
      client.setQueryData(workflowQuery(saved.id).queryKey, saved)
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
      // A new rule that is on leads straight to the place where it gets its first paper
      const first = on && !workflow
      if (meant && !on)
        toast.warning(
          "The rule is saved, but it could not be turned on. Turn it on from its page."
        )
      // At the bottom it would cover the button that sends the first paper
      else if (first)
        toast.success("Saved. Now send a paper.", { position: "top-center" })
      else toast.success(on ? "Saved." : "Saved. It is not on yet.")
      await navigate({
        to: first ? "/workflows/$id/check" : "/workflows/$id",
        params: { id: saved.id },
        ignoreBlocker: true,
      })
    },
  })

  const trySamples = useAction({
    mutationFn: api.trySamples,
    onSuccess: async ({ workflowId }) => {
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
      await navigate({
        to: "/workflows/$id/edit",
        params: { id: workflowId },
        search: { samples: true },
        ignoreBlocker: true,
      })
    },
  })

  // ---------------------------------------------------------------- the last check
  const [checked, setChecked] = useState<Checked | null>(null)
  const [checkFailed, setCheckFailed] = useState(false)
  const checkOf =
    definition &&
    JSON.stringify([ruleOf(definition), tests.map((t) => [t.id, t.expected])])
  const result = checked?.of === checkOf ? checked : null
  /** Own papers are read once more, as real papers will be, before the rule is used. */
  const needsCheck = withPapers && !sampleOnly && !result

  const lastCheck = async () => {
    if (!sendable || !checkOf) return
    setCheckFailed(false)
    const read = await helper.check(sendable)
    if (!read) return setCheckFailed(true)
    const tried = tryRule(sendable, read)
    const wrong = tests.filter(
      (t) => tried.find((x) => x.testId === t.id)?.agrees !== true
    )
    const passes = (id: string): Verdict | undefined =>
      tried.find((x) => x.testId === id)?.verdict
    if (wrong.length) helper.lookAgain()
    setChecked({
      of: checkOf,
      total: tests.length,
      wrong: wrong.map((t) => t.name),
      wrongPass: wrong.some(
        (t) => t.expected === "problem" && passes(t.id) === "pass"
      ),
    })
  }

  const isNew =
    definition !== null &&
    (!workflow ||
      samples ||
      withPapers ||
      JSON.stringify(definition) !== JSON.stringify(workflow.definition))
  const blocker = useBlocker({
    shouldBlockFn: () =>
      (messages.length > 0 || actions !== null || name !== null) &&
      !save.isPending,
    withResolver: true,
    enableBeforeUnload: messages.length > 0,
  })

  const stopped =
    !definition?.name || save.isPending || busy || helper.doing !== null
  const unmarked = withPapers && !marked
  const blocked = nowPassing.length > 0
  const asDraft =
    withPapers && (unmarked || checkFailed || result?.wrong.length)

  return (
    <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start lg:h-[calc(100svh-3.5rem)] lg:flex-none lg:grid-cols-[minmax(20rem,5fr)_minmax(0,7fr)] lg:grid-rows-[minmax(0,1fr)] lg:content-stretch">
      <Chat
        samples={sampleOnly}
        trying={trySamples.isPending}
        trySamples={workflow ? undefined : () => void trySamples.run()}
        attach={
          helps
            ? {
                papers: (
                  <Papers
                    state={helper}
                    documents={definition?.documents ?? []}
                    samples={sampleOnly}
                    owner={owner}
                    unread={unread}
                    onFind={() => void find()}
                    onSee={shown.length ? toResults : undefined}
                    onSayKind={(paper, document) =>
                      sendable && helper.sayKind(paper, document, sendable)
                    }
                  />
                ),
                add: sendable
                  ? (files) => void helper.add(files, sendable)
                  : null,
                full: helper.count >= MOST_EXAMPLES,
              }
            : undefined
        }
        messages={messages}
        busy={busy}
        failed={chat.status === "error"}
        editing={Boolean(workflow)}
        say={say}
        retry={() => void once(() => chat.regenerate(screen()))}
      />

      <div
        ref={draftPanel}
        className="flex min-h-0 scroll-mt-14 flex-col border-t bg-card/40 lg:border-t-0 lg:border-l"
      >
        {!definition || !understood ? (
          <Blank busy={busy} />
        ) : (
          <>
            <div
              className={cn(
                "flex-1 px-4 py-6 sm:px-6 lg:overflow-y-auto lg:px-8",
                busy && "opacity-60 transition-opacity"
              )}
              aria-busy={busy}
            >
              <div
                // With example papers the panel stays, so that what was skipped or opened is kept
                key={
                  withPapers
                    ? "examples"
                    : JSON.stringify(understood.definition.formula)
                }
                className="mx-auto grid max-w-2xl enter grid-cols-[minmax(0,1fr)] gap-9"
              >
                <div>
                  <Label
                    htmlFor="workflow-name"
                    className="mb-1.5 text-xs text-muted-foreground"
                  >
                    Name
                  </Label>
                  <Input
                    id="workflow-name"
                    value={name ?? understood.definition.name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-10 text-base font-medium"
                  />
                  <blockquote className="mt-4 border-l-2 border-primary pl-4 text-base/7 text-pretty">
                    {understood.definition.sentence}
                  </blockquote>
                  {past.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2 -ml-2 text-muted-foreground"
                      disabled={busy || helper.doing !== null}
                      onClick={undo}
                    >
                      <Undo2Icon data-icon="inline-start" />
                      Undo last change
                    </Button>
                  )}
                </div>
                {shown.length > 0 && (
                  <Results
                    definition={definition}
                    before={past.at(-1)?.understood.definition}
                    examples={shown}
                    loosened={nowPassing}
                    unread={newToRead}
                    onAdd={add}
                    onUndo={undo}
                    onMarkFine={(testId) => void helper.mark(testId, "pass")}
                    onSetKind={(field, kind) =>
                      void helper.setKind(field, kind)
                    }
                  />
                )}
                <Block title="What the app understood">
                  <RuleLines lines={understood.explanation} />
                </Block>
                <Block
                  title="How it would answer"
                  hint="Made-up examples. Do you agree with these answers?"
                >
                  <Examples examples={understood.examples} />
                </Block>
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
                      More details
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="grid grid-cols-[minmax(0,1fr)] gap-9 pt-5">
                    <Block title="Papers and values it reads">
                      <Documents definition={understood.definition} />
                    </Block>
                    <Block
                      title="What happens next"
                      hint={
                        demo
                          ? "Optional. Start another workflow when an answer is ready."
                          : "Optional. Send an email, call a webhook or start another workflow when an answer is ready."
                      }
                    >
                      <ActionsEditor
                        demo={demo}
                        workflowId={workflow?.id}
                        actions={definition.actions}
                        onChange={setActions}
                      />
                    </Block>
                    <Formula definition={understood.definition} />
                  </CollapsibleContent>
                </Collapsible>
              </div>
            </div>
            <div className="sticky bottom-0 border-t bg-background px-4 py-3 sm:px-6 lg:px-8">
              {withPapers && (
                <div
                  aria-live="polite"
                  className="mx-auto max-w-2xl text-sm empty:hidden"
                >
                  <LastCheck
                    result={blocked ? null : result}
                    unmarked={unmarked}
                    failed={checkFailed}
                    checking={helper.doing === "check"}
                  />
                </div>
              )}
              <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-6 gap-y-3">
                {owner ? (
                  <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                    <Switch
                      id="turn-on"
                      aria-describedby="turn-on-hint"
                      className="mt-0.5"
                      checked={turnOn}
                      onCheckedChange={setTurnOn}
                    />
                    <div>
                      <Label htmlFor="turn-on">Start using it now</Label>
                      <p
                        id="turn-on-hint"
                        className="mt-0.5 text-xs/5 text-muted-foreground"
                      >
                        {turnOn
                          ? "You can send papers as soon as it is saved."
                          : "It is saved, but takes papers only as a test until you turn it on."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="flex-1 basis-40 text-sm text-muted-foreground max-sm:hidden">
                    {turnOn
                      ? "You can send papers as soon as it is saved."
                      : "This workflow is off and stays off."}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-2 max-sm:w-full">
                  {asDraft && !blocked ? (
                    <Button
                      size="lg"
                      variant="outline"
                      className="max-sm:w-full"
                      disabled={stopped}
                      onClick={() =>
                        void save.run({ definition: definition, on: false })
                      }
                    >
                      Save as a draft
                    </Button>
                  ) : null}
                  {/* Never turned on when a paper with a problem would pass */}
                  {!result?.wrongPass && (
                    <Button
                      size="lg"
                      className="max-sm:w-full"
                      disabled={!isNew || stopped || blocked || unmarked}
                      onClick={() =>
                        void (needsCheck
                          ? lastCheck()
                          : save.run({ definition: definition, on: turnOn }))
                      }
                    >
                      {(save.isPending || helper.doing === "check") && (
                        <Spinner />
                      )}
                      {result
                        ? result.wrong.length
                          ? "Save it anyway"
                          : "Save it"
                        : "Looks right, save it"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              {helper.id && !workflow
                ? "The chat will be lost, and changes to the rule since your last paper or check. The draft and its example papers stay."
                : "This rule and the chat will be lost."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => blocker.proceed?.()}
            >
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function LastCheck({
  result,
  unmarked,
  failed,
  checking,
}: {
  result: Checked | null
  unmarked: boolean
  failed: boolean
  checking: boolean
}) {
  const line = "mb-3 text-pretty"
  if (checking)
    return <p className={line}>Checking your examples, as real papers.</p>
  if (failed)
    return (
      <p className={cn(line, "text-problem")}>
        The last check did not finish. Your rule is not lost.
      </p>
    )
  if (unmarked)
    return (
      <p className={cn(line, "text-muted-foreground")}>
        Say for each example paper whether it is fine before you use the rule.
      </p>
    )
  if (!result) return null
  const { total, wrong } = result
  const papers =
    total === 1 ? "your example" : `your ${total.toString()} examples`
  return wrong.length ? (
    <p className={cn(line, "text-problem")}>
      Right on {total - wrong.length} of {papers}. Not as marked:{" "}
      {wrong.join(", ")}.
    </p>
  ) : (
    <p className={cn(line, "font-medium")}>
      Right on {papers}. Other papers can still differ.
    </p>
  )
}

function Block({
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

function Blank({ busy }: { busy: boolean }) {
  return (
    <div className="hidden flex-1 place-items-center p-8 lg:grid">
      <div className="max-w-sm">
        <p className="font-medium">
          {busy
            ? "Working out the rule"
            : "What the app understood shows up here"}
        </p>
        <ul className="mt-3 grid gap-2 text-sm/6 text-muted-foreground">
          <li>Your rule in short, plain lines</li>
          <li>Made-up examples with their answers</li>
        </ul>
        <p className="mt-4 text-sm/6 text-muted-foreground">
          Nothing is checked until you save it.
        </p>
      </div>
    </div>
  )
}
