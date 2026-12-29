import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

export interface Series {
  key: string
  label: string
  color: string
  /** Left out of the chart while every row has 0 of it. */
  rare?: boolean
}
export interface Row {
  key: string
  /** Under the bar. */
  short: string
  long: string
  values: Record<string, number>
}

/** Stacked bars, or the same numbers as a table. */
export default function StackedChart({
  title,
  rows,
  series,
  asTable,
  className,
}: {
  /** What one row is, such as "Day". */
  title: string
  rows: Row[]
  series: Series[]
  asTable: boolean
  className?: string
}) {
  if (asTable) return <Numbers title={title} rows={rows} series={series} />
  const shown = series.filter(
    (s) => !s.rare || rows.some((r) => r.values[s.key]! > 0)
  )
  const byKey = new Map(rows.map((r) => [r.key, r]))
  return (
    <ChartContainer
      config={Object.fromEntries(
        series.map(({ key, label, color }) => [key, { label, color }])
      )}
      className={cn("mt-3 aspect-auto h-60 w-full", className)}
    >
      <BarChart
        data={rows.map(({ key, values }) => ({ key, ...values }))}
        accessibilityLayer
        margin={{ left: 0, right: 0, top: 8 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="key"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={28}
          tickFormatter={(key: string) => byKey.get(key)?.short ?? ""}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          width={26}
          tickCount={4}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(key) => byKey.get(String(key))?.long}
            />
          }
        />
        <ChartLegend
          itemSorter={null}
          content={<ChartLegendContent className="justify-start pl-7" />}
        />
        {shown.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            stackId="all"
            fill={`var(--color-${s.key})`}
            stroke="var(--card)"
            strokeWidth={1.5}
            radius={2}
            maxBarSize={24}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartContainer>
  )
}

function Numbers({
  title,
  rows,
  series,
}: {
  title: string
  rows: Row[]
  series: Series[]
}) {
  return (
    <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{title}</TableHead>
            {series.map((s) => (
              <TableHead key={s.key} className="text-right">
                {s.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows
            .filter((r) => Object.values(r.values).some((n) => n > 0))
            .reverse()
            .map((r) => (
              <TableRow key={r.key} className="tabular-nums">
                <TableCell>{r.long}</TableCell>
                {series.map((s) => (
                  <TableCell key={s.key} className="text-right">
                    {r.values[s.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  )
}
