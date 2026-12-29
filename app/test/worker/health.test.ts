import { exports } from "cloudflare:workers"
import { expect, it } from "vitest"
it("answers the health check", async () => {
  const r = await exports.default.fetch("http://x.test/api/health")
  expect(await r.json()).toEqual({ ok: true })
})
