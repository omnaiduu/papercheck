"""Fake OpenAI-compatible vision server. Behaviour is read from <dir>/vllm.json on every request.

{"healthy": bool, "delay": seconds, "by_id": {"item-3": "500"|"badjson"|"500once"}, "default": "ok"}
Each request is logged to <dir>/requests.jsonl. The item id is the first word of the prompt.
"""
import base64
import hashlib
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DIR = None


def conf():
    try:
        with open(os.path.join(DIR, "vllm.json")) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def requests(directory):
    try:
        with open(os.path.join(directory, "requests.jsonl")) as f:
            return [json.loads(x) for x in f]
    except FileNotFoundError:
        return []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send(200 if conf().get("healthy", True) else 503, {})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if conf().get("chat"):
            return self.chat(body)
        content = body["messages"][0]["content"]
        item = content[-1]["text"].split()[0]
        with open(os.path.join(DIR, "requests.jsonl"), "a") as f:
            f.write(json.dumps({"id": item, "images": len(content) - 1, "body_keys": sorted(body),
                                "thinking": body.get("chat_template_kwargs"),
                                "image_sha": [hashlib.sha256(base64.b64decode(c["image_url"]["url"].split(",", 1)[1]))
                                              .hexdigest() for c in content[:-1]]}) + "\n")
        c = conf()
        time.sleep(c.get("delay", 0))
        mode = c.get("by_id", {}).get(item, c.get("default", "ok"))
        if mode == "500once":
            mode = "500" if sum(r["id"] == item for r in requests(DIR)) == 1 else "ok"
        if mode == "500":
            return self.send(500, {"error": "boom"})
        answer = "{not json" if mode == "badjson" else json.dumps({"total": 1})
        self.send(200, {"choices": [{"message": {"content": answer}, "finish_reason": "stop"}],
                        "usage": {"prompt_tokens": 100, "completion_tokens": 5}})


def chat(self, body):
    """A conversation: call the first tool once, then answer in words (or in JSON if a schema is asked)."""
    with open(os.path.join(DIR, "requests.jsonl"), "a") as f:
        f.write(json.dumps({"id": "chat", "body": body}) + "\n")
    c = conf()
    time.sleep(c.get("delay", 0))
    if c.get("status"):
        return self.send(c["status"], {"error": {"message": "this model's maximum context length is 32768"}})
    message, finish = {"role": "assistant", "content": "The total is 1.", "tool_calls": []}, "stop"
    if body.get("tools") and body["messages"][-1]["role"] != "tool":
        name = body["tools"][0]["function"]["name"]
        message = {"role": "assistant", "content": None, "tool_calls": [
            {"id": "call_1", "type": "function", "function": {"name": name, "arguments": '{"title": "Totals"}'}}]}
        finish = "tool_calls"
    elif body.get("response_format"):
        message["content"] = '{"total": 1}'
    self.send(200, {"id": "chatcmpl-fake", "object": "chat.completion", "created": 1, "model": body["model"],
                    "choices": [{"index": 0, "message": message, "finish_reason": finish}],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 5, "total_tokens": 105}})


Handler.chat = chat


def serve(port, directory):
    global DIR
    DIR = directory
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    return server


if __name__ == "__main__":
    serve(int(sys.argv[1]), sys.argv[2]).serve_forever()
