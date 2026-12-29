import { resolve } from "node:path"
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

const migrations = await readD1Migrations(resolve(import.meta.dirname, "migrations"))
export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      remoteBindings: false,
      miniflare: {
        bindings: { MODEL: "fake", OWNER_KEY: "test-owner-key", EMAIL_DOMAIN: "example.test", TEST_MIGRATIONS: migrations },
      },
    }),
  ],
  resolve: { alias: { "@shared": resolve(import.meta.dirname, "./shared") } },
  test: { name: "worker", include: ["test/worker/**/*.test.ts"], setupFiles: ["./test/worker/setup.ts"] },
})
