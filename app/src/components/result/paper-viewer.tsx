import { useRef, useState, type PointerEvent } from "react"
import { flushSync } from "react-dom"
import { ExternalLinkIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { Page } from "./view"

const STEPS = [1, 1.5, 2, 3]

export function PaperViewer({
  pages,
  page,
  choose,
  labelOf,
  look,
}: {
  pages: Page[]
  page: Page
  choose: (key: string) => void
  labelOf: (page: Page) => string
  /** What to look for on this page. */
  look: string | null
}) {
  return (
    <figure className="overflow-hidden rounded-xl border bg-card">
      <Sheet key={page.key} page={page} label={labelOf(page)} look={look} />
      {pages.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto border-t p-2.5">
          {pages.map((p) => (
            <li key={p.key} className="shrink-0">
              <button
                type="button"
                aria-pressed={p.key === page.key}
                aria-label={`Show ${labelOf(p)}, ${p.file}`}
                onClick={() => choose(p.key)}
                className="group flex w-20 flex-col gap-1.5 rounded-md p-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:text-foreground"
              >
                <img
                  src={p.url}
                  alt=""
                  className="h-14 w-full rounded-sm object-cover object-top paper"
                />
                <span className="w-full truncate">{labelOf(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </figure>
  )
}

/** One page: click to look closer, drag or scroll to move around. */
function Sheet({
  page,
  label,
  look,
}: {
  page: Page
  label: string
  look: string | null
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  /** Keeps the point under the mouse, or the middle, where it is. */
  const zoomTo = (next: number, at?: { clientX: number; clientY: number }) => {
    const box = frame.current!
    const rect = box.getBoundingClientRect()
    const x = at ? at.clientX - rect.left : rect.width / 2
    const y = at ? at.clientY - rect.top : rect.height / 2
    const [left, top] = [
      (box.scrollLeft + x) * (next / zoom) - x,
      (box.scrollTop + y) * (next / zoom) - y,
    ]
    flushSync(() => setZoom(next))
    box.scrollTo(left, top)
  }
  const step = (by: 1 | -1) => zoomTo(STEPS[STEPS.indexOf(zoom) + by] ?? zoom)

  const move = (e: PointerEvent) => {
    const from = drag.current
    if (!from) return
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y]
    if (!from.moved && Math.hypot(dx, dy) < 4) return
    frame.current!.scrollBy(-dx, -dy)
    drag.current = { x: e.clientX, y: e.clientY, moved: true }
  }
  return (
    <>
      <figcaption className="flex h-11 items-center gap-1 border-b pr-1.5 pl-3.5 text-sm">
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{label}</span>{" "}
          <span className="text-muted-foreground">{page.file}</span>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out"
          disabled={zoom === STEPS[0]}
          onClick={() => step(-1)}
        >
          <ZoomOutIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in"
          disabled={zoom === STEPS.at(-1)}
          onClick={() => step(1)}
        >
          <ZoomInIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" asChild>
          <a
            href={page.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${page.file} in a new tab`}
          >
            <ExternalLinkIcon />
          </a>
        </Button>
      </figcaption>
      {look && (
        <p
          role="status"
          className="border-b bg-primary/8 px-3.5 py-2 text-sm wrap-anywhere"
        >
          <span className="text-muted-foreground">Look for </span>
          {look}
        </p>
      )}
      <div
        ref={frame}
        tabIndex={0}
        role="region"
        aria-label={`${label}, page image`}
        className="max-h-[min(30rem,60svh)] min-h-60 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:max-h-[calc(100svh-17.5rem)]"
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button === 0)
            drag.current = { x: e.clientX, y: e.clientY, moved: false }
        }}
        onPointerMove={move}
        onPointerLeave={() => (drag.current = null)}
        onClick={(e) => {
          const dragged = drag.current?.moved
          drag.current = null
          if (!dragged) zoomTo(zoom === 1 ? 2 : 1, e)
        }}
      >
        <img
          src={page.url}
          alt={`${label}, ${page.file}`}
          draggable={false}
          style={{ width: `${zoom * 100}%` }}
          className={cn(
            "h-auto max-w-none enter paper select-none",
            zoom === 1 ? "cursor-zoom-in" : "cursor-grab active:cursor-grabbing"
          )}
        />
      </div>
    </>
  )
}
