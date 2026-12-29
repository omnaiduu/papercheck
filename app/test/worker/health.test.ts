import { expect, it } from "vitest"
import { call } from "./helpers"
it("answers the health check and says that the model is not real", async () => {
  expect(await (await call("/api/health")).json()).toEqual({
    ok: true,
    fake: true,
  })
})
