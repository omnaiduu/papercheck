/** The example papers in the box where one writes: picture, name, how far it is, and the person's mark. */
import {
  ArrowDownIcon,
  FileTextIcon,
  SearchCheckIcon,
  XIcon,
} from "lucide-react"
import { useState } from "react"
import type { DocumentKind, TestCase } from "@shared/types"
import {
  Attachment,
  AttachmentAction,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import { PaperViewer } from "@/components/result/paper-viewer"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { verdicts } from "@/components/verdict"
import type { Coming, Examples } from "@/hooks/use-examples"
import { unfinished } from "@/lib/queries"
import { cn } from "@/lib/utils"

export function Papers({
  state,
  documents,
  samples,
  owner,
  /** Whether something still has to be read before there is anything to show. */
  unread,
  onFind,
  onSee,
  onSayKind,
}: {
  state: Examples
  documents: DocumentKind[]
  samples: boolean
  owner: boolean
  unread: boolean
  onFind: () => void
  /** Goes to what the papers say about the rule, once there is something. */
  onSee?: () => void
  onSayKind: (paper: Coming, document: string) => void
}) {
  const { tests, coming, doing } = state
  if (!tests.length && !coming.length && !state.problem) return null
  const unmarked = tests.some((t) => t.expected === "not_sure")
  const busy = doing !== null || state.reading || coming.some(isOnItsWay)

  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)] gap-2 text-left font-normal text-foreground">
      <ul
        aria-label="Example papers"
        className="grid max-h-[38svh] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto"
      >
        {tests.map((test) => (
          <li key={test.id}>
            <Stored
              test={test}
              picture={state.pictures[test.id]}
              read={state.examples.some((x) => x.testId === test.id)}
              samples={samples}
              locked={doing !== null}
              mark={(v) => void state.mark(test.id, v)}
              remove={() => void state.remove(test.id)}
            />
          </li>
        ))}
        {coming.map((paper) => (
          <li key={paper.key}>
            <Attachment
              size="sm"
              state={paper.state === "error" ? "error" : "uploading"}
              className="w-full"
            >
              <AttachmentMedia>
                {paper.state === "adding" ? <Spinner /> : <FileTextIcon />}
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{paper.name}</AttachmentTitle>
                {paper.state !== "error" && (
                  <AttachmentDescription>
                    {paper.state === "adding" ? "Adding" : "What is it?"}
                  </AttachmentDescription>
                )}
              </AttachmentContent>
              {paper.state !== "adding" && (
                <AttachmentAction
                  type="button"
                  aria-label={`Remove ${paper.name}`}
                  onClick={() => state.drop(paper.key)}
                >
                  <XIcon />
                </AttachmentAction>
              )}
              {paper.error && (
                <p role="alert" className="basis-full px-2 pb-2 text-problem">
                  {paper.error}
                </p>
              )}
              {paper.state === "kind" && (
                <div className="basis-full px-2 pb-2">
                  <Select onValueChange={(v) => onSayKind(paper, v)}>
                    <SelectTrigger
                      size="sm"
                      className="w-full"
                      aria-label={`What ${paper.name} is`}
                    >
                      <SelectValue placeholder="Choose the kind of paper" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {documents.map((d) => (
                        <SelectItem key={d.key} value={d.key}>
                          {d.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </Attachment>
          </li>
        ))}
      </ul>

      {state.problem && (
        <p role="alert" className="text-sm text-problem">
          {state.problem}
        </p>
      )}
      {!owner && tests.length > 0 && !samples && (
        <p className="text-xs text-muted-foreground">
          Papers are deleted after 24 hours. Do not send private papers.
        </p>
      )}

      {onSee && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          // Beside each other on a wide screen, so no way there is needed
          className="lg:hidden"
          onClick={onSee}
        >
          <ArrowDownIcon data-icon="inline-start" />
          See what the rule says
        </Button>
      )}

      {tests.length > 0 && (unread || doing === "find") && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button
            type="button"
            size="sm"
            disabled={unmarked || busy}
            aria-describedby="find-hint"
            onClick={onFind}
          >
            {doing === "find" ? (
              <Spinner />
            ) : (
              <SearchCheckIcon data-icon="inline-start" />
            )}
            Find safer checks
          </Button>
          <p
            id="find-hint"
            aria-live="polite"
            className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground"
          >
            {doing === "find"
              ? "Reading your papers"
              : unmarked
                ? "First say for each paper whether it is fine."
                : "The AI reads your papers."}
          </p>
        </div>
      )}
      {unmarked && !unread && (
        <p className="text-xs text-muted-foreground">
          Say for each paper whether it is fine, to see the results.
        </p>
      )}
    </div>
  )
}

const isOnItsWay = (c: Coming) => c.state === "adding"

function Stored({
  test,
  picture,
  read,
  samples,
  locked,
  mark,
  remove,
}: {
  test: TestCase
  picture?: string
  read: boolean
  samples: boolean
  locked: boolean
  mark: (as: "pass" | "problem") => void
  remove: () => void
}) {
  const [broken, setBroken] = useState(false)
  const src = picture ?? (test.files[0] && `/api/files/${test.files[0].id}/1`)
  const reading = test.lastRun !== null && unfinished(test.lastRun)
  const failed = test.lastRun?.status === "failed"
  return (
    <Attachment
      size="sm"
      state={failed ? "error" : reading ? "processing" : "done"}
      className="w-full"
    >
      <AttachmentMedia variant={src && !broken ? "image" : "icon"}>
        {src && !broken ? (
          <Look test={test} src={src} onError={() => setBroken(true)} />
        ) : (
          <FileTextIcon />
        )}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={test.name}>{test.name}</AttachmentTitle>
        <AttachmentDescription aria-live="polite">
          {reading
            ? "Reading"
            : failed
              ? "Could not be read"
              : !read
                ? "Not read yet"
                : samples
                  ? "Sample, already read"
                  : "Read"}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentAction
        type="button"
        aria-label={`Remove ${test.name}`}
        disabled={locked}
        onClick={remove}
        className="mr-1.5"
      >
        <XIcon />
      </AttachmentAction>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label={`Is ${test.name} fine?`}
        disabled={locked}
        value={test.expected === "not_sure" ? "" : test.expected}
        // A second click on the chosen one would leave none chosen, which is not an answer
        onValueChange={(v) => v && mark(v as "pass" | "problem")}
        className="w-full basis-full px-1.5 pb-1.5"
      >
        {(["pass", "problem"] as const).map((v) => {
          const { icon: Icon, text } = verdicts[v]
          return (
            <ToggleGroupItem key={v} value={v} className="flex-1 gap-1 text-xs">
              <Icon className={cn(text)} aria-hidden />
              {v === "pass" ? "Fine" : "Has a problem"}
            </ToggleGroupItem>
          )
        })}
      </ToggleGroup>
    </Attachment>
  )
}

/** The small picture of a paper, which opens it large. */
function Look({
  test,
  src,
  onError,
}: {
  test: TestCase
  src: string
  onError: () => void
}) {
  const [page, file] = [test.id, test.files[0]?.name ?? test.name]
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Look at ${test.name}`}
          className="size-full cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {/* Not draggable: dropped back on the page it would be added once more */}
          <img
            src={src}
            alt=""
            draggable={false}
            onError={onError}
            className="size-full object-cover"
          />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[95svh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl"
        // It is apart on the screen but not for React: a click would put the cursor into the chat box
        onClick={(e) => e.stopPropagation()}
      >
        <DialogTitle className="truncate pr-8">{test.name}</DialogTitle>
        <PaperViewer
          pages={[{ key: page, url: src, file, document: null }]}
          page={{ key: page, url: src, file, document: null }}
          choose={() => {}}
          labelOf={() => test.name}
          look={null}
        />
      </DialogContent>
    </Dialog>
  )
}
