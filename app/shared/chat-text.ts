/** The words of a UI message. Files, tools and data in it are left where they are. */
export const textOf = ({
  parts,
}: {
  parts: { type: string; text?: unknown }[]
}) =>
  parts
    .map((p) => (p.type === "text" && typeof p.text === "string" ? p.text : ""))
    .join("")
