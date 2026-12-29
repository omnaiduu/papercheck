/** The values read from the papers, beside the page they came from. */
import { useState } from "react"
import {
  CircleHelpIcon,
  EyeOffIcon,
  MaximizeIcon,
  MinusIcon,
  PencilIcon,
} from "lucide-react"
import type {
  Cell,
  CellStatus,
  FieldType,
  MatchSet,
  RunDetail,
  ScalarField,
  TableField,
} from "@shared/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cellText } from "@/lib/format"
import { cn } from "@/lib/utils"

const cellLooks: Record<
  Exclude<CellStatus, "found">,
  { label: string; icon: typeof MinusIcon }
> = {
  missing: { label: "Not on the paper", icon: MinusIcon },
  unreadable: { label: "Could not be read", icon: EyeOffIcon },
  ambiguous: { label: "Can be read two ways", icon: CircleHelpIcon },
}
export const cellRef = (table: string, row: number, col: string) =>
  `${table}[${row}].${col}`

/** Values behind a problem or a doubt, by reference. */
export type Touched = Map<string, "problem" | "not_sure">

export interface Editing {
  on: boolean
  corrections: Record<string, string>
  set: (ref: string, value: string | null) => void
}

/** "212.00" says nothing that 212 does not. "GBP 212" and "(50)" do. */
const sameNumber = ({ value, source }: Cell) =>
  typeof value === "number" && Number(source?.replace(/,/g, "")) === value

const original = (cell: Pick<Cell, "status" | "source" | "value">) =>
  cell.source ??
  (cell.status === "found"
    ? String(cell.value)
    : cellLooks[cell.status].label.toLowerCase())

function Value({
  cell,
  type,
  refName,
  label,
  editing,
  compact,
}: {
  cell: Cell | undefined
  type: FieldType
  refName: string
  label: string
  editing: Editing
  compact?: boolean
}) {
  if (!cell) return <span className="text-muted-foreground">–</span>
  if (editing.on) {
    const start = cell.source ?? (cell.value === null ? "" : String(cell.value))
    return (
      <Input
        aria-label={`Right value for ${label}`}
        defaultValue={editing.corrections[refName] ?? start}
        placeholder={
          cell.status === "found" ? undefined : cellLooks[cell.status].label
        }
        onChange={(e) =>
          editing.set(
            refName,
            e.target.value.trim() === start || !e.target.value.trim()
              ? null
              : e.target.value.trim()
          )
        }
        className={cn(
          "h-7 min-w-20 px-2",
          editing.corrections[refName] !== undefined && "border-primary"
        )}
      />
    )
  }
  const shown = cellText(cell.value, type)
  const look = cell.status === "found" ? null : cellLooks[cell.status]
  return (
    <span className="block">
      {look ? (
        <span className="inline-flex items-center gap-1.5 text-unsure">
          <look.icon className="size-3.5 shrink-0" aria-hidden />
          {look.label}
        </span>
      ) : (
        <span className="font-medium tabular-nums">{shown}</span>
      )}
      {cell.correctedBy && cell.original ? (
        <span className="mt-0.5 block text-xs text-muted-foreground">
          <PencilIcon className="mr-1 inline size-3 align-[-1px]" aria-hidden />
          Corrected by a person. First read as{" "}
          <s className="decoration-faint">{original(cell.original)}</s>
        </span>
      ) : (
        cell.source !== null &&
        cell.source !== shown &&
        !sameNumber(cell) && (
          <span
            className={cn(
              "block text-xs text-muted-foreground",
              !compact && "mt-0.5"
            )}
          >
            Printed: {cell.source}
          </span>
        )
      )}
    </span>
  )
}

export function PagesAndValues({
  run,
  editing,
  touched,
}: {
  run: RunDetail
  editing: Editing
  touched: Touched
}) {
  const pages = run.files.flatMap((f) =>
    f.pages.map((p) => ({ ...p, file: f, key: `${f.id}-${p.page}` }))
  )
  const [chosen, setChosen] = useState<string | null>(null)
  // Start with the paper that holds the problem or the doubt. In a pair of papers that is mostly the later one.
  const suspect = [...touched.keys()].at(-1)?.split(".")[0]
  const page =
    pages.find((p) => p.key === chosen) ??
    pages.find((p) => p.file.document === suspect) ??
    pages[0]
  const documents = run.definition.documents
  const labelOf = (key: string | null) =>
    documents.find((d) => d.key === key)?.label ?? "Not recognised"
  const scalars = run.definition.fields.filter(
    (f): f is ScalarField => f.type !== "table"
  )
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="lg:sticky lg:top-20 lg:self-start">
        {page && (
          <figure>
            <a
              href={page.url}
              target="_blank"
              rel="noreferrer"
              className="group relative block overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={`Open ${page.file.name} in full size`}
            >
              <img
                key={page.key}
                src={page.url}
                alt={`${labelOf(page.file.document)}, page ${page.page}`}
                className="mx-auto max-h-[34rem] w-full enter object-contain object-top"
              />
              <span className="absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-black/70 text-white">
                <MaximizeIcon className="size-3.5" aria-hidden />
              </span>
            </a>
            <figcaption className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
              <span className="truncate">{page.file.name}</span>
              <span className="shrink-0">{labelOf(page.file.document)}</span>
            </figcaption>
          </figure>
        )}
        {pages.length > 1 && (
          <ul className="mt-3 flex gap-2 overflow-x-auto p-0.5">
            {pages.map((p) => (
              <li key={p.key} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={p.key === page?.key}
                  aria-label={`Show ${p.file.name}, page ${p.page}`}
                  onClick={() => setChosen(p.key)}
                  className="block overflow-hidden rounded-md border-2 border-transparent opacity-60 transition-opacity outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:opacity-100"
                >
                  <img
                    src={p.url}
                    alt=""
                    className="h-16 w-12 object-cover object-top"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {run.readings ? (
        <div className="grid content-start gap-6">
          {documents.map((doc) => {
            const fields = scalars.filter((f) =>
              f.name.startsWith(`${doc.key}.`)
            )
            const absent = run.readings!.missingDocuments.includes(doc.key)
            const first = pages.find((p) => p.file.document === doc.key)
            const isShown = page?.file.document === doc.key
            if (!absent && fields.length === 0) return null
            return (
              <section key={doc.key} aria-label={doc.label}>
                <div className="mb-1 flex h-7 items-center justify-between">
                  <h3 className="text-sm font-medium">{doc.label}</h3>
                  {first && !isShown && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-muted-foreground"
                      onClick={() => setChosen(first.key)}
                    >
                      Show page
                    </Button>
                  )}
                </div>
                {absent ? (
                  <p className="rounded-lg border border-dashed px-3.5 py-3 text-sm text-muted-foreground">
                    This paper was not sent.
                  </p>
                ) : (
                  <dl className="divide-y border-y">
                    {fields.map((f) => (
                      <div
                        key={f.name}
                        className="relative grid grid-cols-2 items-start gap-4 py-2.5 text-sm"
                      >
                        {touched.has(f.name) && (
                          <span
                            aria-hidden
                            className={cn(
                              "absolute inset-y-2 -left-3 w-0.5 rounded-full",
                              touched.get(f.name) === "problem"
                                ? "bg-problem"
                                : "bg-unsure"
                            )}
                          />
                        )}
                        <dt className="text-muted-foreground">
                          {f.description}
                          {touched.has(f.name) && (
                            <span className="sr-only">
                              {" "}
                              (part of a problem or doubt)
                            </span>
                          )}
                        </dt>
                        <dd className="min-w-0 break-words">
                          <Value
                            cell={run.readings!.cells[f.name]}
                            type={f.type}
                            refName={f.name}
                            label={f.description}
                            editing={editing}
                          />
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            )
          })}
          <Items run={run} editing={editing} touched={touched} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {run.status === "failed"
            ? "No values were saved."
            : "The values appear here when the pages have been read."}
        </p>
      )}
    </div>
  )
}

/** Lists of items: matched tables side by side, the others on their own. */
function Items({
  run,
  editing,
  touched,
}: {
  run: RunDetail
  editing: Editing
  touched: Touched
}) {
  const { readings, matches, definition } = run
  const tables = definition.fields.filter(
    (f): f is TableField => f.type === "table"
  )
  if (!readings || tables.length === 0) return null
  const find = (name: string) => tables.find((t) => t.name === name)
  const inMatch = new Set(matches.flatMap((m) => [m.from, m.to]))
  const props = { run, editing, touched }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {matches.map((m) => {
        const from = find(m.from)
        const to = find(m.to)
        return from && to ? (
          <Matched
            key={m.from + m.to}
            {...props}
            match={m}
            from={from}
            to={to}
          />
        ) : null
      })}
      {tables
        .filter((t) => !inMatch.has(t.name))
        .map((t) => (
          <div key={t.name}>
            <h3 className="mb-2 text-sm font-medium">{t.description}</h3>
            <Incomplete run={run} table={t} />
            <Grid
              heads={[{ label: t.description, span: t.columns.length }]}
              columns={t.columns.map((c) => c.description)}
            >
              {(readings.tables[t.name]?.rows ?? []).map((_, i) => (
                <TableRow key={i} className="align-top">
                  <Cells {...props} table={t} row={i} />
                </TableRow>
              ))}
            </Grid>
          </div>
        ))}
    </div>
  )
}
type ItemProps = { run: RunDetail; editing: Editing; touched: Touched }

function Grid({
  heads,
  columns,
  children,
}: {
  heads: { label: string; span: number }[]
  columns: string[]
  children: React.ReactNode
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          {heads.length > 1 && (
            <TableRow className="hover:bg-transparent">
              {heads.map((h, i) => (
                <TableHead
                  key={h.label}
                  colSpan={h.span}
                  scope="colgroup"
                  className={cn("px-3 text-xs", i > 0 && "border-l")}
                >
                  {h.label}
                </TableHead>
              ))}
            </TableRow>
          )}
          <TableRow className="hover:bg-transparent">
            {columns.map((c, i) => (
              <TableHead
                key={i}
                className={cn(
                  "h-auto px-3 py-2 align-top text-xs whitespace-normal text-muted-foreground",
                  heads.length > 1 && i === heads[0]!.span && "border-l"
                )}
              >
                {c}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  )
}
function Cells({
  run,
  table,
  row,
  editing,
  touched,
  line,
  children,
}: ItemProps & {
  table: TableField
  row: number
  line?: boolean
  children?: React.ReactNode
}) {
  return table.columns.map((c, i) => {
    const ref = cellRef(table.name, row, c.name)
    return (
      <TableCell
        key={c.name}
        className={cn(
          "min-w-24 px-3 py-2.5 align-top whitespace-normal",
          line && i === 0 && "border-l",
          touched.get(ref) === "problem" && "bg-problem/10",
          touched.get(ref) === "not_sure" && "bg-unsure/10"
        )}
      >
        <Value
          compact
          cell={run.readings!.tables[table.name]?.rows[row]?.[c.name]}
          type={c.type}
          refName={ref}
          label={`${c.description}, row ${row + 1}`}
          editing={editing}
        />
        {i === 0 && children}
      </TableCell>
    )
  })
}
function Matched({
  match,
  from,
  to,
  ...props
}: ItemProps & { match: MatchSet; from: TableField; to: TableField }) {
  const left = props.run.readings!.tables[from.name]?.rows ?? []
  const right = props.run.readings!.tables[to.name]?.rows ?? []
  const used = new Set(match.pairs.flatMap((p) => p.to))
  const spare = right.map((_, i) => i).filter((i) => !used.has(i))
  const lines = left.flatMap((_, i) => {
    const pair = match.pairs.find((p) => p.from === i)
    const targets: (number | null)[] = pair?.to.length ? pair.to : [null]
    return targets.map((t, n) => ({
      from: i,
      to: t,
      first: n === 0,
      sure: pair?.sure ?? false,
    }))
  })
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">Items side by side</h3>
      <Incomplete run={props.run} table={from} />
      <Incomplete run={props.run} table={to} />
      <Grid
        heads={[
          { label: from.description, span: from.columns.length },
          { label: to.description, span: to.columns.length },
        ]}
        columns={[...from.columns, ...to.columns].map((c) => c.description)}
      >
        {lines.map((l) => (
          <TableRow key={`${l.from}-${l.to}`}>
            {l.first ? (
              <Cells {...props} table={from} row={l.from} />
            ) : (
              <TableCell
                colSpan={from.columns.length}
                className="h-auto px-3 py-2 align-top text-xs whitespace-normal text-muted-foreground"
              >
                Same item
              </TableCell>
            )}
            {l.to === null ? (
              <TableCell
                colSpan={to.columns.length}
                className="border-l px-3 py-2.5 align-top text-muted-foreground"
              >
                No matching item
              </TableCell>
            ) : (
              <Cells {...props} table={to} row={l.to} line>
                {!l.sure && (
                  <span className="mt-0.5 block text-xs text-unsure">
                    <CircleHelpIcon
                      className="mr-1 inline size-3 align-[-1px]"
                      aria-hidden
                    />
                    May not be the same item
                  </span>
                )}
              </Cells>
            )}
          </TableRow>
        ))}
        {spare.map((i) => (
          <TableRow key={`spare-${i}`}>
            <TableCell
              colSpan={from.columns.length}
              className="px-3 py-2.5 align-top text-muted-foreground"
            >
              No matching item
            </TableCell>
            <Cells {...props} table={to} row={i} line />
          </TableRow>
        ))}
      </Grid>
    </div>
  )
}
function Incomplete({ run, table }: { run: RunDetail; table: TableField }) {
  const reading = run.readings!.tables[table.name]
  if (!reading || reading.complete) return null
  return (
    <p className="mb-2.5 flex gap-2 text-sm text-unsure">
      <EyeOffIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {table.description}: some rows may be missing. {reading.note}
    </p>
  )
}
