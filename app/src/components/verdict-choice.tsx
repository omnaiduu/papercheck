import type { Verdict } from "@shared/types"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { verdictList, verdicts } from "@/components/verdict"
import { cn } from "@/lib/utils"

/** One of the three answers. With "optional", pressing the chosen one again clears it. */
export function VerdictChoice({
  value,
  onChange,
  optional,
  labelledBy,
}: {
  value: Verdict | null
  onChange: (v: Verdict | null) => void
  optional?: boolean
  labelledBy: string
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-labelledby={labelledBy}
      value={value ?? ""}
      onValueChange={(v) =>
        (v || optional) && onChange((v || null) as Verdict | null)
      }
      className="w-full"
      spacing={1.5}
    >
      {verdictList.map((v) => {
        const { icon: Icon, label, text } = verdicts[v]
        return (
          <ToggleGroupItem
            key={v}
            value={v}
            className="min-w-0 flex-1 gap-1.5 px-1 text-[0.8rem]"
          >
            <Icon className={cn(text)} aria-hidden />
            {label}
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
