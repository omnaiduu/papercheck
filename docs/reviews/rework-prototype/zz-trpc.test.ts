import { createTRPCClient, httpLink, httpBatchLink, TRPCClientError } from "@trpc/client"
import { expect, it } from "vitest"
import type { AppRouter } from "../../worker/trpc/router"
import { call, ORIGIN } from "./helpers"
const jar: { cookie?: string; set?: string | null; last?: Response } = {}
const f = async (url: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(url)); const r = await call(u.pathname + u.search, { method: init?.method, headers: init?.headers, body: init?.body as BodyInit, cookie: jar.cookie })
  jar.last = r.clone() as Response; jar.set = r.headers.get("set-cookie"); return r }
const one = createTRPCClient<AppRouter>({ links: [httpLink({ url: ORIGIN + "/api/trpc", fetch: f as never })] })
const batch = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: ORIGIN + "/api/trpc", fetch: f as never })] })
it("query, typed answer, plain GET", async () => { expect(await one.workflows.list.query()).toEqual([]); expect(jar.last!.headers.get("cache-control")).toBe("no-store"); expect(jar.last!.headers.get("x-content-type-options")).toBe("nosniff") })
it("our refusals keep status, code and message", async () => {
  const e = await one.runs.get.query({ id: "nope" }).catch((x: unknown) => x) as TRPCClientError<AppRouter>
  expect([e.message, e.data?.httpStatus, e.data?.refusal]).toEqual(["This run does not exist.", 404, "not_found"])
  const o = await one.settings.get.query().catch((x: unknown) => x) as TRPCClientError<AppRouter>
  expect([o.message, o.data?.httpStatus, o.data?.refusal]).toEqual(["Only the owner can do this. Sign in first.", 401, "owner_only"])
  expect(await jar.last!.text()).not.toMatch(/stack|worker\//)
})
it("bad input is refused before our code runs", async () => {
  const e = await one.workflows.analytics.query({ id: "x", days: 999 }).catch((x: unknown) => x) as TRPCClientError<AppRouter>
  expect(e.data?.httpStatus).toBe(400); console.log(e.message)
})
it("a guest gets the cookie from a mutation", async () => {
  await one.workflows.setStatus.mutate({ id: "x", status: "live" }); expect(jar.set).toMatch(/papercheck_guest=.*HttpOnly/)
})
it("batched: two first writes of one guest", async () => {
  await Promise.all([batch.workflows.setStatus.mutate({ id: "x", status: "live" }), batch.workflows.setStatus.mutate({ id: "y", status: "live" })])
  console.log("cookies in one batch:", (jar.set ?? "").split("papercheck_guest=").length - 1)
})
it("another site is refused", async () => {
  const r = await call("/api/trpc/workflows.setStatus", { method: "POST", json: { id: "x", status: "live" }, headers: { Origin: "https://evil.test" } }); expect(r.status).toBe(403)
})
