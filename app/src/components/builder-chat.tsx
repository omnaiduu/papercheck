/** The left half of the page where a rule is written: what was said, and the box to say more. */
import { useEffect, useRef, useState } from "react"
import {
  ArrowUpIcon,
  PlusIcon,
  ReceiptTextIcon,
  SparklesIcon,
} from "lucide-react"
import type { ChatMessage } from "@shared/types"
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
import { ACCEPT } from "@/lib/papers"
import { cn } from "@/lib/utils"

const ideas = [
  "A rental agreement passes when the deposit is no more than two months' rent and both sides have signed.",
  "A permission slip passes when a parent signed it and wrote a phone number.",
  "Everything on our purchase order must be on the delivery note, in the same quantity.",
]

export function Chat({
  messages,
  busy,
  failed,
  editing,
  say,
  retry,
  samples,
  trying,
  trySamples,
  attach,
}: {
  messages: ChatMessage[]
  busy: boolean
  failed: boolean
  editing: boolean
  say: (text: string) => void
  retry: () => void
  /** A draft with the sample receipts, which are read already. */
  samples?: boolean
  trying?: boolean
  /** Offered where a new rule is written. */
  trySamples?: () => void
  /** Example papers. Left out where they cannot be used. */
  attach?: {
    papers: React.ReactNode
    /** Null until there is a rule: the papers are read for what the rule looks at. */
    add: ((files: File[]) => void) | null
    full: boolean
  }
}) {
  const [text, setText] = useState("")
  const [noRule, setNoRule] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const submit = () => {
    const clean = text.trim()
    if (!clean || busy) return
    setText("")
    say(clean)
  }
  // A file dropped anywhere on the page, or the browser would open it and leave
  const dropped = useRef<(files: File[]) => void>(() => {})
  useEffect(() => {
    dropped.current = (files) => {
      if (attach?.add) attach.add(files)
      else if (attach) setNoRule(true)
    }
  })
  useEffect(() => {
    const take = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return
      e.preventDefault()
      if (e.type === "drop") dropped.current([...e.dataTransfer.files])
    }
    window.addEventListener("dragover", take)
    window.addEventListener("drop", take)
    return () => {
      window.removeEventListener("dragover", take)
      window.removeEventListener("drop", take)
    }
  }, [])
  const count = messages.length
  useEffect(() => {
    if (count === 0) box.current?.focus({ preventScroll: true })
  }, [count])

  return (
    <section aria-label="Write the rule" className="flex min-h-0 flex-col">
      {messages.length === 0 ? (
        <div className="flex-1 px-4 py-6 sm:px-6 lg:overflow-y-auto">
          <div className="max-w-md">
            <h1 className="text-2xl font-semibold tracking-tight">
              {samples
                ? "Three sample receipts"
                : editing
                  ? "What should change?"
                  : "What should be true of the papers?"}
            </h1>
            <p className="mt-2 text-sm/6 text-muted-foreground">
              {samples
                ? "They are invented and already read, so showing them asks nothing of the AI. See what they say about the rule, add a check, or change the rule in words."
                : editing
                  ? "Say it in plain English. The old rule stays in use until you save the new one."
                  : "Write it the way you would explain it to a new colleague. If something is unclear, you will be asked."}
            </p>
            {!editing && trySamples && (
              <div className="mt-6">
                <Button
                  variant="outline"
                  disabled={trying}
                  onClick={trySamples}
                >
                  {trying ? (
                    <Spinner />
                  ) : (
                    <ReceiptTextIcon data-icon="inline-start" />
                  )}
                  Try with sample receipts
                </Button>
                <p className="mt-2 text-xs/5 text-muted-foreground">
                  Three invented receipts, already read, to see how a rule is
                  made safer.
                </p>
              </div>
            )}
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
        </div>
      ) : (
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller className="flex-1">
            <MessageScrollerViewport aria-label="Chat">
              <MessageScrollerContent className="gap-5 px-4 py-6 sm:px-6">
                {messages.map((m, i) => (
                  <MessageScrollerItem key={i}>
                    <Message
                      align={m.role === "user" ? "end" : "start"}
                      className="enter text-sm/6"
                    >
                      {m.role === "assistant" && (
                        <SparklesIcon
                          className="mt-1 size-4 shrink-0 text-primary"
                          aria-hidden
                        />
                      )}
                      <MessageContent>
                        <div
                          className={cn(
                            "w-fit whitespace-pre-wrap",
                            m.role === "user"
                              ? "max-w-[88%] rounded-2xl rounded-br-md bg-secondary px-3.5 py-2.5"
                              : "max-w-[92%]"
                          )}
                        >
                          <span className="sr-only">
                            {m.role === "user" ? "You: " : "Papercheck: "}
                          </span>
                          {m.content}
                        </div>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ))}
                {busy && (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner className="size-3.5" />
                    Reading your rule
                  </p>
                )}
                {failed && !busy && (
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
      )}
      <form
        className="px-4 pb-4 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {noRule && !attach?.add && (
          <p role="status" className="mb-2 text-sm text-muted-foreground">
            Write your rule first. Then add example papers for it.
          </p>
        )}
        <InputGroup
          // A button that waits must not fade the whole box with the papers in it
          className="rounded-xl bg-card dark:bg-card has-disabled:[&:not(:has([popover]_:disabled))]:bg-card has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100 dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-card"
        >
          {attach?.papers && (
            <InputGroupAddon
              align="block-start"
              className="cursor-auto px-2 select-auto empty:hidden"
            >
              {attach.papers}
            </InputGroupAddon>
          )}
          <InputGroupTextarea
            ref={box}
            aria-label={messages.length ? "Your answer" : "Your rule"}
            placeholder={
              messages.length
                ? "Answer, or ask for a change"
                : editing
                  ? "For example: the manager must sign too"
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
            {attach ? (
              <InputGroupButton
                size="icon-sm"
                variant="outline"
                aria-label="Add example papers"
                title={
                  attach.full
                    ? "Three example papers are in already"
                    : "Add example papers"
                }
                disabled={attach.full}
                onClick={() =>
                  attach.add ? picker.current?.click() : setNoRule(true)
                }
              >
                <PlusIcon />
              </InputGroupButton>
            ) : (
              <span />
            )}
            <InputGroupButton
              type="submit"
              size="icon-sm"
              variant="default"
              aria-label="Send"
              disabled={!text.trim() || busy}
            >
              <ArrowUpIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {attach && (
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            aria-label="Choose example papers"
            onChange={(e) => {
              attach.add?.([...(e.target.files ?? [])])
              e.target.value = ""
            }}
          />
        )}
      </form>
    </section>
  )
}
