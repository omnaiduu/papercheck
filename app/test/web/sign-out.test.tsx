import { fireEvent, screen } from "@testing-library/react"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { settingsQuery } from "@/lib/queries"
import { open, server } from "./setup"

beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

describe("signing out", () => {
  it("takes private things off the screen and out of memory", async () => {
    const router = await open("/settings")
    const { queryClient } = router.options.context
    await screen.findByLabelText("Email addresses")
    expect(queryClient.getQueryData(settingsQuery.queryKey)).toBeTruthy()
    await router.navigate({ to: "/workflows/$id", params: { id: "wf_leave" } })
    await screen.findByRole("heading", { level: 1, name: "Leave requests" })
    fireEvent.keyDown(screen.getByRole("button", { name: /^Owner/ }), {
      key: "Enter",
    })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }))
    expect(
      await screen.findByRole("heading", { name: "There is nothing here" })
    ).toBeTruthy()
    expect(
      screen.queryByRole("heading", { level: 1, name: "Leave requests" })
    ).toBeNull()
    expect(queryClient.getQueryData(settingsQuery.queryKey)).toBeUndefined()
  })
})
