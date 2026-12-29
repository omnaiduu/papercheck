/** The left half of the page where a rule is written: what was said, and the box to say more. */
import { useEffect, useRef, useState } from "react"
import { ArrowUpIcon, SparklesIcon } from "lucide-react"
import type { ChatMessage } from "@shared/types"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

const ideas = [
  "A leave form passes when the days asked for match the dates and both the employee and the manager have signed.",
  "Everything on our purchase order must be on the delivery note, in the same quantity.",
  "A rental agreement passes when the deposit is no more than two months' rent and the tenant has signed.",
]

export function Chat({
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
