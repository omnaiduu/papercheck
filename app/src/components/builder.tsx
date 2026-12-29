import { useEffect, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import { ArrowUpIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"
import type {
  Action,
  ChatMessage,
  WorkedExample,
  Workflow,
  WorkflowDefinition,
} from "@shared/types"
import { ActionsEditor } from "@/components/actions-editor"
import { useOwner } from "@/components/owner"
import {
  Documents,
  Examples,
  Formula,
  RuleLines,
} from "@/components/understood"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { workflowQuery, workflowsQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"

const ideas = [
  "A leave form passes when the days asked for match the dates and both the employee and the manager have signed.",
  "Everything on our purchase order must be on the delivery note, in the same quantity.",
  "A rental agreement passes when the deposit is no more than two months' rent and the tenant has signed.",
]
interface Understood {
  definition: WorkflowDefinition
  explanation: string[]
  examples: WorkedExample[]
}
const same = (a: Action, b: Action) =>
  a.type === b.type && a.target === b.target

/** Actions edited by hand survive a new draft from the chat. Only actions the last draft did not have are added. */
export function mergeActions(
  edited: Action[],
  lastDraft: Action[],
  newDraft: Action[]
) {
  return [
    ...edited,
    ...newDraft.filter(
      (n) =>
        !lastDraft.some((o) => same(o, n)) && !edited.some((e) => same(e, n))
    ),
  ]
}

export function Builder({ workflow }: { workflow?: Workflow }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { asOwner, report } = useOwner()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [understood, setUnderstood] = useState<Understood | null>(
    workflow
      ? {
          definition: workflow.definition,
          explanation: workflow.explanation,
          examples: [],
        }
      : null
  )
  const [actions, setActions] = useState<Action[] | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [turnOn, setTurnOn] = useState(true)
  const draftPanel = useRef<HTMLDivElement>(null)

  const chat = useMutation({
    mutationFn: (all: ChatMessage[]) => api.chat(all, workflow?.id),
    onSuccess: (reply) => {
      setMessages((m) => [...m, { role: "assistant", content: reply.message }])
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
        examples: reply.examples,
      })
      if (window.innerWidth < 1024)
        draftPanel.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        })
    },
    onError: report,
  })
  const say = (text: string) => {
    const all = [...messages, { role: "user" as const, content: text }]
    setMessages(all)
    chat.mutate(all)
  }

  const save = useMutation({
    mutationFn: async (definition: WorkflowDefinition) => {
      const saved = workflow
        ? await api.updateWorkflow(workflow.id, definition)
        : await api.createWorkflow(definition)
      if (!turnOn) return { saved, on: false }
      // The rule is stored by now, so a failure here must not look like a lost rule.
      return api.setStatus(saved.id, "live").then(
        (live) => ({ saved: live, on: true }),
        () => ({ saved, on: false })
      )
    },
    onSuccess: async ({ saved, on }) => {
      client.setQueryData(workflowQuery(saved.id).queryKey, saved)
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
      if (turnOn && !on)
        toast.warning(
          "The rule is saved, but it could not be turned on. Turn it on from its page."
        )
      else
        toast.success(
          on ? "Approved and live." : "Approved and saved as a draft."
        )
      await navigate({
        to: "/workflows/$id",
        params: { id: saved.id },
        ignoreBlocker: true,
      })
    },
    onError: report,
  })

  const definition = understood && {
    ...understood.definition,
    name: (name ?? understood.definition.name).trim(),
    actions: actions ?? understood.definition.actions,
  }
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
    <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start lg:h-[calc(100svh-var(--top-height))] lg:flex-none lg:grid-cols-[minmax(20rem,5fr)_minmax(0,7fr)] lg:grid-rows-[minmax(0,1fr)] lg:content-stretch">
      <Chat
        messages={messages}
        busy={chat.isPending}
        failed={chat.isError}
        editing={Boolean(workflow)}
        say={(text, sent) =>
          asOwner("write a rule", () => {
            sent()
            say(text)
          })
        }
        retry={() => chat.mutate(messages)}
      />

      <div
        ref={draftPanel}
        className="flex min-h-0 scroll-mt-14 flex-col border-t bg-card/40 lg:border-t-0 lg:border-l"
      >
        {!definition || !understood ? (
          <Blank busy={chat.isPending} />
        ) : (
          <>
            <div
              className={cn(
                "flex-1 px-4 py-6 sm:px-6 lg:overflow-y-auto lg:px-8",
                chat.isPending && "opacity-60 transition-opacity"
              )}
              aria-busy={chat.isPending}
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
                <Block title="What we understood">
                  <RuleLines lines={understood.explanation} />
                </Block>
                <Block
                  title="How it would answer"
                  hint="Worked out by code from the rule. Check that you agree."
                >
                  {understood.examples.length ? (
                    <Examples examples={understood.examples} />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Ask for a change in the chat to see new examples.
                    </p>
                  )}
                </Block>
                <Block title="Papers and values it reads">
                  <Documents definition={understood.definition} />
                </Block>
                <Block
                  title="What happens next"
                  hint="Optional. Send an email or call another system when an answer is ready."
                >
                  <ActionsEditor
                    actions={definition.actions}
                    onChange={setActions}
                  />
                </Block>
                <Formula definition={understood.definition} />
              </div>
            </div>
            <div className="sticky bottom-0 border-t bg-background px-4 py-3 sm:px-6 lg:px-8">
              <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="turn-on"
                    checked={turnOn}
                    onCheckedChange={setTurnOn}
                  />
                  <Label htmlFor="turn-on" className="font-normal">
                    Accept live papers right away
                  </Label>
                </div>
                <Button
                  size="lg"
                  className="max-sm:w-full"
                  disabled={
                    !changed ||
                    !definition.name ||
                    save.isPending ||
                    chat.isPending
                  }
                  onClick={() =>
                    asOwner("save this rule", () => save.mutate(definition))
                  }
                >
                  {save.isPending && <Spinner />}
                  Approve and save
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
            : "What the app understands appears here"}
        </p>
        <ul className="mt-3 grid gap-2 text-sm/6 text-muted-foreground">
          <li>The rule in short, plain lines</li>
          <li>Worked examples with their answers</li>
          <li>The papers and values it will read</li>
        </ul>
        <p className="mt-4 text-sm/6 text-muted-foreground">
          Nothing runs until you approve it.
        </p>
      </div>
    </div>
  )
}

function Chat({
  messages,
  busy,
  failed,
  editing,
  say,
  retry,
}: {
  messages: ChatMessage[]
  busy: boolean
  failed: boolean
  editing: boolean
  say: (text: string, sent: () => void) => void
  retry: () => void
}) {
  const [text, setText] = useState("")
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView?.({ block: "nearest" })
  }, [messages.length, busy])
  const submit = () => {
    const clean = text.trim()
    if (!clean || busy) return
    // The text stays in the box when a visitor is asked to sign in.
    say(clean, () => setText(""))
  }
  const count = messages.length
  useEffect(() => {
    if (count === 0) box.current?.focus({ preventScroll: true })
  }, [count])

  return (
    <section aria-label="Write the rule" className="flex min-h-0 flex-col">
      <div
        className="flex-1 px-4 py-6 sm:px-6 lg:overflow-y-auto"
        role="log"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="max-w-md">
            <h1 className="text-2xl font-semibold tracking-tight">
              {editing
                ? "What should change?"
                : "What should be true of the papers?"}
            </h1>
            <p className="mt-2 text-sm/6 text-muted-foreground">
              {editing
                ? "Say it in plain English. The rule on file stays in use until you approve the new one."
                : "Write it the way you would explain it to a new colleague. If something is unclear, you will be asked."}
            </p>
            {!editing && (
              <div className="mt-8">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Start from an example
                </p>
                <ul className="grid gap-2">
                  {ideas.map((idea) => (
                    <li key={idea}>
                      <button
                        type="button"
                        onClick={() => {
                          setText(idea)
                          box.current?.focus()
                        }}
                        className="w-full rounded-lg border px-3.5 py-2.5 text-left text-sm/6 text-muted-foreground transition-colors outline-none hover:border-foreground/20 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {idea}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <ul className="grid gap-5">
            {messages.map((m, i) => (
              <li
                key={i}
                className={cn(
                  "enter text-sm/6 whitespace-pre-wrap",
                  m.role === "user"
                    ? "ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-secondary px-3.5 py-2.5"
                    : "grid max-w-[92%] grid-cols-[1.5rem_1fr]"
                )}
              >
                {m.role === "assistant" && (
                  <SparklesIcon
                    className="mt-1 size-4 text-primary"
                    aria-hidden
                  />
                )}
                <span>
                  <span className="sr-only">
                    {m.role === "user" ? "You: " : "Papercheck: "}
                  </span>
                  {m.content}
                </span>
              </li>
            ))}
            {busy && (
              <li className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner className="size-3.5" />
                Reading your rule
              </li>
            )}
            {failed && !busy && (
              <li className="flex items-center gap-3 text-sm text-problem">
                No answer came back.
                <Button size="sm" variant="outline" onClick={retry}>
                  Try again
                </Button>
              </li>
            )}
          </ul>
        )}
        <div ref={end} />
      </div>
      <form
        className="px-4 pb-4 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="flex items-end gap-2 rounded-xl border border-input bg-card p-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
          <Textarea
            ref={box}
            aria-label={messages.length ? "Your answer" : "Your rule"}
            placeholder={
              messages.length
                ? "Answer, or ask for a change"
                : "A form passes when…"
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                submit()
              }
            }}
            className="max-h-48 min-h-14 resize-none border-0 bg-transparent px-1.5 py-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <Button
            type="submit"
            size="icon-lg"
            aria-label="Send"
            disabled={!text.trim() || busy}
          >
            <ArrowUpIcon />
          </Button>
        </div>
      </form>
    </section>
  )
}
