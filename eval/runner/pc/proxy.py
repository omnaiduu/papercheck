"""Live mode: an OpenAI-compatible address on this computer, in front of the machine's gateway.

Listens on 127.0.0.1 only and takes any API key: the gateway's key stays in here. A request goes to the
gateway as a job (the same path the batch runs use), so tools, tool_choice and response_format reach the
model server unchanged. A streamed request is answered whole: the reply is sent as a few chunks once the
model has finished, with comment lines meanwhile so that the client does not give up.
"""
import json
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import direct

MAX_BODY = 64 * 1024 * 1024
LOCAL_NAMES = ("127.0.0.1", "localhost")
KEEPALIVE_S = 5.0


class Failed(Exception):
    def __init__(self, status, message, kind="runner_error"):
        super().__init__(message)
        self.status, self.body = status, {"error": {"message": message, "type": kind, "code": status}}


def upstream_failure(http, text):
    """The model server's error as an OpenAI error answer."""
    status = http if 400 <= (http or 0) < 599 else 502
    try:
        data = json.loads(text)
        message = (data["error"] if isinstance(data.get("error"), dict) else data)["message"]
    except (ValueError, TypeError, KeyError, AttributeError):
        message = str(text)
    return Failed(status, str(message), "model_server_error")


def chunks(reply, include_usage):
    """A whole chat completion as stream chunks."""
    base = {"id": reply.get("id") or "chatcmpl-live", "object": "chat.completion.chunk",
            "created": reply.get("created") or int(time.time()), "model": reply.get("model")}
    for choice in reply.get("choices") or []:
        message, index = choice.get("message") or {}, choice.get("index", 0)
        delta = {"role": "assistant"}
        if message.get("content") is not None:
            delta["content"] = message["content"]
        reasoning = message.get("reasoning") or message.get("reasoning_content")
        if reasoning:
            delta["reasoning_content"] = reasoning
        if message.get("tool_calls"):
            delta["tool_calls"] = [dict(call, index=n) for n, call in enumerate(message["tool_calls"])]
        yield dict(base, choices=[{"index": index, "delta": delta, "finish_reason": None}])
        yield dict(base, choices=[{"index": index, "delta": {}, "finish_reason": choice.get("finish_reason")}])
    if include_usage and reply.get("usage"):
        yield dict(base, choices=[], usage=reply["usage"])


class Proxy:
    def __init__(self, port, model, cfg):
        """Binds at once (OSError if the port is taken); port 0 picks a free one."""
        self.model, self.cfg = model, cfg
        self.edge = None  # set by open() when the model server is ready
        self.stopping = threading.Event()
        self.lock = threading.Lock()
        self.uploaded = set()  # images the gateway holds
        self.answered = self.failed = 0
        self.thread = None
        proxy = self

        class Handler(BaseHTTPRequestHandler):
            timeout = 120

            def log_message(self, *a):  # request contents are never logged
                pass

            def do_GET(self):
                proxy.get(self)

            def do_POST(self):
                proxy.post(self)

        class Server(ThreadingHTTPServer):
            daemon_threads = True
            request_queue_size = 128

            def handle_error(self, request, client_address):
                pass

        self.server = Server(("127.0.0.1", port), Handler)
        self.port = self.server.server_address[1]
        self.url = "http://127.0.0.1:%d/v1" % self.port

    def serve(self):
        self.thread = threading.Thread(target=self.server.serve_forever, args=(0.1,), daemon=True)
        self.thread.start()

    def open(self, edge):
        self.edge = edge

    def close(self):
        self.stopping.set()
        if self.thread:
            self.server.shutdown()
        self.server.server_close()

    # ---- requests from programs on this computer

    def reply(self, handler, status, obj, headers=()):
        data = json.dumps(obj).encode()
        try:
            handler.send_response(status)
            handler.send_header("Content-Type", "application/json")
            handler.send_header("Content-Length", str(len(data)))
            for name, value in headers:
                handler.send_header(name, value)
            handler.end_headers()
            handler.wfile.write(data)
        except OSError:
            pass

    def local(self, handler):
        """Refuse a web page that reaches this port through a name of its own (DNS rebinding)."""
        if (handler.headers.get("Host") or "").rsplit(":", 1)[0] in LOCAL_NAMES:
            return True
        self.reply(handler, 403, {"error": {"message": "only for 127.0.0.1"}})
        return False

    def get(self, handler):
        if not self.local(handler):
            return
        if handler.path == "/health":
            ready = self.edge is not None and not self.stopping.is_set()
            return self.reply(handler, 200 if ready else 503, {"ready": ready})
        if handler.path == "/v1/models":
            return self.reply(handler, 200, {"object": "list", "data": [{"id": self.model, "object": "model"}]})
        self.reply(handler, 404, {"error": {"message": "not found"}})

    def post(self, handler):
        if not self.local(handler):
            return
        if handler.path != "/v1/chat/completions":
            return self.reply(handler, 404, {"error": {"message": "only /v1/chat/completions"}})
        streaming = False
        try:
            # a web page cannot send this type to another origin without permission we never give
            if (handler.headers.get("Content-Type") or "").split(";")[0].strip() != "application/json":
                raise Failed(415, "send Content-Type: application/json")
            length = int(handler.headers.get("Content-Length") or 0)
            if not 0 < length <= MAX_BODY:
                raise Failed(413, "body too large or empty")
            try:
                body = json.loads(handler.rfile.read(length))
                if not isinstance(body["messages"], list) or not all(isinstance(m, dict) for m in body["messages"]):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                raise Failed(400, "the body must be JSON with a list of messages") from None
            if self.edge is None:
                raise Failed(503, "the model server is not ready yet", "not_ready")
            stream = bool(body.pop("stream", False))
            options = body.pop("stream_options", None) or {}
            kwargs = body.get("chat_template_kwargs") or {}
            body["chat_template_kwargs"] = dict({"enable_thinking": False}, **kwargs)
            deadline = time.time() + self.cfg["live_request_limit_s"]
            job_id = "live-" + uuid.uuid4().hex
            payload = json.dumps(body)
            self.submit(job_id, payload, deadline)
            if stream:
                handler.send_response(200)
                handler.send_header("Content-Type", "text/event-stream")
                handler.send_header("Cache-Control", "no-cache")
                handler.end_headers()
                streaming = True
            reply = self.wait(job_id, payload, deadline, handler if streaming else None)
            self.count(True)
            if not stream:
                return self.reply(handler, 200, reply)
            for chunk in chunks(reply, options.get("include_usage")):
                handler.wfile.write(b"data: %s\n\n" % json.dumps(chunk).encode())
            handler.wfile.write(b"data: [DONE]\n\n")
        except Failed as e:
            self.count(False)
            if streaming:
                try:
                    handler.wfile.write(b"data: %s\n\n" % json.dumps(e.body).encode())
                except OSError:
                    pass
            else:
                self.reply(handler, e.status, e.body, [("Retry-After", "10")] if e.status == 503 else [])
        except (OSError, ValueError):  # the program that asked went away
            self.count(False)

    def count(self, ok):
        with self.lock:
            if ok:
                self.answered += 1
            else:
                self.failed += 1

    # ---- the machine

    def check(self, deadline):
        if self.stopping.is_set():
            raise Failed(503, "the live session has ended", "session_ended")
        if time.time() >= deadline:
            raise Failed(504, "no answer in time from the model server")

    def submit(self, job_id, payload, deadline):
        """Send the images ahead, then the job. The same id again never runs twice."""
        while True:
            self.check(deadline)
            body = json.loads(payload)  # a fresh copy: uploading replaces the images in it
            kind, data = direct.upload_images(self.edge, body, self.uploaded, self.cfg) or self.edge.request(
                "/jobs", {"id": job_id, "attempt": 1, "body": body}, timeout=self.cfg["upload_timeout_s"])
            if kind == direct.OK:
                return
            if kind == direct.REFUSED and data["code"] in (400, 413):
                raise Failed(data["code"], "the gateway refused it: %s" % data.get("error"))
            if kind == direct.REFUSED and data["code"] == 409:
                self.uploaded.difference_update(data.get("missing") or [])
            elif kind == direct.WRONG_KEY:
                raise Failed(502, "the machine rejected the key")
            self.stopping.wait(self.cfg["client_poll_s"])

    def wait(self, job_id, payload, deadline, stream):
        beat = time.time()
        while True:
            self.check(deadline)
            kind, data = self.edge.request("/poll", {"ids": [job_id]})
            if kind == direct.OK:
                state = data["jobs"][job_id]
                if state["state"] == "unknown":
                    self.submit(job_id, payload, deadline)
                elif state["state"] == "done":
                    if state.get("http") != 200:
                        raise upstream_failure(state.get("http"), state.get("error"))
                    return state["reply"]
            if stream and time.time() - beat >= KEEPALIVE_S:
                stream.wfile.write(b": waiting\n\n")
                beat = time.time()
            self.stopping.wait(self.cfg["client_poll_s"])
