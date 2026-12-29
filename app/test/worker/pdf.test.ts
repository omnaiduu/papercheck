/// <reference types="vite/client" />
import jpeg from "jpeg-js"
import { describe, expect, it } from "vitest"
import {
  PdfError,
  pdfToImages,
  sniff,
  uprightAndResize,
} from "../../worker/pdf.ts"
import pages21 from "../fixtures/pdf/21-pages.pdf?inline"
import broken from "../fixtures/pdf/broken.pdf?inline"
import formLandscape from "../fixtures/pdf/form-landscape.pdf?inline"
import onePage from "../fixtures/pdf/one-page.pdf?inline"
import password from "../fixtures/pdf/password.pdf?inline"
import phoneSideways from "../fixtures/pdf/phone-sideways.jpg?inline"
import printOnly from "../fixtures/pdf/print-only.pdf?inline"
import smallUpright from "../fixtures/pdf/small-upright.jpg?inline"
import threePages from "../fixtures/pdf/three-pages.pdf?inline"
import tinyPng from "../fixtures/pdf/tiny.png?inline"
import tinyWebp from "../fixtures/pdf/tiny.webp?inline"

const load = (dataUrl: string) =>
  new Uint8Array(Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"))
const text = (s: string) => new TextEncoder().encode(s)

function pixels(bytes: Uint8Array) {
  const image = jpeg.decode(bytes, { useTArray: true })
  const at = (x: number, y: number) => {
    const i =
      (Math.floor(y * (image.height - 1)) * image.width +
        Math.floor(x * (image.width - 1))) *
      4
    return [...image.data.subarray(i, i + 3)]
  }
  /** Share of dark pixels inside a box given in fractions of the page. */
  const ink = (x0 = 0, y0 = 0, x1 = 1, y1 = 1) => {
    let dark = 0
    let all = 0
    for (
      let y = Math.floor(y0 * image.height);
      y < Math.floor(y1 * image.height);
      y++
    )
      for (
        let x = Math.floor(x0 * image.width);
        x < Math.floor(x1 * image.width);
        x++
      ) {
        const i = (y * image.width + x) * 4
        all++
        if (image.data[i] + image.data[i + 1] + image.data[i + 2] < 300) dark++
      }
    return dark / all
  }
  return { width: image.width, height: image.height, at, ink }
}
const isRed = ([r, g, b]: number[]) => r > 200 && g < 60 && b < 60
const code = (p: Promise<unknown>) =>
  p.then(
    () => "no error",
    (e: unknown) =>
      e instanceof PdfError ? e.code : `not a PdfError: ${String(e)}`
  )

/** A one-page PDF whose drawing commands are this many MB of spaces once unpacked. */
async function unpacksTo(mb: number) {
  const zip = new CompressionStream("deflate")
  const writer = zip.writable.getWriter()
  const feed = (async () => {
    for (let i = 0; i < mb; i++)
      await writer.write(new Uint8Array(1024 * 1024).fill(32))
    await writer.close()
  })()
  const packed = Buffer.from(
    await new Response(zip.readable).arrayBuffer()
  ).toString("latin1")
  await feed
  const pdf = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R>>endobj
4 0 obj<</Filter/FlateDecode/Length ${packed.length}>>stream
${packed}
endstream endobj
trailer<</Size 5/Root 1 0 R>>
%%EOF`
  return new Uint8Array(Buffer.from(pdf, "latin1"))
}

describe("sniff", () => {
  it("knows the four accepted kinds by content", () => {
    expect(sniff(load(onePage))).toBe("application/pdf")
    expect(sniff(load(smallUpright))).toBe("image/jpeg")
    expect(sniff(load(tinyPng))).toBe("image/png")
    expect(sniff(load(tinyWebp))).toBe("image/webp")
  })
  it("finds a PDF header after a little leading junk", () => {
    expect(sniff(text("\r\n\r\n%PDF-1.7\n"))).toBe("application/pdf")
  })
  it("refuses everything else", () => {
    expect(sniff(new Uint8Array())).toBeNull()
    expect(sniff(text("<html>hello</html>"))).toBeNull()
    expect(sniff(text("GIF89a......"))).toBeNull()
    expect(sniff(text("RIFF1234WAVEfmt "))).toBeNull()
    expect(sniff(new Uint8Array([0xff, 0xd8]))).toBeNull()
    expect(sniff(text(" ".repeat(5000) + "%PDF-1.7"))).toBeNull()
  })
})

describe("pdfToImages", () => {
  it("draws a one-page PDF 1240 px wide with text on it", async () => {
    const input = load(onePage)
    const before = input.slice()
    const out = await pdfToImages(input)
    expect(out).toHaveLength(1)
    expect(out[0].mime).toBe("image/jpeg")
    expect(sniff(out[0].bytes)).toBe("image/jpeg")
    const p = pixels(out[0].bytes)
    expect(p.width).toBe(1240)
    expect(Math.abs(p.height - 1754)).toBeLessThanOrEqual(1)
    expect(Math.min(...p.at(0, 0))).toBeGreaterThan(250)
    expect(p.ink()).toBeGreaterThan(0.005)
    expect(input).toEqual(before)
  })
  it("draws three different pages in order", async () => {
    const out = await pdfToImages(load(threePages))
    expect(out).toHaveLength(3)
    const [first] = await pdfToImages(load(onePage))
    expect(out[0].bytes).toEqual(first.bytes)
    expect(out[1].bytes).not.toEqual(out[0].bytes)
    expect(out[2].bytes).not.toEqual(out[1].bytes)
  })
  it("takes another width", async () => {
    const [page] = await pdfToImages(load(onePage), { width: 620 })
    expect(pixels(page.bytes).width).toBe(620)
  })
  it("draws standard fonts that are not embedded, and filled form fields", async () => {
    const [page] = await pdfToImages(load(formLandscape))
    const p = pixels(page.bytes)
    expect(p.width).toBe(1240)
    expect(isRed(p.at(0.02, 0.98))).toBe(true)
    expect(p.ink(0.04, 0.07, 0.5, 0.11)).toBeGreaterThan(0.02)
    expect(p.ink(0.06, 0.22, 0.38, 0.25)).toBeGreaterThan(0.02)
  })
  it("opens a PDF that only restricts printing", async () => {
    expect(await pdfToImages(load(printOnly))).toHaveLength(1)
  })
  it("refuses a PDF that needs a password", async () => {
    expect(await code(pdfToImages(load(password)))).toBe("password")
  })
  it("refuses broken, empty and non-PDF files", async () => {
    expect(await code(pdfToImages(load(broken)))).toBe("broken")
    expect(await code(pdfToImages(new Uint8Array()))).toBe("broken")
    expect(await code(pdfToImages(text("not a pdf")))).toBe("broken")
  })
  it("refuses a PDF over the page limit instead of dropping pages", async () => {
    expect(await code(pdfToImages(load(pages21)))).toBe("too_many_pages")
    expect(await code(pdfToImages(load(threePages), { maxPages: 2 }))).toBe(
      "too_many_pages"
    )
    expect(
      await pdfToImages(load(pages21), { maxPages: 21, width: 200 })
    ).toHaveLength(21)
  })
  it("stops a small file that unpacks to a huge one, and recovers", async () => {
    expect(await code(pdfToImages(await unpacksTo(200)))).toBe("too_large")
    expect(await pdfToImages(load(onePage))).toHaveLength(1)
  })
  it("still works after failures and with calls at the same time", async () => {
    await code(pdfToImages(load(broken)))
    const both = await Promise.all([
      pdfToImages(load(onePage)),
      pdfToImages(load(threePages)),
    ])
    expect(both.map((x) => x.length)).toEqual([1, 3])
  })
})

describe("uprightAndResize", () => {
  it("turns a sideways phone photo upright and shrinks it to 1800 px", async () => {
    const out = await uprightAndResize(load(phoneSideways), "image/jpeg")
    expect(out.mime).toBe("image/jpeg")
    const p = pixels(out.bytes)
    expect([p.width, p.height]).toEqual([1350, 1800])
    expect(isRed(p.at(0.05, 0.03))).toBe(true)
    for (const [x, y] of [
      [0.95, 0.03],
      [0.05, 0.97],
      [0.95, 0.97],
    ])
      expect(isRed(p.at(x, y))).toBe(false)
  })
  it("leaves a small upright JPEG, PNG and WebP as they are", async () => {
    for (const [data, mime] of [
      [smallUpright, "image/jpeg"],
      [tinyPng, "image/png"],
      [tinyWebp, "image/webp"],
    ]) {
      const bytes = load(data)
      expect(await uprightAndResize(bytes, mime)).toEqual({ mime, bytes })
    }
  })
  it("handles all eight orientations", async () => {
    const source = load(phoneSideways)
    // Position of the red corner after turning, for each tag, given it is stored at the bottom left.
    const corners: Record<number, [number, number]> = {
      2: [0.97, 0.97],
      3: [0.97, 0.03],
      4: [0.03, 0.03],
      5: [0.97, 0.03],
      6: [0.03, 0.03],
      7: [0.03, 0.97],
      8: [0.97, 0.97],
    }
    const tag = source.findIndex((v, i) => v === 0x01 && source[i + 1] === 0x12)
    for (const [orientation, [x, y]] of Object.entries(corners)) {
      const bytes = source.slice()
      const little = String.fromCharCode(...bytes.subarray(0, 40)).includes(
        "II*"
      )
      const at = little
        ? bytes.findIndex((v, i) => v === 0x12 && bytes[i + 1] === 0x01) + 8
        : tag + 9
      bytes[at] = Number(orientation)
      const p = pixels((await uprightAndResize(bytes, "image/jpeg")).bytes)
      expect([orientation, isRed(p.at(x, y))]).toEqual([orientation, true])
      expect(p.width > p.height).toBe(Number(orientation) < 5)
    }
  })
  it("refuses a cut-off JPEG header", async () => {
    expect(
      await code(
        uprightAndResize(load(phoneSideways).slice(0, 60), "image/jpeg")
      )
    ).toBe("broken")
  })
})
