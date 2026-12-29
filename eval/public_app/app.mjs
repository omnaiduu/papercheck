/** Loads the app's own code, unchanged, into Node. Two things are done in memory only: the parts that exist only inside
 * Cloudflare are replaced by empty stand-ins, and the private function `matchTables` of run.ts is also exported. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const APP = resolve(import.meta.dirname, "../../app")
const { build } = createRequire(join(APP, "package.json"))("esbuild")

const plugin = {
  name: "app",
  setup(b) {
    b.onResolve({ filter: /^cloudflare:/ }, (a) => ({ path: a.path, namespace: "stub" }))
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      contents: "export class DurableObject {}; export class EmailMessage {}; export class WorkerEntrypoint {}; export const exports = {}, env = {}",
    }))
    b.onLoad({ filter: /worker\/run\.ts$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8") + "\nexport { matchTables }\n",
      loader: "ts",
    }))
    b.onLoad({ filter: /\.wasm$/ }, (a) => ({
      contents: `import { readFileSync } from "node:fs"; export default new WebAssembly.Module(readFileSync(${JSON.stringify(a.path)}))`,
    }))
  },
}

export async function loadApp() {
  const dir = mkdtempSync(join(tmpdir(), "app-"))
  try {
    await build({
      stdin: {
        resolveDir: APP,
        contents: `
          export { readPage, mergePages } from "./worker/reader"
          export { matchTables } from "./worker/run"
          export { completeJson, object, oneOf, TEXT, ModelError } from "./worker/model"
          export { PAPER_IS_DATA } from "./worker/prompts"
          export { pdfToImages, uprightAndResize, sniff } from "./worker/pdf"
          export { evaluate } from "./shared/engine"
          export { validateDefinition } from "./shared/validate"
          export { explain } from "./shared/explain"
          export { fieldsUsed, matchesNeeded, asksNeeded } from "./shared/derive"`,
      },
      bundle: true, format: "esm", platform: "node", target: "node22", outfile: join(dir, "app.mjs"), logLevel: "error",
      alias: { "@shared": join(APP, "shared") }, plugins: [plugin],
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(join(APP, "package.json"))});` },
    })
    return await import(pathToFileURL(join(dir, "app.mjs")).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
