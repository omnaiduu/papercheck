"""Send every request in a manifest to an OpenAI-compatible server. Standard library only.

Manifest: one JSON object per line: {"id", "images": [paths], "prompt", "schema"?, "max_tokens"?}
Each processed item gets one line appended to the results file (status "ok" or "error").
Items that already have an "ok" line are skipped. No scoring and no prompts live here.
"""
import argparse
import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


def load_manifest(path):
    items, seen = [], set()
    with open(path) as f:
        for n, line in enumerate(f, 1):
            if not line.strip():
                continue
            item = json.loads(line)
            if not isinstance(item.get("id"), str) or not isinstance(item.get("prompt"), str) \
                    or not isinstance(item.get("images"), list):
                raise ValueError("manifest line %d needs id, images, prompt" % n)
            if item["id"] in seen:
                raise ValueError("duplicate id in manifest: " + item["id"])
            seen.add(item["id"])
            items.append(item)
    return items


def read_results(path):
    """All whole records. Cuts off a half-written last line left by a killed process."""
    try:
        with open(path, "rb") as f:
            data = f.read()
    except FileNotFoundError:
        return []
    end = data.rfind(b"\n") + 1
    if end != len(data):
        with open(path, "r+b") as f:
            f.truncate(end)
    out = []
    for line in data[:end].splitlines():
        try:
            out.append(json.loads(line))
        except ValueError:
            pass
    return out


def check_schema(value, schema):
    types = {"object": dict, "array": list, "string": str, "boolean": bool, "integer": int, "number": (int, float)}
    want = types.get(schema.get("type"))
    if want and not isinstance(value, want):
        return "wrong JSON type"
    if isinstance(value, dict):
        missing = [k for k in schema.get("required", []) if k not in value]
        if missing:
            return "missing keys: " + ",".join(missing)
    return None


class Retryable(Exception):
    pass


def build_body(args, item):
    content = []
    for rel in item["images"]:
        full = os.path.join(args.images_root, rel)
        ext = os.path.splitext(full)[1].lower()
        with open(full, "rb") as f:
            content.append({"type": "image_url", "image_url": {
                "url": "data:%s;base64,%s" % (MIME.get(ext, "image/png"), base64.b64encode(f.read()).decode())}})
    content.append({"type": "text", "text": item["prompt"]})
    body = {"model": args.model, "messages": [{"role": "user", "content": content}],
            "max_tokens": item.get("max_tokens", args.max_tokens), "temperature": 0,
            "chat_template_kwargs": {"enable_thinking": False}}
    if item.get("logprobs"):
        body["logprobs"] = True
    if item.get("schema"):
        body["response_format"] = {"type": "json_schema",
                                   "json_schema": {"name": "answer", "schema": item["schema"]}}
    return body


def http_failure(code, text):
    kind = Retryable if code >= 500 or code == 429 else ValueError
    return kind("HTTP %d: %s" % (code, text))


def parse_reply(item, reply):
    try:
        choice = reply["choices"][0]
        raw = choice["message"].get("content") or ""
    except (KeyError, IndexError, TypeError, AttributeError) as e:
        raise Retryable("%s: %s" % (type(e).__name__, e))
    usage = reply.get("usage") or {}
    rec = {"raw": raw, "finish_reason": choice.get("finish_reason"),
           "reasoning": choice["message"].get("reasoning") or choice["message"].get("reasoning_content"),
           "prompt_tokens": usage.get("prompt_tokens"), "completion_tokens": usage.get("completion_tokens")}
    if item.get("logprobs"):
        # only the token and its log-probability: the rest (bytes, alternatives) would bloat the results
        content = (choice.get("logprobs") or {}).get("content") or []
        rec["logprobs"] = [{"token": t.get("token"), "logprob": t.get("logprob")} for t in content]
    if item.get("schema"):
        try:
            rec["parsed"] = json.loads(raw)
            problem = check_schema(rec["parsed"], item["schema"])
        except ValueError:
            problem = "not JSON"
        if problem:
            err = Retryable("bad answer: " + problem)
            err.record = rec
            raise err
    elif not raw:
        err = Retryable("empty answer")
        err.record = rec
        raise err
    return rec


def call(args, item):
    req = urllib.request.Request(args.url.rstrip("/") + "/v1/chat/completions",
                                 json.dumps(build_body(args, item)).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=args.timeout) as r:
            reply = json.load(r)
    except urllib.error.HTTPError as e:
        raise http_failure(e.code, e.read(2000).decode(errors="replace"))
    except (OSError, ValueError) as e:
        raise Retryable("%s: %s" % (type(e).__name__, e))
    return parse_reply(item, reply)


def run_item(args, item):
    start, rec, error, attempts = time.time(), {}, None, 0
    missing = [p for p in item["images"] if not os.path.isfile(os.path.join(args.images_root, p))]
    if missing:
        error = "missing image: " + ", ".join(missing)
    else:
        while attempts <= args.retries:
            attempts += 1
            try:
                rec, error = call(args, item), None
                break
            except Retryable as e:
                rec, error = getattr(e, "record", {}), str(e)
                if attempts <= args.retries:
                    time.sleep(args.retry_wait * attempts)
            except Exception as e:  # never lose an item
                rec, error = {}, "%s: %s" % (type(e).__name__, e)
                break
    return dict(rec, id=item["id"], status="error" if error else "ok", error=error, attempts=attempts,
                latency_s=round(time.time() - start, 3), ts=time.time())


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--manifest", required=True)
    p.add_argument("--images-root", required=True)
    p.add_argument("--results", required=True)
    p.add_argument("--url", required=True)
    p.add_argument("--model", required=True)
    p.add_argument("--concurrency", type=int, default=16)
    p.add_argument("--timeout", type=float, default=300)
    p.add_argument("--retries", type=int, default=2)
    p.add_argument("--retry-wait", type=float, default=3)
    p.add_argument("--max-tokens", type=int, default=2048)
    p.add_argument("--max-consecutive-errors", type=int, default=10)
    p.add_argument("--smoke", type=int, default=0, help="run only N pending items; all must succeed")
    args = p.parse_args(argv)

    items = load_manifest(args.manifest)
    done = {r["id"] for r in read_results(args.results) if r.get("status") == "ok"}
    pending = [i for i in items if i["id"] not in done]
    if args.smoke:
        with_images = [i for i in pending if i["images"]
                       and all(os.path.isfile(os.path.join(args.images_root, x)) for x in i["images"])]
        pending = with_images[:args.smoke]
    print("client: %d items, %d already done, %d to run" % (len(items), len(done), len(pending)), flush=True)

    lock = threading.Lock()
    state = {"row": 0, "abort": False, "ok": 0, "error": 0}
    out = open(args.results, "a")

    def work(item):
        with lock:
            aborted = state["abort"]
        if aborted:
            rec = {"id": item["id"], "status": "error", "error": "not sent: run aborted after repeated errors",
                   "attempts": 0, "ts": time.time()}
        else:
            rec = run_item(args, item)
        with lock:
            out.write(json.dumps(rec) + "\n")
            out.flush()
            os.fsync(out.fileno())
            state[rec["status"]] += 1
            if not aborted:
                # a missing file says nothing about the server's health
                if rec["status"] == "ok":
                    state["row"] = 0
                elif rec["attempts"]:
                    state["row"] += 1
                if state["row"] >= args.max_consecutive_errors:
                    state["abort"] = True
            if rec["status"] == "error":
                print("client: %s failed: %s" % (rec["id"], (rec["error"] or "")[:300]), flush=True)

    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        list(pool.map(work, pending))
    out.close()
    print("client: ok=%d error=%d" % (state["ok"], state["error"]), flush=True)
    if args.smoke:
        if not pending:
            return 0 if done else 4
        return 4 if state["error"] else 0
    if state["abort"]:
        return 3
    return 0 if state["ok"] or done else 5


if __name__ == "__main__":
    sys.exit(main())
