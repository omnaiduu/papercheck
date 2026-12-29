import {
  CircleHelpIcon,
  EyeOffIcon,
  MinusIcon,
  PencilIcon,
  type LucideIcon,
} from "lucide-react"
import type { Cell, CellStatus, FieldType } from "@shared/types"
import { Input } from "@/components/ui/input"
import { cellText } from "@/lib/format"
import { cn } from "@/lib/utils"
import { cellOf, printed, type ResultView } from "./view"

const looks: Record<
  Exclude<CellStatus, "found">,
  { label: string; icon: LucideIcon }
> = {
  missing: { label: "Not on the paper", icon: MinusIcon },
  unreadable: { label: "Could not be read", icon: EyeOffIcon },
  ambiguous: { label: "Can be read two ways", icon: CircleHelpIcon },
}

const firstReading = ({
  status,
  source,
  value,
}: NonNullable<Cell["original"]>) =>
  source ??
  (status === "found" ? String(value) : looks[status].label.toLowerCase())

/** One value. Choosing it shows its page. While correcting, it is a text box. */
export function Value({
  view,
  refName,
  type,
  label,
  className,
}: {
  view: ResultView
  refName: string
  type: FieldType
  label: string
  className?: string
}) {
  const cell = cellOf(view.run, refName)
  if (!cell) return <span className="text-muted-foreground">–</span>
  if (view.editing.on) return <Correction {...{ view, refName, label, cell }} />

  const look = cell.status === "found" ? null : looks[cell.status]
  const source = printed(cell, type)
  return (
    <>
      <button
        type="button"
        aria-pressed={view.shown === refName}
        title="Show on the paper"
        onClick={() => view.show(refName)}
        className={cn(
          "max-w-full rounded-sm text-left break-words underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
          look
            ? "inline-flex items-center gap-1.5 text-unsure"
            : "font-medium tabular-nums",
          className
        )}
      >
        {look && <look.icon className="size-3.5 shrink-0" aria-hidden />}
        {look?.label ?? cellText(cell.value, type)}
      </button>
      {cell.correctedBy && cell.original ? (
        <span className="block text-xs/5 text-muted-foreground">
          <PencilIcon className="mr-1 inline size-3 align-[-1px]" aria-hidden />
          Corrected by a person. First read as{" "}
          <s className="decoration-faint">{firstReading(cell.original)}</s>
        </span>
      ) : (
        source && (
          <span className="block text-xs/5 text-muted-foreground">
            Printed: {source}
          </span>
        )
      )}
    </>
  )
}

function Correction({
  view: { editing, show },
  refName,
  label,
  cell,
}: {
  view: ResultView
  refName: string
  label: string
  cell: Cell
}) {
  const start = cell.source ?? (cell.value === null ? "" : String(cell.value))
  return (
    <Input
      aria-label={`Right value for ${label}`}
      defaultValue={editing.corrections[refName] ?? start}
      placeholder={
        cell.status === "found" ? undefined : looks[cell.status].label
      }
      onFocus={() => show(refName, false)}
      onChange={(e) => {
        const typed = e.target.value.trim()
        editing.set(refName, typed && typed !== start ? typed : null)
      }}
      className={cn(
        "h-7 min-w-20 px-2",
        editing.corrections[refName] !== undefined && "border-primary"
      )}
    />
  )
}

/** Marks the values behind a problem or a doubt, and those that belong to what the mouse is on. */
export const tint = ({ touched, linked, shown }: ResultView, refName: string) =>
  cn(
    "transition-colors",
    touched.get(refName) === "problem" && "bg-problem/10",
    touched.get(refName) === "not_sure" && "bg-unsure/10",
    (linked.includes(refName) || shown === refName) && "bg-primary/15"
  )
