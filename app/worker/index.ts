import { DurableObject } from "cloudflare:workers"
import { Hono } from "hono"

export class RunRunner extends DurableObject<Env> {}

const app = new Hono<{ Bindings: Env }>()
app.get("/api/health", (c) => c.json({ ok: true }))
export default { fetch: app.fetch } satisfies ExportedHandler<Env>
