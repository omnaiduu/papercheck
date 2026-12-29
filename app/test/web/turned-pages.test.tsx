import { describe, expect, it } from "vitest"
import { toSend } from "@/components/paper-picker"
import "./setup"

describe("pages turned by hand", () => {
  const paper = (name: string, pages: number, turned: number[] = []) => ({
    name,
    document: "a",
    original: new File(["whole"], name),
    pages: Array.from({ length: pages }, (_, i) => ({
      url: "",
      file: new File(["x"], `${name} p${i + 1}`),
      turns: turned.includes(i) ? 1 : 0,
    })),
  })
  const names = (papers: ReturnType<typeof paper>[]) =>
    toSend(papers)?.map((f) => f.file.name)
  it("are sent as they look, and another PDF goes whole", () => {
    expect(names([paper("a.pdf", 3, [1]), paper("b.pdf", 9)])).toEqual([
      "a.pdf p1",
      "a.pdf p2",
      "a.pdf p3",
      "b.pdf",
    ])
  })
  it("are never lost silently: a set that cannot hold them is not sent", () => {
    expect(names([paper("a.pdf", 11, [4])])).toBeUndefined()
  })
  it("do not count when they were turned all the way round", () => {
    const round = paper("a.pdf", 11, [4])
    round.pages[4]!.turns = 4
    expect(names([round])).toEqual(["a.pdf"])
  })
})
