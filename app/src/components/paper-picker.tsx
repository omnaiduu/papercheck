import { useCallback, useEffect, useRef, useState } from "react"
import { FileUpIcon, RotateCwIcon, Trash2Icon, XIcon } from "lucide-react"
import type { DocumentKind } from "@shared/types"
import { useOwner } from "@/components/owner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import type { PaperFile } from "@/lib/api"
import { plural } from "@/lib/format"
import { useIsMobile } from "@/hooks/use-mobile"
import { ACCEPT, MAX_FILES, MAX_PAGES, toPages, turnPage } from "@/lib/papers"
import { cn } from "@/lib/utils"

interface Paper {
  id: string
  name: string
  document: string | null
  /** `turns`: quarter turns made by hand. */
  pages: { file: File; url: string; turns: number }[]
  original: File
}
const AUTO = "auto"

type Sendable = Pick<Paper, "document" | "pages" | "original">
const isTurned = ({ pages }: Pick<Paper, "pages">) =>
  pages.some((page) => page.turns % 4 !== 0)

/**
 * One file for each page. The server takes 10 files, so with more pages than that the longest PDFs go whole, and the
 * server draws their pages. It would draw a page that was turned by hand the old way round, so such a PDF never goes
 * whole. Null when the papers do not fit like that.
 */
export function toSend(papers: Sendable[]): PaperFile[] | null {
  const whole = new Set<Sendable>()
  let files = papers.reduce((n, p) => n + p.pages.length, 0)
  const longest = papers
    .filter((p) => p.pages.length > 1 && !isTurned(p))
    .sort((a, b) => b.pages.length - a.pages.length)
  for (const paper of longest) {
    if (files <= MAX_FILES) break
    whole.add(paper)
    files -= paper.pages.length - 1
  }
  if (files > MAX_FILES) return null
  return papers.flatMap((paper) => {
    const { document, pages, original } = paper
    return whole.has(paper)
      ? [{ file: original, document }]
      : pages.map(({ file }) => ({ file, document }))
  })
}
const DOES_NOT_FIT = `Pages you turned are sent one by one, and only ${MAX_FILES} files fit. Take some papers out, or turn those pages back and send a PDF that is the right way up.`

/** Holds the papers a person dropped, already turned into pages. */
export function usePapers() {
  const [papers, setPapers] = useState<Paper[]>([])
  const [working, setWorking] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const now = useRef<Paper[]>([])
  const busy = useRef(false)
  /** Pages that are being turned: a second click would turn the old picture again. */
  const turning = useRef(new Set<string>())
  const set = useCallback((next: Paper[]) => {
    now.current = next
    setPapers(next)
  }, [])
  useEffect(
    () => () =>
      now.current.forEach((p) =>
        p.pages.forEach((x) => URL.revokeObjectURL(x.url))
      ),
    []
  )

  /** A paper that comes with its kind already known. */
  type Known = { file: File; document: string | null }
  const add = async (files: Known[]) => {
    if (busy.current || files.length === 0) return
    busy.current = true
    const failed: string[] = []
    for (const { file, document } of files) {
      if (now.current.length >= MAX_FILES) {
        failed.push(
          `You can send ${MAX_FILES} files at once. The rest were left out.`
        )
        break
      }
      setWorking(file.name)
      try {
        const used = now.current.reduce((n, p) => n + p.pages.length, 0)
        if (used >= MAX_PAGES) {
          failed.push(
            `You can send ${MAX_PAGES} pages at once. The rest were left out.`
          )
          break
        }
        const pages = await toPages(file, MAX_PAGES - used)
        set([
          ...now.current,
          {
            id: crypto.randomUUID(),
            name: file.name,
            document,
            original: file,
            pages: pages.map((f) => ({
              file: f,
              url: URL.createObjectURL(f),
              turns: 0,
            })),
          },
        ])
      } catch (error) {
        failed.push((error as Error).message)
      }
    }
    setProblems(failed)
    setWorking(null)
    busy.current = false
  }
  const replace = (files: Known[]) => {
    now.current.forEach((p) =>
      p.pages.forEach((x) => URL.revokeObjectURL(x.url))
    )
    set([])
    return add(files)
  }
  const remove = (id: string) => {
    now.current
      .find((p) => p.id === id)
      ?.pages.forEach((x) => URL.revokeObjectURL(x.url))
    set(now.current.filter((p) => p.id !== id))
  }
  const choose = (id: string, document: string | null) =>
    set(now.current.map((p) => (p.id === id ? { ...p, document } : p)))
  const turn = async (id: string, page: number) => {
    const old = now.current.find((p) => p.id === id)?.pages[page]
    if (!old || turning.current.has(old.url)) return
    turning.current.add(old.url)
    const file = await turnPage(old.file).finally(() =>
      turning.current.delete(old.url)
    )
    const url = URL.createObjectURL(file)
    const turned = { file, url, turns: old.turns + 1 }
    set(
      now.current.map((p) =>
        p.id === id
          ? {
              ...p,
              pages: p.pages.map((x, i) => (i === page ? turned : x)),
            }
          : p
      )
    )
    URL.revokeObjectURL(old.url)
  }
  const files = toSend(papers)
  return {
    papers,
    working,
    problems,
    add,
    replace,
    remove,
    choose,
    turn,
    clearProblems: () => setProblems([]),
    pageCount: papers.reduce((n, p) => n + p.pages.length, 0),
    files: files ?? [],
    /** Why these papers cannot be sent as they are, or null. */
    blocked: files ? null : DOES_NOT_FIT,
  }
}

const dropped = (files: FileList | null) =>
  [...(files ?? [])].map((file) => ({ file, document: null }))

export function PaperPicker({
  state,
  documents,
}: {
  state: ReturnType<typeof usePapers>
  documents: DocumentKind[]
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const { papers, working } = state
  const { owner } = useOwner()
  const phone = useIsMobile()
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void state.add(dropped(e.dataTransfer.files))
        }}
        disabled={working !== null}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input px-4 text-center text-sm transition-colors outline-none hover:border-foreground/30 hover:bg-card focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40",
          papers.length ? "py-6" : "py-14",
          over && "border-primary bg-primary/5"
        )}
      >
        {working ? (
          <Spinner className="mb-1 size-5" />
        ) : (
          <FileUpIcon
            className="mb-1 size-5 text-muted-foreground"
            aria-hidden
          />
        )}
        <span className="font-medium">
          {working
            ? `Preparing ${working}`
            : papers.length
              ? "Add more papers"
              : phone
                ? "Choose papers or take a photo"
                : "Drop papers here, or choose files"}
        </span>
        <span className="text-muted-foreground">
          PDF, JPG, PNG or WebP.
          {owner && ` Up to ${MAX_FILES} files and ${MAX_PAGES} pages.`}
        </span>
      </button>
      {!owner && (
        <p className="text-sm text-muted-foreground">
          Papers are deleted after 24 hours. Do not send private papers.
        </p>
      )}
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        aria-label="Choose papers"
        onChange={(e) => {
          void state.add(dropped(e.target.files))
          e.target.value = ""
        }}
      />

      {state.problems.length > 0 && (
        <Alert className="border-problem/30 bg-problem/5">
          <AlertDescription className="flex items-start justify-between gap-3 text-foreground">
            <span className="grid gap-1">
              {state.problems.map((p) => (
                <span key={p}>{p}</span>
              ))}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Dismiss"
              onClick={state.clearProblems}
            >
              <XIcon />
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {state.blocked && (
        <p role="alert" className="text-sm text-problem">
          {state.blocked}
        </p>
      )}

      {papers.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {papers.map((paper) => (
            <li
              key={paper.id}
              className="grid enter gap-3 p-3 sm:grid-cols-[1fr_auto] sm:items-start"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{paper.name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {plural(paper.pages.length, "page")}
                </p>
                <ul className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
                  {paper.pages.map((page, i) => (
                    <li key={page.url} className="group relative shrink-0">
                      <img
                        src={page.url}
                        alt={`Page ${i + 1} of ${paper.name}`}
                        className="h-28 w-auto min-w-16 rounded-md border bg-white object-contain"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon-xs"
                        className="absolute right-1 bottom-1 border shadow-sm"
                        aria-label={`Turn page ${i + 1} of ${paper.name}`}
                        title="Turn"
                        onClick={() => void state.turn(paper.id, i)}
                      >
                        <RotateCwIcon />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center gap-1.5">
                {documents.length > 1 && (
                  <Select
                    value={paper.document ?? AUTO}
                    onValueChange={(v) =>
                      state.choose(paper.id, v === AUTO ? null : v)
                    }
                  >
                    <SelectTrigger
                      aria-label={`What ${paper.name} is`}
                      className="flex-1 sm:w-48"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value={AUTO}>Work it out for me</SelectItem>
                      {documents.map((d) => (
                        <SelectItem key={d.key} value={d.key}>
                          {d.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${paper.name}`}
                  onClick={() => state.remove(paper.id)}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
