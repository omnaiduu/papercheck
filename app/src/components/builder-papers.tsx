/** A paper of the conversation: its small picture, which opens it large, and its name. */
import { useState } from "react"
import { FileTextIcon, XIcon } from "lucide-react"
import type { TestCase } from "@shared/types"
import {
  Attachment,
  AttachmentAction,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import { PaperViewer } from "@/components/result/paper-viewer"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** The picture that was made in the browser, or else the stored page. */
const sourceOf = (test: TestCase, n: number, picture?: string) =>
  n === 0 && picture ? picture : `/api/files/${test.files[n]!.id}/1`

export function PaperPicture({
  test,
  picture,
  className,
}: {
  test: TestCase
  picture?: string
  className?: string
}) {
  const [broken, setBroken] = useState(false)
  const [at, setAt] = useState(0)
  if (broken || !test.files.length)
    return (
      <span className={cn("grid place-items-center", className)}>
        <FileTextIcon className="size-4" aria-hidden />
      </span>
    )
  const pages = test.files.map((f, n) => ({
    key: f.id,
    url: sourceOf(test, n, picture),
    file: f.name,
    document: null,
  }))
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Look at ${test.name}`}
          className={cn(
            "cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className
          )}
        >
          {/* Not draggable: dropped back on the page it would be added once more */}
          <img
            src={pages[0]!.url}
            alt=""
            draggable={false}
            onError={() => setBroken(true)}
            className="size-full object-cover object-top"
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
          pages={pages}
          page={pages[at] ?? pages[0]!}
          choose={(key) => setAt(pages.findIndex((p) => p.key === key))}
          labelOf={() => test.name}
          look={null}
        />
      </DialogContent>
    </Dialog>
  )
}

export function PaperChip({
  test,
  picture,
  remove,
}: {
  test: TestCase
  picture?: string
  remove?: () => void
}) {
  return (
    <Attachment size="sm" state="done" className="w-full">
      <AttachmentMedia variant="image">
        <PaperPicture test={test} picture={picture} className="size-full" />
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={test.name}>{test.name}</AttachmentTitle>
        <AttachmentDescription>
          {(test.pages ?? test.files.length) > 1
            ? `${test.pages ?? test.files.length} pages`
            : "1 page"}
        </AttachmentDescription>
      </AttachmentContent>
      {remove && (
        <AttachmentAction
          type="button"
          aria-label={`Remove ${test.name}`}
          onClick={remove}
        >
          <XIcon />
        </AttachmentAction>
      )}
    </Attachment>
  )
}

export function ComingChip({
  name,
  error,
  drop,
}: {
  name: string
  error?: string
  drop: () => void
}) {
  return (
    <Attachment
      size="sm"
      state={error ? "error" : "uploading"}
      className="w-full"
    >
      <AttachmentMedia>
        {error ? <FileTextIcon /> : <Spinner />}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{name}</AttachmentTitle>
        {!error && <AttachmentDescription>Adding</AttachmentDescription>}
      </AttachmentContent>
      {error && (
        <AttachmentAction
          type="button"
          aria-label={`Remove ${name}`}
          onClick={drop}
        >
          <XIcon />
        </AttachmentAction>
      )}
      {error && (
        <p role="alert" className="basis-full px-2 pb-2 text-problem">
          {error}
        </p>
      )}
    </Attachment>
  )
}
