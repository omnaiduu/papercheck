"""Runs on the GPU machine. The only thing reachable from outside. Standard library only.

Every request needs the run's key (only its SHA-256 is on the machine). Four paths:
  POST /blob    {"sha", "part", "parts", "data"}: one piece of an image, so no request is large
  GET  /status  stage, failure reason and the end of the job log
  POST /jobs    {"id", "attempt", "body"}: queue one chat request for the model server
  POST /poll    {"ids": [...]}: state and reply of queued requests
Each call returns at once, so a proxy's request time limit does not matter, and sending the same
id and attempt again returns the stored answer instead of running it twice.
The model server listens on 127.0.0.1 only; none of its other paths can be reached.
"""
import hashlib
import hmac
import json
import os
import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 64 * 1024 * 1024


def read(path, tail=0):
    try:
        with open(path, "rb") as f:
            if tail:
                f.seek(max(0, os.path.getsize(path) - tail))
            return f.read().decode(errors="replace").strip()
    except OSError:
        return ""


class Gateway:
    def __init__(self, env):
        self.key_sha = env["PC_KEY_SHA256"]
        self.run_id, self.work, self.model = env["PC_RUN_ID"], env["PC_WORK"], env["PC_MODEL"]
        self.upstream = "http://127.0.0.1:%s/v1/chat/completions" % env["PC_VLLM_PORT"]
        self.timeout = float(env["PC_REQUEST_TIMEOUT"])
        self.pool = ThreadPoolExecutor(int(env["PC_CONCURRENCY"]))
        self.lock = threading.Lock()
        self.jobs, self.blobs, self.pieces = {}, {}, {}
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # loopback only

    def status(self):
        stage = read(os.path.join(self.work, "stage"))
        return {"run_id": self.run_id, "stage": stage, "ready": stage == "serving",
                "reason": read(os.path.join(self.work, "reason")),
                "log": read(os.path.join(self.work, "log.txt"), 6000)}

    def blob(self, req):
        sha, part, parts = str(req["sha"]), int(req["part"]), int(req["parts"])
        with self.lock:
            if sha not in self.blobs:
                have = self.pieces.setdefault(sha, {})
                have[part] = str(req["data"])
                if len(have) == parts:
                    data = "".join(have[i] for i in range(parts))
                    del self.pieces[sha]
                    if hashlib.sha256(data.encode()).hexdigest() != sha:
                        raise ValueError("damaged upload")
                    self.blobs[sha] = data
        return {}

    def submit(self, req):
        job_id, attempt, body = str(req["id"]), int(req["attempt"]), dict(req["body"])
        with self.lock:
            job = self.jobs.get(job_id)
            if job and job["attempt"] >= attempt:
                return {"state": job["state"]}
            missing = []
            for message in body.get("messages") or []:
                for part in message["content"] if isinstance(message.get("content"), list) else []:
                    url = (part.get("image_url") or {}).get("url", "")
                    if url.startswith("pc-blob:"):
                        if url[8:] in self.blobs:
                            part["image_url"]["url"] = self.blobs[url[8:]]
                        else:
                            missing.append(url[8:])
            if missing:
                return {"missing": missing}
            job = self.jobs[job_id] = {"state": "queued", "attempt": attempt}
        body.update(model=self.model, stream=False)
        self.pool.submit(self.work_one, job, json.dumps(body).encode())
        return {"state": "queued"}

    def work_one(self, job, data):
        job["state"] = "running"
        try:
            req = urllib.request.Request(self.upstream, data, {"Content-Type": "application/json"})
            with self.opener.open(req, timeout=self.timeout) as r:
                result = {"http": r.status, "reply": json.load(r)}
        except urllib.error.HTTPError as e:
            result = {"http": e.code, "error": e.read(2000).decode(errors="replace")}
        except Exception as e:  # the client must always get an answer
            result = {"http": 599, "error": "%s: %s" % (type(e).__name__, e)}
        with self.lock:
            job.update(result, state="done")

    def poll(self, req):
        with self.lock:
            return {"jobs": {i: dict(self.jobs.get(i) or {"state": "unknown"}) for i in map(str, req["ids"])}}


def make_server(gateway, port):
    class Handler(BaseHTTPRequestHandler):
        timeout = 120

        def log_message(self, *a):  # request lines and headers are never logged
            pass

        def reply(self, code, obj):
            data = json.dumps(dict(obj, pc_gateway=1)).encode()
            try:
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except OSError:
                pass

        def allowed(self):
            scheme, _, value = (self.headers.get("Authorization") or "").partition(" ")
            digest = hashlib.sha256(value.encode("utf-8", "replace")).hexdigest()
            return scheme == "Bearer" and hmac.compare_digest(digest, gateway.key_sha)

        def do_GET(self):
            if not self.allowed():
                return self.reply(401, {"error": "unauthorized"})
            if self.path != "/status":
                return self.reply(404, {"error": "not found"})
            self.reply(200, gateway.status())

        def do_POST(self):
            if not self.allowed():
                return self.reply(401, {"error": "unauthorized"})
            handler = {"/jobs": gateway.submit, "/poll": gateway.poll, "/blob": gateway.blob}.get(self.path)
            if not handler:
                return self.reply(404, {"error": "not found"})
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if not 0 < length <= MAX_BODY:
                    return self.reply(413, {"error": "body too large or empty"})
                req = json.loads(self.rfile.read(length))
                if self.path != "/poll" and not gateway.status()["ready"]:
                    return self.reply(409, {"error": "not ready"})
                out = handler(req)
            except (ValueError, KeyError, TypeError, OSError) as e:
                return self.reply(400, {"error": type(e).__name__})
            self.reply(409 if "missing" in out else 200, out)

    class Server(ThreadingHTTPServer):
        daemon_threads = True
        request_queue_size = 128

        def handle_error(self, request, client_address):
            pass

    return Server(("0.0.0.0", port), Handler)  # Brev's ingress does not arrive over loopback


def main():
    server = make_server(Gateway(os.environ), int(os.environ["PC_PORT"]))
    life = threading.Timer(float(os.environ["PC_GATEWAY_LIFE"]), server.shutdown)
    life.daemon = True
    life.start()
    server.serve_forever()
    os._exit(0)  # do not wait for requests still running


if __name__ == "__main__":
    main()
