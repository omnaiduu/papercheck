import { expect, it, test } from "vitest"
import { parseCell } from "@shared/values"
import { check, def } from "./helpers"

test.each(["N/A", "n/a", "NA", "n.a.", "Not applicable", " N / A "])("%j is not proof that something was filled in", (source) => {
  const cell = parseCell("text", "found", source)
  expect(cell.status).toBe("ambiguous")
  expect(cell.source).toBe(source)
  expect(check(def({ present: { field: "form.city" } }), { cells: { "form.city": cell } }).verdict).toBe("not_sure")
})
it.each(["None", "Nagpur", "NATO", "Anna"])("%j stays an ordinary answer", (source) => {
  expect(parseCell("text", "found", source).status).toBe("found")
})
