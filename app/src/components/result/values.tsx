import { Section } from "@/components/page"
import { Value, tint } from "./value"
import type { ResultView } from "./view"
import { cn } from "@/lib/utils"

/** The single values, under the paper they were read from. */
export function Values({ view }: { view: ResultView }) {
  const { definition, readings } = view.run
  if (!readings) return null
  return definition.documents.map((doc) => {
    const fields = definition.fields.flatMap((f) =>
      f.type !== "table" && f.name.startsWith(`${doc.key}.`) ? [f] : []
    )
    const absent = readings.missingDocuments.includes(doc.key)
    if (!absent && fields.length === 0) return null
    return (
      <Section key={doc.key} title={doc.label}>
        {absent ? (
          <p className="rounded-xl border border-dashed px-3.5 py-3 text-sm text-muted-foreground">
            This paper was not sent.
          </p>
        ) : (
          <dl className="divide-y overflow-hidden rounded-xl border bg-card">
            {fields.map((f) => (
              <div
                key={f.name}
                onMouseEnter={() => view.link([f.name])}
                onMouseLeave={() => view.link([])}
                className={cn(
                  "grid grid-cols-2 items-start gap-4 px-3.5 py-2.5 text-sm",
                  tint(view, f.name)
                )}
              >
                <dt className="text-muted-foreground">
                  {f.description}
                  {view.touched.has(f.name) && (
                    <span className="sr-only"> (behind the answer)</span>
                  )}
                </dt>
                <dd className="min-w-0">
                  <Value
                    view={view}
                    refName={f.name}
                    type={f.type}
                    label={f.description}
                  />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Section>
    )
  })
}
