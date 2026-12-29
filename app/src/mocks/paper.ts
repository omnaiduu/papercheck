/** Draws an invented paper as an SVG image, so mock runs have something to look at. */
export interface Paper {
  org: string
  title: string
  lines?: [string, string][]
  text?: string[]
  table?: { head: string[]; rows: string[][] }
  signatures?: [string, string | null][]
  tilt?: number
  /** Hides part of the table, like a thumb or a stain would. */
  smudge?: { x: number; y: number }
}
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

export function drawPaper(p: Paper) {
  let y = 96
  const out: string[] = []
  const t = (x: number, text: string, extra = "") =>
    out.push(`<text x="${x}" y="${y}" ${extra}>${esc(text)}</text>`)
  t(70, p.org, 'font-size="19" fill="#555"')
  y += 52
  t(70, p.title, 'font-size="34" font-weight="700"')
  y += 24
  out.push(`<path d="M70 ${y}H730" stroke="#222" stroke-width="2"/>`)
  y += 48
  for (const [k, v] of p.lines ?? []) {
    t(70, k, 'font-size="18" fill="#666"')
    t(330, v, 'font-size="21" font-family="Georgia,serif" fill="#1b2a55"')
    out.push(`<path d="M330 ${y + 9}H730" stroke="#ccc"/>`)
    y += 46
  }
  for (const line of p.text ?? []) {
    t(70, line, 'font-size="18.5" fill="#333"')
    y += 32
  }
  if (p.table) {
    y += 18
    const { head, rows } = p.table
    const x = (i: number) => (i === 0 ? 82 : 730 - (head.length - i) * 125 + 20)
    out.push(
      `<rect x="70" y="${y - 26}" width="660" height="40" fill="#e9e9e4"/>`
    )
    head.forEach((h, i) => t(x(i), h, 'font-size="16.5" font-weight="700"'))
    for (const row of rows) {
      y += 42
      row.forEach((c, i) => t(x(i), c, 'font-size="18"'))
      out.push(`<path d="M70 ${y + 14}H730" stroke="#d4d4cf"/>`)
    }
    y += 50
  }
  y = Math.max(y + 50, 900)
  ;(p.signatures ?? []).forEach(([label, name], i) => {
    const x = 70 + i * 350
    out.push(`<path d="M${x} ${y}h280" stroke="#444"/>`)
    if (name)
      out.push(
        `<text x="${x + 24}" y="${y - 12}" font-size="36" font-style="italic" font-family="'Snell Roundhand','Segoe Script','URW Chancery L',Georgia,cursive" fill="#22357a">${esc(name)}</text>`
      )
    out.push(
      `<text x="${x}" y="${y + 26}" font-size="16" fill="#666">${esc(label)}</text>`
    )
  })
  const smudge = p.smudge
    ? `<ellipse cx="${p.smudge.x}" cy="${p.smudge.y}" rx="120" ry="34" fill="#a98f6c" opacity=".93"/>`
    : ""
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1100" width="1240" height="1705" font-family="Helvetica,Arial,sans-serif" fill="#222"><rect width="800" height="1100" fill="#d9d8d3"/><g transform="rotate(${p.tilt ?? 0} 400 550)"><rect x="14" y="14" width="772" height="1072" fill="#fbfaf5"/>${out.join("")}${smudge}</g></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
