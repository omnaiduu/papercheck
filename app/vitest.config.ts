import { resolve } from "node:path"
import { defineConfig } from "vitest/config"

const alias = { "@": resolve(import.meta.dirname, "./src"), "@shared": resolve(import.meta.dirname, "./shared") }
export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "engine", include: ["test/engine/**/*.test.ts"], environment: "node" } },
      "./vitest.worker.config.ts",
      { resolve: { alias }, test: { name: "web", include: ["test/web/**/*.test.tsx"], environment: "jsdom" } },
    ],
  },
})
