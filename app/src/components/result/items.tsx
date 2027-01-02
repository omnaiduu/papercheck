/** Lists of items. Rows that name the same item on different papers are side by side. */
import { useState } from "react"
import { CircleHelpIcon, EyeOffIcon } from "lucide-react"
import type { MatchSet, RunDetail, TableField } from "@shared/types"
import { Section } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { Value, tint } from "./value"
import { cellRef, documentLabel, type ResultView } from "./view"

/** One paper in the table. The first has no match: the others are compared with it. */
interface Group {
  table: TableField
  label: string
  match?: MatchSet
}
/** The row of each group, or null when it has none. A second match of the same item repeats nothing. */
interface Line {
  rows: (number | null)[]
  again: boolean
}
const rowsOf = (run: RunDetail, table: TableField) =>
  run.readings?.tables[table.name]?.rows ?? []

export function itemTables(run: RunDetail): Group[][] {
  const tables = run.definition.fields.flatMap((f) =>
    f.type === "table" ? [f] : []
  )
  const group = (name: string, match?: MatchSet): Group[] => {
    const table = tables.find((t) => t.name === name)
    if (!table) return []
    // A column the rule does not need was not read.
    const columns = table.columns.filter((c) =>
      rowsOf(run, table).some((row) => row[c.name])
    )
    const label = documentLabel(run, name.split(".")[0]!)
    return [{ table: { ...table, columns }, label, match }]
  }
  const matched = new Set(run.matches.flatMap((m) => [m.from, m.to]))
  return [
    ...[...new Set(run.matches.map((m) => m.from))].map((from) => [
      ...group(from),
      ...run.matches
        .filter((m) => m.from === from)
        .flatMap((m) => group(m.to, m)),
    ]),
    ...tables.filter((t) => !matched.has(t.name)).map((t) => group(t.name)),
  ]
}

function linesOf(run: RunDetail, groups: Group[]): Line[] {
  const [first, ...others] = groups
  const lines = rowsOf(run, first!.table).flatMap((_, row): Line[] => {
    const found = others.map(
      ({ match }) => match!.pairs.find((p) => p.from === row)?.to ?? []
    )
    const height = Math.max(1, ...found.map((to) => to.length))
    return Array.from({ length: height }, (_, n) => ({
      rows: [row, ...found.map((to) => to[n] ?? null)],
      again: n > 0,
    }))
  })
  const spare = others.flatMap(({ table, match }, i) => {
    const used = new Set(match!.pairs.flatMap((p) => p.to))
    return rowsOf(run, table).flatMap((_, row): Line[] =>
      used.has(row)
        ? []
        : [
            {
              rows: groups.map((_, g) => (g === i + 1 ? row : null)),
              again: false,
            },
          ]
    )
  })
  return [...lines, ...spare]
}

export function Items({ view, groups }: { view: ResultView; groups: Group[] }) {
  const [all, setAll] = useState(false)
  const { run, touched, editing } = view
  const lines = linesOf(run, groups)
  const matters = lines.filter(({ rows }) =>
    groups.some(({ table }, g) =>
      table.columns.some(
        (c) =>
          rows[g] !== null && touched.has(cellRef(table.name, rows[g]!, c.name))
      )
    )
  )
  const few = matters.length && lines.length > 6 ? matters : lines.slice(0, 10)
  const shown = all || editing.on ? lines : few
  const compared = groups.length > 1
  return (
    <Section
      title={compared ? "Items side by side" : groups[0]!.table.description}
      description={
        shown.length < lines.length
          ? `${few === matters ? "Only what is behind the answer" : "The first rows"}, ${shown.length} of ${lines.length}`
          : undefined
      }
      action={
        !editing.on &&
        lines.length > few.length && (
          <Button variant="outline" size="sm" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${lines.length}`}
          </Button>
        )
      }
    >
      {groups.map(({ table }) => (
        <Incomplete key={table.name} run={run} table={table} />
      ))}
      {compared ? (
        <ul className="@container divide-y overflow-hidden rounded-xl border bg-card text-sm">
          {shown.map((line) => (
            <li key={line.rows.join()} className="py-1.5">
              {groups.map((group, g) => (
                <OnePaper
                  key={group.table.name}
                  view={view}
                  group={group}
                  line={line}
                  row={line.rows[g]!}
                />
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <Plain view={view} table={groups[0]!.table} lines={shown} />
      )}
    </Section>
  )
}

/** What one paper says about an item: the paper, the name it uses, then the numbers. */
function OnePaper({
  view,
  group: { table, label, match },
  line,
  row,
}: {
  view: ResultView
  group: Group
  line: Line
  row: number | null
}) {
  const [name, ...values] = table.columns
  const sure = match?.pairs.find((p) => p.from === line.rows[0])?.sure ?? true
  const show = (c: typeof name & object, labelled: boolean) => {
    const ref = cellRef(table.name, row!, c.name)
    return (
      <div
        key={c.name}
        onMouseEnter={() => view.link([ref])}
        onMouseLeave={() => view.link([])}
        className={cn("min-w-0 rounded-md px-1.5 py-0.5", tint(view, ref))}
      >
        {labelled && (
          <span className="mr-1.5 text-xs text-muted-foreground">
            {c.description}
          </span>
        )}
        <Value
          view={view}
          refName={ref}
          type={c.type}
          label={`${c.description}, ${label}, row ${row! + 1}`}
        />
      </div>
    )
  }
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 px-3.5 py-1 @md:grid-cols-[7rem_minmax(0,1fr)]">
      <span className="py-0.5 text-muted-foreground">{label}</span>
      {row === null ? (
        <span className="px-1.5 py-0.5 text-muted-foreground">
          {line.again ? "Same item as above" : "Not on this paper"}
        </span>
      ) : (
        <div className="flex flex-col justify-between gap-x-3 @md:flex-row">
          <div className="min-w-0">
            {name && show(name, false)}
            {!sure && (
              <span className="block px-1.5 text-xs/5 text-unsure">
                <CircleHelpIcon
                  className="mr-1 inline size-3 align-[-1px]"
                  aria-hidden
                />
                May not be the same item
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-start gap-x-1 @md:justify-end">
            {values.map((c) => show(c, true))}
          </div>
        </div>
      )}
    </div>
  )
}

/** A list that is not compared with another paper. */
function Plain({
  view,
  table,
  lines,
}: {
  view: ResultView
  table: TableField
  lines: Line[]
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {table.columns.map((c) => (
              <TableHead
                key={c.name}
                className="h-auto px-3.5 py-2 text-xs font-normal whitespace-normal text-muted-foreground"
              >
                {c.description}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map(({ rows: [row] }) => (
            <TableRow key={row} className="hover:bg-transparent">
              {table.columns.map((c) => {
                const ref = cellRef(table.name, row!, c.name)
                return (
                  <TableCell
                    key={c.name}
                    onMouseEnter={() => view.link([ref])}
                    onMouseLeave={() => view.link([])}
                    className={cn(
                      "px-3.5 py-2 align-top whitespace-normal",
                      tint(view, ref)
                    )}
                  >
                    <Value
                      view={view}
                      refName={ref}
                      type={c.type}
                      label={`${c.description}, row ${row! + 1}`}
                    />
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Incomplete({ run, table }: { run: RunDetail; table: TableField }) {
  const reading = run.readings!.tables[table.name]
  if (!reading || reading.complete) return null
  return (
    <p className="mb-2.5 flex gap-2 text-sm text-unsure">
      <EyeOffIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {table.description}: some rows may be missing or read twice.{" "}
      {reading.note}
    </p>
  )
}
