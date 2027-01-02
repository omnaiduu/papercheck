import { bindings, defineConfig, exports, triggers } from "cf/config"
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" }

export default defineConfig(({ mode }) => ({
  worker: {
    name: "papercheck",
    compatibilityDate: "2026-12-17",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    observability: { enabled: true },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/workflows/*/run"],
    },
    /** The first address stays: it was shared. */
    workersDev: true,
    domains: mode === "production" ? ["papercheck.omnaidu.com"] : [],
    /** Deletes what visitors made after 24 hours. */
    triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })],
    env: {
      DB: bindings.d1({ name: "papercheck" }),
      FILES: bindings.r2({ name: "papercheck-files" }),
      AI: bindings.ai(),
      EMAIL: bindings.sendEmail(),
      /** "cloudflare" calls Workers AI. "fake" replays known answers for the sample papers, for local work and tests. */
      MODEL: bindings.text(
        (mode === "development" ? "fake" : "cloudflare") as string
      ),
      PAGES_PER_DAY: bindings.text("40" as string),
      EMAIL_DOMAIN: bindings.text(
        (mode === "production" ? "papers.omnaidu.com" : "") as string
      ),
      OWNER_KEY: bindings.secret(),
    },
    exports: { RunRunner: exports.durableObject({ storage: "sqlite" }) },
  },
}))
