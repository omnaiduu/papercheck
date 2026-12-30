/** The conversation that makes a rule: the start, the turns with their cards, and the box to say more. */
import { useEffect, useRef, useState } from "react"
import {
  ArrowUpIcon,
  CalendarDaysIcon,
  PaperclipIcon,
  ReceiptTextIcon,
  UploadIcon,
} from "lucide-react"
import type { Action } from "@shared/types"
import type { ChatTools, RuleChatMessage, Tried } from "@shared/chat-types"
import { FREE_PLAN_USED } from "@shared/limits-text"
import { ComingChip, PaperChip } from "@/components/builder-papers"
import {
  Doing,
  Replies,
  ResultsCard,
  RuleCard,
  SaveCard,
  type Editing,
  type SaveState,
} from "@/components/builder-cards"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import type { Papers } from "@/hooks/use-papers"
import { ACCEPT } from "@/lib/papers"

const ideas = [
  "A rental agreement passes when the deposit is no more than two months' rent and both sides have signed.",
  "Everything on our purchase order must be on the delivery note, in the same quantity.",
]
const column = "mx-auto w-full max-w-2xl"

export type Sample = "receipts" | "leave"

export function Start({
  samples,
  trying,
  trySample,
  pick,
  write,
}: {
  /** A draft with the sample receipts, which are read already. */
  samples: boolean
  trying: Sample | null
  trySample?: (which: Sample) => void
  pick: () => void
  write: (idea: string) => void
}) {
  return (
    <div className={column}>
      <h1 className="text-2xl font-semibold tracking-tight text-balance">
        {samples
          ? "Three sample receipts"
          : "Drop your papers here or describe the rule"}
      </h1>
      <p className="mt-2 text-sm/6 text-muted-foreground">
        {samples
          ? "They are invented and already read. Ask what could be checked, or say in words what should be true."
          : "Then you talk about it: the AI looks at your papers and suggests what to check. Code, not the AI, says Pass or Problem."}
      </p>
      {!samples && (
        <button
          type="button"
          onClick={pick}
          className="mt-5 flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-sm font-medium transition-colors outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          <UploadIcon className="size-5 text-primary" aria-hidden />
          Drop papers, or choose files
          <span className="text-center text-xs font-normal text-muted-foreground">
            Any kind: receipts, forms, contracts. PDF or picture, up to 5.
          </span>
        </button>
      )}
      {trySample && (
        <div className="mt-6">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            No paper at hand? Try invented ones
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["receipts", "Try with sample receipts", ReceiptTextIcon],
                ["leave", "Try with sample leave forms", CalendarDaysIcon],
              ] as const
            ).map(([which, label, Icon]) => (
              <Button
                key={which}
                variant="outline"
                disabled={trying !== null}
                onClick={() => trySample(which)}
              >
                {trying === which ? (
                  <Spinner />
                ) : (
                  <Icon data-icon="inline-start" />
                )}
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
      {!samples && (
        <div className="mt-6">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Or start from a sentence
          </p>
          <ul className="grid gap-2">
            {ideas.map((idea) => (
              <li key={idea}>
                <button
                  type="button"
                  onClick={() => write(idea)}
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
  )
}

export function Composer({
  text,
  setText,
  papers,
  add,
  say,
  busy,
  started,
  editing,
  owner,
  box,
  pick,
}: {
  text: string
  setText: (text: string) => void
  papers: Papers
  add: (files: File[]) => void
  say: (text: string) => void
  busy: boolean
  started: boolean
  editing: boolean
  owner: boolean
  box: React.RefObject<HTMLTextAreaElement | null>
  pick: React.RefObject<HTMLInputElement | null>
}) {
  const [over, setOver] = useState(false)
  const pending = papers.tests.filter((t) => papers.pending.includes(t.id))
  const canSend =
    !busy && !papers.uploading && (Boolean(text.trim()) || pending.length > 0)
  const submit = () => {
    if (!canSend) return
    say(text.trim())
    setText("")
  }
  // A file dropped anywhere on the page, or the browser would open it and leave
  const dropped = useRef(add)
  useEffect(() => {
    dropped.current = add
  })
  useEffect(() => {
    const take = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return
      e.preventDefault()
      setOver(e.type === "dragover")
      if (e.type === "drop") dropped.current([...e.dataTransfer.files])
    }
    // Leaving the window, not only one of the parts in it
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false)
    window.addEventListener("dragover", take)
    window.addEventListener("drop", take)
    window.addEventListener("dragleave", leave)
    return () => {
      window.removeEventListener("dragover", take)
      window.removeEventListener("drop", take)
      window.removeEventListener("dragleave", leave)
    }
  }, [])

  return (
    <form
      className={`${column} px-4 pb-4 sm:px-6`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {over && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 p-6"
        >
          <p className="rounded-xl border-2 border-dashed border-primary px-10 py-12 text-lg font-medium">
            Drop your papers
          </p>
        </div>
      )}
      {papers.problem && (
        <p role="alert" className="mb-2 text-sm text-problem">
          {papers.problem}
        </p>
      )}
      <InputGroup
        // A button that waits must not fade the whole box with the papers in it
        className="rounded-xl bg-card dark:bg-card has-disabled:[&:not(:has([popover]_:disabled))]:bg-card has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100 dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-card"
      >
        {(pending.length > 0 || papers.coming.length > 0) && (
          <InputGroupAddon
            align="block-start"
            className="cursor-auto px-2 select-auto"
          >
            <div className="grid w-full grid-cols-[minmax(0,1fr)] gap-2 text-left font-normal text-foreground">
              <ul
                aria-label="Papers to send"
                className="grid max-h-[28svh] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto sm:grid-cols-[repeat(2,minmax(0,1fr))]"
              >
                {pending.map((test) => (
                  <li key={test.id}>
                    <PaperChip
                      test={test}
                      picture={papers.pictures[test.id]}
                      remove={() => void papers.remove(test.id)}
                    />
                  </li>
                ))}
                {papers.coming.map((paper) => (
                  <li key={paper.key}>
                    <ComingChip
                      name={paper.name}
                      error={paper.error}
                      drop={() => papers.drop(paper.key)}
                    />
                  </li>
                ))}
              </ul>
              {!owner && (
                <p className="text-xs text-muted-foreground">
                  Papers are deleted after 24 hours. Do not send private papers.
                </p>
              )}
            </div>
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          ref={box}
          aria-label={started ? "Your answer" : "Your rule"}
          placeholder={
            pending.length
              ? "Send them, or add what should be true"
              : editing
                ? "What should change?"
                : started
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
          className="max-h-48 min-h-14 px-3"
        />
        <InputGroupAddon align="block-end" className="justify-between">
          <InputGroupButton
            size="sm"
            variant="outline"
            onClick={() => pick.current?.click()}
          >
            <PaperclipIcon />
            Add papers
          </InputGroupButton>
          <InputGroupButton
            type="submit"
            size="icon-sm"
            variant="default"
            aria-label="Send"
            disabled={!canSend}
          >
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <input
        ref={pick}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        aria-label="Choose papers"
        onChange={(e) => {
          add([...(e.target.files ?? [])])
          e.target.value = ""
        }}
      />
    </form>
  )
}

export interface Cards {
  papers: Papers
  /** Which papers went with which message of the person. */
  sentWith: Record<string, string[]>
  /** The call whose rule is the newest one. */
  newest: string | null
  edit?: Editing
  /** What the person changed by hand in the newest rule. */
  shown: Tried["definition"] | null
  save: (part: SavePart, last: boolean) => SaveState
  /** The name and the actions that the card shows: what is saved at the click. */
  saving: (part: SavePart) => { name: string; actions?: Action[] }
}
type ToolPart = Extract<
  RuleChatMessage["parts"][number],
  { type: `tool-${keyof ChatTools}` }
>
export type SavePart = Extract<ToolPart, { type: "tool-save_rule" }>

export function Thread({
  messages,
  first,
  cards,
  say,
  busy,
  waiting,
  failed,
  retry,
}: {
  messages: RuleChatMessage[]
  /** The rule that was there before anything was said. */
  first?: React.ReactNode
  cards: Cards
  say: (text: string) => void
  busy: boolean
  /** Until the first words come back. */
  waiting: string | null
  /** The words of what went wrong, or null. */
  failed: string | null
  retry: () => void
}) {
  const last = messages.at(-1)
  const replies =
    !busy && last?.role === "assistant"
      ? last.parts.flatMap((p) =>
          p.type === "tool-suggest_replies" && p.state === "output-available"
            ? p.output.replies
            : []
        )
      : []
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller className="flex-1">
        <MessageScrollerViewport aria-label="Chat">
          <MessageScrollerContent
            className={`${column} gap-5 px-4 py-6 sm:px-6`}
          >
            {first && <MessageScrollerItem>{first}</MessageScrollerItem>}
            {messages.map((m, i) => (
              <MessageScrollerItem key={m.id}>
                <Turn
                  message={m}
                  cards={cards}
                  last={i === messages.length - 1}
                />
              </MessageScrollerItem>
            ))}
            {waiting && <Doing busy>{waiting}</Doing>}
            {replies.length > 0 && <Replies replies={replies} say={say} />}
            {failed === FREE_PLAN_USED && !busy && (
              <p className="text-sm text-problem">{failed}</p>
            )}
            {failed && failed !== FREE_PLAN_USED && !busy && (
              <p className="flex items-center gap-3 text-sm text-problem">
                No answer came back.
                <Button size="sm" variant="outline" onClick={retry}>
                  Try again
                </Button>
              </p>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

/** One message: the papers that went with it, its words, and the cards of what was done, in order. */
function Turn({
  message,
  cards,
  last,
}: {
  message: RuleChatMessage
  cards: Cards
  last: boolean
}) {
  const { papers } = cards
  if (message.role === "user") {
    const ids = cards.sentWith[message.id] ?? []
    const sent = papers.tests.filter((t) => ids.includes(t.id))
    const words = message.parts
      .map((p) => (p.type === "text" ? p.text : ""))
      .join("")
    return (
      <Message align="end" className="enter">
        <MessageContent>
          <span className="sr-only">You: </span>
          {sent.length > 0 && (
            <ul
              aria-label="Papers sent with this message"
              className="ml-auto grid w-full max-w-72 gap-1.5"
            >
              {sent.map((test) => (
                <li key={test.id}>
                  <PaperChip test={test} picture={papers.pictures[test.id]} />
                </li>
              ))}
            </ul>
          )}
          {words && (
            <Bubble align="end" variant="secondary">
              <BubbleContent className="whitespace-pre-wrap">
                {words}
              </BubbleContent>
            </Bubble>
          )}
        </MessageContent>
      </Message>
    )
  }
  return (
    <div className="grid enter grid-cols-[minmax(0,1fr)] gap-3 text-sm/6">
      <span className="sr-only">Papercheck: </span>
      {message.parts.map((part, i) => (
        <Part key={i} part={part} cards={cards} last={last} />
      ))}
    </div>
  )
}

const DOING = {
  "tool-propose_rule": "Writing the rule",
  "tool-add_check": "Adding a check",
  "tool-remove_check": "Taking a check out",
  "tool-try_rule": "Trying the rule on your papers",
  "tool-look_again": "Looking at a paper again",
  "tool-join_papers": "Putting the pages together",
  "tool-note_paper": "Noting what you said",
} as const

function Part({
  part,
  cards,
  last,
}: {
  part: RuleChatMessage["parts"][number]
  cards: Cards
  last: boolean
}) {
  const { papers } = cards
  if (part.type === "text")
    return part.text ? <p className="whitespace-pre-wrap">{part.text}</p> : null
  if (part.type === "step-start" || !part.type.startsWith("tool-")) return null
  const tool = part as ToolPart
  // The replies are shown below the conversation, only while they can be used
  if (tool.type === "tool-suggest_replies") return null
  if (tool.type === "tool-save_rule")
    return tool.state === "input-streaming" ? null : (
      <SaveCard {...cards.saving(tool)} state={cards.save(tool, last)} />
    )
  if (tool.state === "output-error")
    return (
      <Doing problem>
        {tool.errorText === FREE_PLAN_USED
          ? FREE_PLAN_USED
          : "That did not work."}
      </Doing>
    )
  if (tool.state !== "output-available") {
    // A turn that stopped half way is not still at work
    return last ? <Doing busy>{DOING[tool.type]}</Doing> : null
  }
  if (tool.type === "tool-look_again")
    return "errors" in tool.output ? null : (
      <Doing>Looked at paper {tool.output.paper} again</Doing>
    )
  if (tool.type === "tool-note_paper")
    return "errors" in tool.output ? null : (
      <Doing>
        Noted: paper {tool.output.paper}{" "}
        {tool.output.is === "fine" ? "is fine" : "has a problem"}
      </Doing>
    )
  if (tool.type === "tool-join_papers") return null
  const { output, toolCallId } = tool
  if ("errors" in output) return <Doing>Checking the rule once more</Doing>
  const newest = toolCallId === cards.newest
  return (
    <>
      {tool.type !== "tool-try_rule" && (
        <RuleCard
          definition={(newest && cards.shown) || output.definition}
          explanation={output.explanation}
          note={output.note}
          edit={newest ? cards.edit : undefined}
          earlier={!newest && cards.newest !== null}
        />
      )}
      {output.results.length > 0 && (
        <ResultsCard
          results={output.results}
          passing={output.passing}
          papers={papers.tests}
          pictures={papers.pictures}
        />
      )}
    </>
  )
}
