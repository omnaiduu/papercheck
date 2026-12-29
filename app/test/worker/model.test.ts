import { describe, expect, it } from "vitest"
import { cloudflareModel } from "../../worker/model"
import { image } from "./helpers"

const request = {
  prompt: "Read it.",
  images: [image()],
  schema: { type: "object" },
  maxTokens: 100,
  tag: "read:form",
}
const answering = (run: (...args: unknown[]) => unknown, ms?: number) =>
  cloudflareModel({ run } as unknown as Ai, ms).complete(request)

describe("the Cloudflare model", () => {
  it("is asked as agreed, with the image before the text", async () => {
    let sent: unknown[] = []
    const answer = await answering(async (...args) => {
      sent = args
      return {
        choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
      }
    })
    expect(answer).toEqual({ text: "{}", finish: "stop" })
    expect(sent[0]).toBe("@cf/qwen/qwen3.8-27b")
    expect(sent[1]).toMatchObject({
      temperature: 0,
      max_tokens: 100,
      chat_template_kwargs: { enable_thinking: false },
      response_format: {
        type: "json_schema",
        json_schema: { schema: request.schema },
      },
      messages: [
        {
          role: "user",
          content: [
            {
              image_url: {
                url: expect.stringMatching(/^data:image\/png;base64,iVBOR/),
              },
            },
            { type: "text", text: "Read it." },
          ],
        },
      ],
    })
  })
  it("says when an answer was cut off", async () => {
    const cut = { message: { content: '{"a":1}' }, finish_reason: "length" }
    expect((await answering(async () => ({ choices: [cut] }))).finish).toBe(
      "length"
    )
  })
  it.each([
    ["4006: you have used up your daily free allocation", "daily_limit"],
    ["3040: Capacity temporarily exceeded", "busy"],
    ["anything else", "failed"],
  ])("tells faults apart: %s", async (message, code) => {
    await expect(
      answering(async () => {
        throw new Error(message)
      })
    ).rejects.toMatchObject({ code })
  })
  it("fails without an answer, and after too long a wait", async () => {
    await expect(answering(async () => ({}))).rejects.toMatchObject({
      code: "failed",
    })
    await expect(
      answering(() => new Promise(() => {}), 20)
    ).rejects.toMatchObject({ code: "timeout" })
  })
})
