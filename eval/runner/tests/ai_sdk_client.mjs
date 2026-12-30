// A conversation through the runner's local address, the way an app would hold it with the AI SDK.
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, streamText, tool, jsonSchema, stepCountIs, Output } from "ai";

const provider = createOpenAICompatible({
  name: "runner", baseURL: process.argv[2], apiKey: "dummy", includeUsage: true,
  supportsStructuredOutputs: true, // without this the schema is not sent
});
const model = provider("qwen");
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const messages = [{ role: "user", content: [
  ...Array.from({ length: 8 }, (_, i) => ({ type: "file", mediaType: "image/png", data: Buffer.concat([png, Buffer.from([i])]) })),
  { type: "text", text: "make a rule" },
] }];

const run = async (call) => {
  const saved = [];
  const tools = { save_rule: tool({
    description: "Save the rule",
    inputSchema: jsonSchema({ type: "object", properties: { title: { type: "string" } }, required: ["title"] }),
    execute: async (input) => { saved.push(input); return { saved: true }; },
  }) };
  const options = { model, system: "You write rules.", messages, tools, stopWhen: stepCountIs(3),
    onError: ({ error }) => { throw error; } };
  const result = call(options);
  const steps = await (await result).steps;
  return { calls: steps.flatMap((s) => s.toolCalls.map((c) => c.toolName)), saved, text: await (await result).text };
};

const generate = await run((o) => generateText(o));
const stream = await run((o) => streamText(o));
const { output } = await generateText({
  model, prompt: "total?",
  output: Output.object({ schema: jsonSchema({ type: "object", properties: { total: { type: "number" } }, required: ["total"] }) }),
});
console.log(JSON.stringify({ generate, stream, object: output }));
