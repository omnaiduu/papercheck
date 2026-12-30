import { useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import { ChevronDownIcon } from "lucide-react"
import { toast } from "sonner"
import { textOf } from "@shared/chat-text"
import { examples } from "@shared/explain"
import type {
  Action,
  ChatUIMessage,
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
import { api } from "@/lib/api"
import { chatTransport } from "@/lib/chat"
import { workflowQuery, workflowsQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Chat } from "@/components/builder-chat"

interface Understood {
  definition: WorkflowDefinition
  explanation: string[]
  examples: WorkedExample[]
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

export function Builder({ workflow }: { workflow?: Workflow }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner } = useOwner()
  /** Visitors' workflows cannot send emails or call webhooks. */
  const demo = workflow ? workflow.madeBy === "visitor" : !owner
  const [understood, setUnderstood] = useState<Understood | null>(() =>
    workflow
      ? {
          definition: workflow.definition,
          explanation: workflow.explanation,
          // Worked out here: it takes more time than a request to the server may.
          examples: examples(workflow.definition),
        }
      : null
  )
  const [actions, setActions] = useState<Action[] | null>(null)
  const [name, setName] = useState<string | null>(null)
  // A changed rule stays off when the workflow was off
  const [turnOn, setTurnOn] = useState(!workflow || workflow.status === "live")
  const draftPanel = useRef<HTMLDivElement>(null)

  const definition = understood && {
    ...understood.definition,
    name: (name ?? understood.definition.name).trim(),
    actions: actions ?? understood.definition.actions,
  }

  const { report } = useOwner()
  const chat = useChat<ChatUIMessage>({
    transport: chatTransport,
    onData: ({ data: reply }) => {
      const draft = reply.draft
      if (!draft) return
      setActions(
        (edited) =>
          edited &&
          mergeActions(
            edited,
            understood?.definition.actions ?? [],
            draft.actions
          )
      )
      setUnderstood({
        definition: draft,
        explanation: reply.explanation,
        examples: examples(draft),
      })
      if (window.innerWidth < 1024)
        draftPanel.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        })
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
      workflowId: workflow?.id,
      // A name that is being typed anew is empty for a moment, and no rule may be
      draft:
        (definition && {
          ...definition,
          name: definition.name || understood!.definition.name,
        }) ??
        undefined,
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
    mutationFn: async (definition: WorkflowDefinition) => {
      const saved = workflow
        ? await api.updateWorkflow(workflow.id, definition)
        : await api.createWorkflow(definition)
      if (!turnOn) return { saved, on: false }
      // The rule is stored by now, so a failure here must not look like a lost rule.
      return api.setStatus(saved.id, { status: "live" }).then(
        (live) => ({ saved: live, on: true }),
        () => ({ saved, on: false })
      )
    },
    onSuccess: async ({ saved, on }) => {
      client.setQueryData(workflowQuery(saved.id).queryKey, saved)
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
      // A new rule that is on leads straight to the place where it gets its first paper
      const first = on && !workflow
      if (turnOn && !on)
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

  const changed =
    definition !== null &&
    (!workflow ||
      JSON.stringify(definition) !== JSON.stringify(workflow.definition))
  const blocker = useBlocker({
    shouldBlockFn: () =>
      (messages.length > 0 || actions !== null || name !== null) &&
      !save.isPending,
    withResolver: true,
    enableBeforeUnload: messages.length > 0,
  })

  return (
    <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start lg:h-[calc(100svh-3.5rem)] lg:flex-none lg:grid-cols-[minmax(20rem,5fr)_minmax(0,7fr)] lg:grid-rows-[minmax(0,1fr)] lg:content-stretch">
      <Chat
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
                key={JSON.stringify(understood.definition.formula)}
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
                </div>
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
                <Button
                  size="lg"
                  className="max-sm:w-full"
                  disabled={
                    !changed || !definition.name || save.isPending || busy
                  }
                  onClick={() => void save.run(definition)}
                >
                  {save.isPending && <Spinner />}
                  Looks right, save it
                </Button>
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
              This rule and the chat will be lost.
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
