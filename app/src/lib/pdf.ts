import { GlobalWorkerOptions, getDocument } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

GlobalWorkerOptions.workerSrc = workerUrl

/** Fonts, character maps and image decoders (scans often need them), served by this site and fetched only when used. */
const assets = import.meta.glob<string>(
  [
    "/node_modules/pdfjs-dist/cmaps/*.bcmap",
    "/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}",
    "/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
  ],
  { query: "?url&no-inline", import: "default" }
)
class LocalAssets {
  async fetch({ filename }: { filename: string }) {
    const key = Object.keys(assets).find((k) => k.endsWith(`/${filename}`))
    if (!key) throw new Error(`${filename} is not part of this site`)
    const response = await fetch(await assets[key]!())
    if (!response.ok) throw new Error(`Could not load ${filename}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

/** Opens a PDF. The caller draws each page and then closes it. */
export async function openPdf(file: File) {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    BinaryDataFactory: LocalAssets,
    useWorkerFetch: false,
  })
  const pdf = await task.promise
  return {
    pages: pdf.numPages,
    async draw(number: number, width: number) {
      const page = await pdf.getPage(number)
      const viewport = page.getViewport({
        scale: width / page.getViewport({ scale: 1 }).width,
      })
      const canvas = document.createElement("canvas")
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport, background: "#ffffff" }).promise
      page.cleanup()
      return canvas
    },
    close: () => task.destroy(),
  }
}
