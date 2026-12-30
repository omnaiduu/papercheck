# Eval runner: one Brev GPU machine, one session, then delete

Tested against fakes, and used for one real run on 28 December 2026 (H100, 220 requests, machine deleted and confirmed).
Default machine: `massedcompute_H100`. Other types only with `--type` (`g7e.2xlarge`, `massedcompute_L40S`,
`l40s-48gb.1x`). `runner.py` never switches the type for you.

`g7e.2xlarge` (AWS, RTX PRO 6000 96 GB): $4.036/h plus 200 GB of disk (about $0.03/h), cap $4.10/h; flexible
ports; `VLLM_USE_DEEP_GEMM=0` is set. The disk size is passed with `create --stdin` (dry run tested).

## Commands (`python3 runner.py ...`)

| Command | What it does | Costs money? |
| --- | --- | --- |
| `plan` | Balance, machines, price, estimate from your manifests, maximum. Changes nothing. | No |
| `start` | Creates ONE machine, runs the session, deletes it. | **Yes** |
| `live` | Creates ONE machine and serves conversations on 127.0.0.1 until a limit or `stop`, then deletes it. | **Yes** |
| `stop` | Ends the run early and deletes the machine; works if the running process is gone. | Stops cost |
| `watch` | Picks up a recorded run after a crash, finishes it, deletes the machine. | It is what stops the cost |
| `status` | Local record, money used so far, and machine list. | No |
| `delete` | Deletes and confirms. Works with no record. `--all` removes every machine in the org. | Stops cost |
| `archive` | Puts a finished record away, so a new `start` is allowed. | No |

Exit codes: 0 all done and machine gone; 1 something failed or was not run, machine gone; 2 refused, nothing
started; **3 machine NOT confirmed deleted: delete it at https://brev.nvidia.com**; 4 ours deleted, others remain.

## How it works (direct mode, the default)

The machine runs vLLM on 127.0.0.1 behind a small gateway on port 8000. This computer opens that port with
`brev ports open NAME 8000 --protocol http --public`, then sends images and collects answers itself, so no
personal credential goes on the machine. A new random key per run protects the gateway; the machine gets only
its SHA-256; the key is kept in `state/` (mode 0600) until the machine is confirmed deleted.
Images are uploaded in pieces under 1 MB, so the size of a request does not matter to the port.

**After the port opens, `start` prints a hostname under ALLOW THIS HOST NOW.** Allow it in this session's
network settings (or allow `*.apps.run.brev.nvidia.com` beforehand, if the settings accept a wildcard: not
checked). The machine bills while waiting; after 15 minutes unreachable it is deleted.

## Live mode (conversations)

Never used on a real machine yet: everything here is tested against fakes.

    python3 runner.py plan --live --type massedcompute_L40S --max-spend 2.50 --minutes 90   # rents nothing
    mkdir -p state
    nohup setsid python3 runner.py live --confirm-spend --max-spend 2.50 --minutes 90 \
        --type massedcompute_L40S --port 8808 </dev/null >>state/live.log 2>&1 &
    tail -n 40 state/live.log      # ALLOW this host, then wait for "READY: http://127.0.0.1:8808/v1"
    python3 runner.py status       # money used so far
    python3 runner.py stop         # delete the machine
    python3 runner.py status       # must say machines: none
    python3 runner.py archive

`setsid` and `nohup` keep the run alive when the calling shell is closed or reaches its time limit; a plain
`&` does not. Set the same `PC_BREV_*` variables as for `start`. If the process dies, run
`nohup setsid python3 runner.py watch </dev/null >>state/live.log 2>&1 &`: it serves again on the same port
within the same limits. The limits are `--max-spend`, `--minutes` (from creating the machine, at least 25,
start-up included) and `PC_MAX_MINUTES` (240). Money and deletion rules are those of `start`.

**The local address** takes `POST /v1/chat/completions` (also `stream: true`: the whole answer comes as a few
chunks at the end), `tools`, `tool_choice`, `response_format` and pictures as `data:` URLs, with any API key.
It also has `GET /v1/models` and `GET /health` (503 until ready). It listens on 127.0.0.1 only; requests
must be `Content-Type: application/json` with a local `Host`. A program behind a proxy needs
`NO_PROXY=127.0.0.1,localhost`. With the AI SDK:

    createOpenAICompatible({ name: "runner", baseURL: "http://127.0.0.1:8808/v1", apiKey: "dummy",
                             supportsStructuredOutputs: true })   // without it a schema is not sent

**Server flags added for live** (vLLM 0.35.0): `--enable-auto-tool-choice --tool-call-parser qwen3_coder`
([recipe](https://recipes.vllm.ai/Qwen/Qwen3.8-27B)), `--reasoning-parser qwen3`, `--tool-strict-level function`
and `--default-chat-template-kwargs '{"enable_thinking": false}'`
([tools](https://github.com/vllm-project/vllm/blob/v0.35.0/docs/features/tool_calling.md),
[reasoning](https://github.com/vllm-project/vllm/blob/v0.35.0/docs/features/reasoning_outputs.md)),
`--enable-prefix-caching --kv-cache-dtype fp8 --max-model-len 32768 --max-num-seqs 16` and 12 pictures a request.

The strict level matters: in vLLM's source (`parser/abstract_parser.py`), without it a request with both
`tools` and `response_format` under `tool_choice: auto` is constrained to the schema alone, so no tool can be
called. With it the model may call a tool or answer in the schema. Arguments are only held to a tool's schema
if the tool says `strict: true`. With `tool_choice` naming a tool or `required`, the schema is ignored.

**What fits on 48 GB** (estimate, `pc/sizing.py`): weights 28.7 GiB, guessed 3 GiB other use, so about 280,000
tokens of KV cache at FP8: **8 conversations of the full 32k at once, or 16 of about 17k**. Beyond that vLLM
makes requests wait or recompute. All pictures of the whole history count against one request's 32k and 12
pictures: a 1240x1750 page is about 2,100 tokens, but a large photo can be up to 16,000, so make pictures
smaller before sending them.

**Only assumed, not seen running:** that this image starts with these flags on an L40S; that FP8 KV cache and
prefix caching work with this hybrid model on that card; the parser's handling of real tool calls; the
memory figures.

To run the AI SDK test: `npm i ai @ai-sdk/openai-compatible` in an empty folder, then
`PC_AI_SDK_DIR=/that/folder python3 -m pytest tests/test_live.py -q`.

## Manifest (input)

One JSON object per line: `{"id", "images": [paths], "prompt", "schema"?, "max_tokens"?}`.
Ids are unique in a manifest; paths are relative to the images root. No prompts or scoring live in the runner.

## Session plan (`--session plan.json`)

`--manifest` is the **gate**: smoke test, then all of it; every item must be `ok` (and `--gate-check CMD
results.jsonl` exit 0, if given) or nothing else runs. Then the stages, highest priority first:

    {"max_images": 15,            // optional: images allowed per request (give it if later manifests need more)
     "max_model_len": 49152,      // optional: server context in tokens; default fits the biggest request known
     "stages": [
       {"manifest": "practice.jsonl", "images_root": "img", "repeat": 3, "minutes": 20},
       {"command": ["python3", "pick.py", "{results}", "{out}"], "time_limit_s": 180,
        "then": [{"manifest": "test.jsonl"}]},
       {"manifest": "extras.jsonl"}
     ]}

(Comments are for this README only; the file is plain JSON.)

- Paths in the plan are relative to the plan file. `images_root` defaults to `--images-root`.
- `repeat: N` gives ids `id#1`..`id#N`, all of round 1 first.
- A stage starts only if the time and money left are enough (`minutes` if given, else measured speed). If not,
  it is skipped, reported `not run`, and later smaller stages are still tried.
- **Command stage.** Runs on this computer, in the plan file's folder, with no Brev or HF variables. Words may
  contain `{results}` (results folder), `{out}` (a new empty folder) and `{results:NAME}` (the results file of
  the earlier manifest whose file name without extension is NAME). Also `PC_RESULTS_DIR`, `PC_OUT_DIR`.
  With `then`: the command must write (or rewrite) every manifest listed there. Without `then`: it must write
  `{out}/queue.json`, a JSON list of manifest stages (paths relative to `{out}`; `images_root` as above).
  If it fails, takes over `time_limit_s` (default 180), or leaves nothing valid (bad JSON, missing images, too
  many images or tokens for the running server), the machine is deleted and earlier results are kept.

`choose` of `../evalkit` fits `then`: `["python3", ".../evalkit.py", "choose", "--out", ".../out",
"{results:manifest_practice}"]` with `"then": [{"manifest": ".../out/manifest_test.jsonl"}]`.

## Results (in `state/out/<run-id>/`)

- `results.jsonl` for the gate; `NN-<manifestname>-results.jsonl` for stage NN (the gate is 01).
- One line per item, in manifest order: `id`, `status` (`ok`, `error`, `not_run`), `raw`, `error`,
  `finish_reason`, `attempts`, `prompt_tokens`, `completion_tokens`, `latency_s`, `ts`.
- `summary.json` (written before each command and at the end):
  `{"outcome", "gate", "manifests": [{"manifest", "images_root", "results", "status", "requests", "repeat",
  "ok", "error", "not_run"}], "commands": [{"command", "status"}]}`. Find result files through this.
- `log.txt`: the machine's log tail. `*raw.jsonl`: every attempt.

## The one-paper paid test, in order

    export PC_BREV_BIN=/path/to/brev BREV_API_KEY=bak-proxy-injected PC_BREV_HOME=/path/to/brev-home
    python3 -m pytest tests -q                                   # about 15 minutes
    python3 runner.py plan --max-spend 3.50 --manifest one.jsonl --images-root IMAGES
    python3 runner.py delete                                     # safe when nothing exists
    # owner approves; auto-recharge OFF; schedule a check for 90 minutes later
    python3 runner.py start --confirm-spend --max-spend 3.50 --manifest one.jsonl --images-root IMAGES
    # allow the printed hostname when asked
    python3 runner.py status                                     # must say machines: none
    python3 runner.py archive

`plan` says so if the type has no capacity. Run `start` in a shell that will not be cut off (Ctrl-C or a closed
terminal deletes the machine). If the computer running it restarts: `python3 runner.py watch`.

## Money

- Watch stops the machine so that run time plus 20 minutes for deleting stays within `--max-spend`.
- At $3.756/h the smallest accepted `--max-spend` is $2.83 (25 minutes running plus 20 reserved). $3.50 gives
  36 minutes, which is tight if pull and model download are slow; $4.50 gives 52 minutes.
- One paper is expected to take about 25 minutes, mostly start-up: about $1.60 (guess).
- **If this container dies, the machine bills until someone deletes it.** The machine cannot delete itself
  (no Brev key on it). Limits that do work: auto-recharge OFF, so the balance is the ceiling (Brev docs say
  non-stoppable machines are deleted when credits run out: documented, not tested); a scheduled check that
  runs `runner.py delete`; the owner's own `brev ls` / console. A "reaper" process deletes at the time limit
  if only `watch` dies.

## What could go wrong on the first real run

| Risk | State | What happens |
| --- | --- | --- |
| `massedcompute_H100` has no capacity (it had none on the last read) | tested, live read | `start` refuses, nothing is spent |
| Brev HTTP ports may not work on massedcompute (console says "Fixed ports"; one third-party project uses them) | unknown | port fails or host never answers; machine deleted |
| Gateway must listen on 0.0.0.0, and the firewall rule `ufw allow in on wt0` | third-party docs, guess | host never answers; machine deleted |
| Port address may add a sign-in page or a request time limit | unknown; requests are submit/poll, so none lasts long | reported; machine deleted |
| H100 speed, context room (about 400,000 KV tokens), boot and download times | estimates | stages may not fit; reported `not run` |

Fallbacks: `--type l40s-48gb.1x` (flexible ports, $1.74/h, much slower), or the older file-store mode
`--transport hf:OWNER/DATASET --machine-token-file FILE` (private HF dataset with a fine-grained token that can
only read and write that dataset; one manifest only, no session plan).

## Private file transfer check

For an approved private Hugging Face dataset, supply `PC_HF_CONTROLLER_TOKEN` and `PC_HF_MACHINE_TOKEN` through secret settings. The second must be a temporary token restricted to reading and writing just this dataset. A live rental embeds it in the startup script, which the provider can retain. Revoke it after the run. Never use an account-wide token on the machine.

From `eval/runner`, run `python3 runner.py check-store --transport hf:OWNER/DATASET`. Both credentials must see a private dataset. The command leaves two small random markers under `checks/`. It verifies transfer in both directions from the controller, uses no test papers and requests no GPU. It cannot verify access from a future GPU.

With separate spending approval, `start --transport hf:OWNER/DATASET` uses the same check before uploading the bundle and requesting a machine. This mode supports one manifest. It does not depend on the public HTTP port or SSH.

## Sizing

Server context = the biggest request (images read from the files at one token per 32x32 pixels, plus prompt and
`max_tokens`), at least 16,384. Requests at once = 32, lowered so that typical use fits 80% of the KV room: 15
pages of 1240x1750 keep about 8; 15 very large pages keep 2. All estimates.

## Settings (environment, all optional)

`PC_MAX_PRICE`, `PC_MODEL`, `PC_IMAGE`, `PC_CONCURRENCY`, `PC_MAX_MINUTES`, `PC_PORT_LIMIT_S`,
`PC_ALLOW_LIMIT_S`, `PC_READY_LIMIT_S`, `PC_KV_TOKENS`. Full list: `DEFAULTS` in `pc/controller.py`.

## Tests

Need the real `brev` binary (default `../../brev-research/bin/brev`) and shellcheck (`PC_SHELLCHECK`). The CLI
talks only to a local fake; the test environment blocks every other address. (`brev balance` is newer than
tag v0.6.337: build the CLI from the main branch.) `tools/gen_fixtures.go` made
`tests/fixtures/*.bin`.
