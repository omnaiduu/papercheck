import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import type { Analytics } from "@shared/types"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { day } from "@/lib/format"

const series = [
  { key: "pass", label: "Pass", color: "var(--fill-pass)" },
  { key: "not_sure", label: "Not sure", color: "var(--fill-unsure)" },
  { key: "problem", label: "Problem", color: "var(--fill-problem)" },
  { key: "failed", label: "Stopped", color: "var(--fill-failed)" },
] as const
const config = Object.fromEntries(
  series.map(({ key, label, color }) => [key, { label, color }])
) satisfies ChartConfig

export default function Daily({
  days,
  asTable,
}: {
  days: Analytics["days"]
  asTable: boolean
}) {
  return asTable ? <DailyTable days={days} /> : <DailyChart days={days} />
}

function DailyChart({ days }: { days: Analytics["days"] }) {
  const shown = series.filter(
    (s) => s.key !== "failed" || days.some((d) => d.failed > 0)
  )
  return (
    <ChartContainer config={config} className="mt-3 aspect-auto h-60 w-full">
      <BarChart
        data={days}
        accessibilityLayer
        margin={{ left: 0, right: 0, top: 8 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={28}
          tickFormatter={(d: string) => day(d)}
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
            <ChartTooltipContent labelFormatter={(d) => day(String(d), true)} />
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
            stackId="day"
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

function DailyTable({ days }: { days: Analytics["days"] }) {
  return (
    <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Day</TableHead>
            {series.map((s) => (
              <TableHead key={s.key} className="text-right">
                {s.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {days
            .filter((d) => d.total > 0)
            .reverse()
            .map((d) => (
              <TableRow key={d.day} className="tabular-nums">
                <TableCell>{day(d.day, true)}</TableCell>
                {series.map((s) => (
                  <TableCell key={s.key} className="text-right">
                    {d[s.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  )
}
