# Scenario and conversation files

Shared by `scripts/try-chat.mjs` (runs the conversations) and `eval.mjs` (scores them). Test design: `PLAN.md`.

## Scenarios: `scenarios.json`

A JSON list. Every path is relative to one folder of pictures, `W/pages`, which `make_pages.py` fills (the
sample pictures of the app are copied there too). One file is one page (JPEG or PNG).

```json
{
  "id": "t-total",
  "split": "test",                // "dev": used while the AI's instructions are improved. "test": run once
  "weakness": "total",            // what it is about
  "priority": 1,                  // 1 first. When money runs short, the higher numbers are dropped
  "papers": [                     // what the person shows in the chat, in this order. All with the first message
    { "name": "receipt 1.jpg", "files": ["chat_t-total_1.jpg"] }     // one paper; several files = several pages
  ],
  "person": {                     // ALL that the simulated person is told
    "goal": "…",
    "knows": ["…"],               // facts, also what is right or wrong about the papers shown
    "style": "…",
    "first_message": "…",         // sent as written, with the papers. The simple rule
    "max_turns": 6                // messages of the person, the first included
  },
  "expect": {                     // for the scorer only. NEVER given to the AI or to the simulated person
    "baseline": { },              // WorkflowDefinition: the simple rule
    "good": [ { "id": "…", "files": ["…"] } ],                       // must pass
    "bad":  [ { "id": "…", "files": ["…"], "why": "…" } ],           // must not pass
    "brought_up": { "what": "…", "words": ["regex", "…"] }           // the weak point the AI should name by itself
  }
}
```

A runner must use only `id`, `split`, `priority`, `papers` and `person`. Paper names in the chat are `name`, which
tells nothing about the paper.

## The simulated person

One model call for each of their turns after the first (same model, no tools, no pictures, temperature 0, thinking
off, at most 80 tokens). System message, exactly:

```
You play a person who is setting up a check for their papers in a chat with an assistant. You are not the assistant.
Your goal: {goal}
What you know, and nothing else:
- {knows, one line each}
How you write: {style}
Answer the assistant's last message only. At most 20 words. Do not suggest checks, fields or improvements yourself.
If you are asked something that is not in what you know, say "you decide" or "not sure".
When the rule does what you want, say "yes, save it". If there is nothing left to say, answer only DONE.
```

The user message is the conversation so far as plain text: the person's own words; the assistant's words; and for
each card one or two lines written by code (rule card: "Rule shown: " + the `explanation` sentences; results:
"Paper 2: Problem. <reason>"; quick replies: "Quick answers offered: …"). The person never sees ids, definitions
or anything under `expect`.

**Saving.** When a `tool-save_rule` part waits for approval: approve it if the rule card has been shown in an earlier
message of the assistant (the person has had a turn to react) and the person's last message does not say no;
otherwise answer it as denied. No model call. After an approval the conversation ends.

**End.** An approval, "DONE", or `max_turns` messages of the person. If nothing was saved by then, the run ends as it is.

## What the runner writes: one `<out>/<id>.json` for each run

```json
{
  "id": "t-total",
  "commit": "…",                  // of the app that ran it
  "messages": [ ],                // RuleChatMessage[] as the screen would hold them, tool parts with input and output
  "saved": null,                  // WorkflowDefinition as `save_rule` stored it, else null
  "calls": [ { "kind": "chat" | "person" | "read", "input": 0, "output": 0 } ],   // tokens of every model call
  "error": null                   // a plain sentence when the run stopped early
}
```

The scorer takes `saved`, else the definition of the newest tool output that has one (`propose_rule`, `add_check`, `remove_check` or `try_rule`).
It does not need the run's own readings: it reads the test papers itself (`eval.mjs read`).
