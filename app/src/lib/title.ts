/** The browser title of a tab inside a workflow, such as "Runs · Leave requests · Papercheck". */
export function tabTitle(tab: string, matches: { loaderData?: unknown }[]) {
  const named = matches.find(
    (m): m is { loaderData: { name: string } } =>
      typeof (m.loaderData as { name?: unknown } | undefined)?.name === "string"
  )
  const name = named ? ` · ${named.loaderData.name}` : ""
  return { meta: [{ title: `${tab}${name} · Papercheck` }] }
}
