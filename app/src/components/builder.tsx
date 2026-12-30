/** The page where a rule is made or changed: one conversation, in one column. */
import { useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import { lastAssistantMessageIsCompleteWithApprovalResponses } from "ai"
import {
  hasNoRule,
  type ChatRequest,
  type RuleChatMessage,
  type Tried,
} from "@shared/chat-types"
import { FREE_PLAN_USED } from "@shared/limits-text"
import type { Action, Workflow, WorkflowDefinition } from "@shared/types"
import { useOwner } from "@/components/owner"
import {
  Composer,
  Start,
  Thread,
  type Cards,
  type Sample,
  type SavePart,
} from "@/components/builder-chat"
import {
  RuleCard,
  type Editing,
  type SaveState,
} from "@/components/builder-cards"
import { PaperChip } from "@/components/builder-papers"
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
import { useAction } from "@/hooks/use-action"
import { usePapers } from "@/hooks/use-papers"
import { api } from "@/lib/api"
import { chatTransport } from "@/lib/chat"
import { refreshWorkflow, workflowQuery, workflowsQuery } from "@/lib/queries"

const LEAVE = ["leave-signed.png", "leave-over-balance.png"]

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

/** The newest rule that a card shows, and the call it came from. */
function newestRule(messages: RuleChatMessage[]) {
  for (const message of messages.toReversed())
    for (const part of message.parts.toReversed())
      if (
        (part.type === "tool-propose_rule" ||
          part.type === "tool-add_check" ||
          part.type === "tool-remove_check") &&
        part.state === "output-available" &&
        !("errors" in part.output)
      )
        return { call: part.toolCallId, tried: part.output satisfies Tried }
  return null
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
  const { owner, report } = useOwner()
  /** Visitors' workflows cannot send emails or call webhooks. */
  const demo = workflow ? workflow.madeBy === "visitor" : !owner
  // As it was when the page opened: saving changes it, and the conversation must not change with it
  const [stored] = useState(() =>
    workflow && !hasNoRule(workflow.definition) ? workflow : undefined
  )
  const papers = usePapers(workflow)
  /** What was changed by hand, on top of the newest rule. */
  const [name, setName] = useState<string | null>(null)
  const [actions, setActions] = useState<Action[] | null>(null)
  const [text, setText] = useState("")
  const [sentWith, setSentWith] = useState<Record<string, string[]>>({})
  const box = useRef<HTMLTextAreaElement>(null)
  const pick = useRef<HTMLInputElement>(null)

  const before = useRef<WorkflowDefinition | undefined>(undefined)
  const chat = useChat<RuleChatMessage>({
    transport: chatTransport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: ({ messages }) => {
      const next = newestRule(messages)?.tried.definition
      if (next)
        setActions(
          (edited) =>
            edited &&
            mergeActions(edited, before.current?.actions ?? [], next.actions)
        )
      // Saved: the lists and the page of the workflow are old now
      const saved = messages
        .at(-1)
        ?.parts.some(
          (p) =>
            p.type === "tool-save_rule" &&
            p.state === "output-available" &&
            !("errors" in p.output)
        )
      if (!saved || !papers.id) return
      void client.invalidateQueries({
        queryKey: workflowQuery(papers.id).queryKey,
      })
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
    },
    // The free plan sentence is in the conversation already
    onError: (error) => {
      if (error.message !== FREE_PLAN_USED) report(error)
    },
  })
  const busy = chat.status === "submitted" || chat.status === "streaming"
  const newest = newestRule(chat.messages)
  const rule = newest?.tried.definition ?? stored?.definition
  const draft = rule && {
    ...rule,
    name: name?.trim() || rule.name,
    actions: actions ?? rule.actions,
  }

  const request = (
    workflowId: string,
    newPapers: string[] = []
  ): Omit<ChatRequest, "messages"> => ({
    workflowId,
    draft,
    newPapers: newPapers.length ? newPapers : undefined,
  })
  // One question at a time, also for two clicks in the same tick: each is a paid call
  const asking = useRef(false)
  const [starting, setStarting] = useState(false)
  /** How many papers go with what was just sent. */
  const [sending, setSending] = useState(0)
  const last = useRef<object>(undefined)
  const once = async (ask: () => Promise<void>) => {
    if (asking.current || busy) return
    asking.current = true
    await ask().finally(() => (asking.current = false))
  }
  const say = (words: string, added = papers.pending) =>
    void once(async () => {
      setStarting(true)
      const workflowId = await papers
        .draft()
        .catch((error: Error) => {
          report(error)
          // Not lost: the words go back into the box
          setText(words)
          return null
        })
        .finally(() => setStarting(false))
      if (!workflowId) return
      const id = crypto.randomUUID()
      before.current = draft
      last.current = request(workflowId, added)
      setSending(added.length)
      setSentWith((all) => ({ ...all, [id]: added }))
      papers.sent(added)
      await chat.sendMessage(
        { id, role: "user", parts: [{ type: "text", text: words }] },
        { body: last.current }
      )
    })
  const retry = () => void once(() => chat.regenerate({ body: last.current }))
  const add = (files: File[]) => {
    const kinds = rule?.documents ?? []
    return papers.add(files, kinds.length === 1 ? kinds[0]!.key : null)
  }

  // ---------------------------------------------------------------- the samples
  const [trying, setTrying] = useState<Sample | null>(null)
  const receipts = useAction({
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
  /** Two invented leave forms, added like the person's own papers and sent at once. */
  const leave = async () => {
    const files = await Promise.all(
      LEAVE.map(async (file) => {
        const answer = await fetch(`/samples/${file}`)
        return new File([await answer.blob()], file, { type: "image/png" })
      })
    )
    const ids = await add(files)
    if (ids.length) say("", ids)
  }
  const trySample = async (which: Sample) => {
    setTrying(which)
    await (which === "leave" ? leave() : receipts.run()).finally(() =>
      setTrying(null)
    )
  }

  // ---------------------------------------------------------------- saving
  const runThese = useAction({
    mutationFn: (id: string) => api.runTests(id),
    onSuccess: async (_, id) => {
      // The list of this page does not know of the runs yet
      await refreshWorkflow(client, id)
      await navigate({
        to: "/workflows/$id/tests",
        params: { id },
        ignoreBlocker: true,
      })
    },
  })
  /** A name typed by hand wins over the one that the AI gave the card. */
  const saving = (part: SavePart) => ({
    name:
      part.state === "output-available" && !("errors" in part.output)
        ? part.output.name
        : name?.trim() || part.input?.name || "",
    actions: draft?.actions,
  })
  const saveState = (part: SavePart, isLast: boolean): SaveState => {
    if (part.state === "output-denied") return { is: "not_saved" }
    if (part.state === "output-error")
      return { is: "not_saved", why: ["It did not work. Ask to save again."] }
    if (part.state === "output-available") {
      if ("errors" in part.output)
        return { is: "not_saved", why: part.output.errors }
      const id = part.output.workflowId
      const to = (route: "/workflows/$id" | "/workflows/$id/check") => () =>
        void navigate({ to: route, params: { id }, ignoreBlocker: true })
      return {
        is: "saved",
        run: papers.tests.length ? () => void runThese.run(id) : undefined,
        send: to("/workflows/$id/check"),
        open: to("/workflows/$id"),
      }
    }
    if (part.state === "approval-responded")
      return part.approval.approved ? { is: "saving" } : { is: "not_saved" }
    if (part.state !== "approval-requested") return { is: "asking" }
    const id = part.approval.id
    return {
      is: "asking",
      // Only the newest card: the server saves the rule as it is now
      answer:
        isLast && !busy && papers.id
          ? (approved) =>
              void chat.addToolApprovalResponse({
                id,
                approved,
                options: {
                  body: {
                    ...request(papers.id!),
                    draft: draft && { ...draft, ...saving(part) },
                  },
                },
              })
          : undefined,
    }
  }
  const saved = chat.messages.some((m) =>
    m.parts.some(
      (p) =>
        p.type === "tool-save_rule" &&
        p.state === "output-available" &&
        !("errors" in p.output)
    )
  )
  const unsaved =
    !saved && (chat.messages.length > 0 || actions !== null || name !== null)
  const blocker = useBlocker({
    shouldBlockFn: () => unsaved,
    withResolver: true,
    enableBeforeUnload: unsaved,
  })

  const edit: Editing | undefined = busy
    ? undefined
    : { demo, workflowId: papers.id, name: setName, actions: setActions }
  const cards: Cards = {
    papers,
    sentWith,
    newest: newest?.call ?? null,
    edit,
    shown: draft ?? null,
    save: saveState,
    saving,
  }
  const started = chat.messages.length > 0
  const sentIds = new Set(Object.values(sentWith).flat())
  // Papers that were here before this conversation
  const earlier = papers.tests.filter(
    (t) => !sentIds.has(t.id) && !papers.pending.includes(t.id)
  )
  const opening = (stored || (samples && earlier.length > 0)) && (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {samples && !started && (
        <Start
          samples
          trying={null}
          pick={() => pick.current?.click()}
          write={setText}
        />
      )}
      {stored && (
        <RuleCard
          definition={(!newest && draft) || stored.definition}
          explanation={stored.explanation}
          edit={newest ? undefined : edit}
          earlier={newest !== null}
        />
      )}
      {earlier.length > 0 && (
        <ul
          aria-label="Papers in this conversation"
          className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))]"
        >
          {earlier.map((test) => (
            <li key={test.id}>
              <PaperChip test={test} picture={papers.pictures[test.id]} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
  const waiting =
    starting || chat.status === "submitted"
      ? sending
        ? `Looking at ${sending === 1 ? "your paper" : `${sending} papers`}`
        : "Thinking"
      : null

  return (
    <div className="flex h-[calc(100svh-3.5rem)] min-h-0 flex-col">
      {!started && !opening ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <Start
            samples={false}
            trying={trying}
            trySample={(which) => void trySample(which)}
            pick={() => pick.current?.click()}
            write={(idea) => {
              setText(idea)
              box.current?.focus()
            }}
          />
          {waiting && (
            <p role="status" className="sr-only">
              {waiting}
            </p>
          )}
        </div>
      ) : (
        <Thread
          messages={chat.messages}
          first={opening}
          cards={cards}
          say={say}
          busy={busy}
          waiting={waiting}
          failed={chat.status === "error" ? chat.error!.message : null}
          retry={retry}
        />
      )}
      <Composer
        text={text}
        setText={setText}
        papers={papers}
        add={(files) => void add(files)}
        say={say}
        busy={busy || starting}
        started={started}
        editing={Boolean(stored) && !samples && !started}
        owner={owner}
        box={box}
        pick={pick}
      />

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              The conversation and the rule in it will be lost.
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
