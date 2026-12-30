"""Direct mode, controller side: reach the machine's gateway and run the manifest from here."""
import argparse
import hashlib
import http.client
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

from . import client

# What a request to the machine can end as.
OK = "ok"
BLOCKED = "blocked by our own network proxy"
HTTP_FORBIDDEN = "HTTP access denied after connection (source unknown)"
NOT_READY = "port not ready or connection lost"
WRONG_KEY = "the machine rejected the key"
AUTH_WALL = "a sign-in page or redirect is in front of the port"
REFUSED = "the gateway refused the request"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None  # the key is never sent anywhere else


class Edge:
    def __init__(self, url, key, timeout=30):
        self.url, self.key, self.timeout = url.rstrip("/"), key, timeout
        self.opener = urllib.request.build_opener(NoRedirect)
        self.last_ok = None

    def request(self, path, obj=None, timeout=None):
        """(kind, data). data is the gateway's JSON, or a short text saying what went wrong."""
        req = urllib.request.Request(self.url + path, None if obj is None else json.dumps(obj).encode())
        req.add_header("Authorization", "Bearer " + self.key)
        req.add_header("User-Agent", "eval-runner")
        req.add_header("Content-Type", "application/json")
        req.add_header("Accept", "application/json")
        server = ""
        try:
            try:
                with self.opener.open(req, timeout=timeout or self.timeout) as r:
                    code, body = r.status, r.read()
            except urllib.error.HTTPError as e:
                code, body = e.code, e.read(4000)
                server = "server=%s request-id=%s " % (e.headers.get("server"), e.headers.get("x-request-id"))
        except (OSError, http.client.HTTPException) as e:
            text = str(getattr(e, "reason", e)) or type(e).__name__
            if "Tunnel connection failed: 403" in text or "Tunnel connection failed: 407" in text:
                return BLOCKED, text
            return NOT_READY, "%s: %s" % (type(e).__name__, text[:200])
        try:
            data = json.loads(body)
            ours = data.get("pc_gateway") == 1
        except (ValueError, AttributeError):
            data, ours = None, False
        text = "HTTP %d %s%s" % (code, server, body[:200].decode(errors="replace").replace(self.key, "***"))
        if ours:
            if code == 200:
                self.last_ok = time.time()
                return OK, data
            return (WRONG_KEY if code == 401 else REFUSED), dict(data, code=code)
        if code == 403:  # A response after CONNECT does not identify which service denied access.
            return HTTP_FORBIDDEN, text
        if code == 401 or 300 <= code < 400 or code == 200:
            return AUTH_WALL, text
        return NOT_READY, text


def check_endpoint(endpoint, workspace_id, suffixes):
    """The key is sent to this address, so it must be an https Brev host for this machine."""
    url = urllib.parse.urlsplit(endpoint)
    host = (url.hostname or "").lower()
    if url.scheme != "https" or url.path not in ("", "/") or url.username or url.query \
            or workspace_id.lower() not in host or not host.endswith(tuple(suffixes.split(","))):
        raise ValueError("Brev returned an unexpected address: %s" % endpoint)
    return host


def client_args(cfg, manifest, images_root):
    return argparse.Namespace(images_root=images_root, manifest=manifest, model=cfg["model"],
                              max_tokens=cfg["max_tokens"])


def upload_images(edge, body, uploaded, cfg):
    """Send each image ahead in pieces and leave its hash in the request. None when done, else (kind, reply)."""
    for message in body["messages"]:
        content = message.get("content")
        for part in content if isinstance(content, list) else []:
            if not isinstance(part, dict) or part.get("type") != "image_url":
                continue
            data = (part.get("image_url") or {}).get("url")
            if not isinstance(data, str) or not data.startswith("data:"):
                continue
            sha = hashlib.sha256(data.encode()).hexdigest()
            part["image_url"]["url"] = "pc-blob:" + sha
            if sha in uploaded:
                continue
            step = cfg["chunk_chars"]
            pieces = [data[i:i + step] for i in range(0, len(data), step)]
            for n, piece in enumerate(pieces):
                kind, reply = edge.request("/blob", {"sha": sha, "part": n, "parts": len(pieces), "data": piece},
                                           timeout=cfg["upload_timeout_s"])
                if kind != OK:
                    return kind, reply
            uploaded.add(sha)
    return None


def run_items(edge, args, items, results_path, cfg, stop, say, tag=""):
    """Run every item that has no ok line yet. Returns "done", "aborted" or "stopped".

    Appends one line per finished item. Network trouble is never an item error: the request is sent
    again with the same attempt number, which the gateway answers without running it twice.
    The gateway keeps answers by id, so `tag` keeps the ids of two manifests apart there.
    """
    earlier = client.read_results(results_path)
    done = {r["id"] for r in earlier if r.get("status") == "ok"}
    pending = [i for i in items if i["id"] not in done]
    failed_before = {i["id"]: sum(1 for r in earlier if r["id"] == i["id"]) for i in pending}
    flying, errors_in_row = {}, 0
    uploaded = set()  # images the gateway holds; sent once, in pieces small enough for any proxy
    out = open(results_path, "a")

    def record(item, rec, error, attempts, started):
        nonlocal errors_in_row
        line = dict(rec, id=item["id"], status="error" if error else "ok", error=error, attempts=attempts,
                    latency_s=round(time.time() - started, 3), ts=time.time())
        out.write(json.dumps(line) + "\n")
        out.flush()
        os.fsync(out.fileno())
        if not error:
            errors_in_row = 0
        else:
            if attempts:
                errors_in_row += 1
            say("%s failed: %s" % (item["id"], error[:300]))

    def send(job):
        """True if the job is now flying or finished; False to try again later."""
        item = job["item"]
        try:
            body = client.build_body(args, item)
        except OSError as e:
            record(item, {}, "%s: %s" % (type(e).__name__, e), 0, job["started"])
            return True
        kind, data = upload_images(edge, body, uploaded, cfg) or edge.request(
            "/jobs", {"id": tag + item["id"], "attempt": job["number"], "body": body},
            timeout=cfg["upload_timeout_s"])
        if kind == OK:
            flying[item["id"]] = job
            return True
        if kind == REFUSED and data["code"] in (400, 413):
            record(item, {}, "the gateway refused it: HTTP %d %s" % (data["code"], data.get("error")),
                   job["tries"], job["started"])
            return True
        if kind == REFUSED and data["code"] == 409:
            uploaded.difference_update(data.get("missing") or [])
        return False

    waiting = []  # jobs that could not be sent yet
    try:
        while pending or flying or waiting:
            if stop.is_set():
                return "stopped"
            while waiting and send(waiting[0]):
                waiting.pop(0)
            while pending and not waiting and len(flying) < cfg["concurrency"] and not stop.is_set():
                item = pending.pop(0)
                missing = [p for p in item["images"] if not os.path.isfile(os.path.join(args.images_root, p))]
                if missing:
                    record(item, {}, "missing image: " + ", ".join(missing), 0, time.time())
                    continue
                job = {"item": item, "tries": 1, "number": failed_before[item["id"]] * 100 + 1,
                       "started": time.time()}
                if not send(job):
                    waiting.append(job)
            if flying:
                kind, data = edge.request("/poll", {"ids": [tag + i for i in flying]})
                for key, state in (data["jobs"].items() if kind == OK else []):
                    job = flying.get(key[len(tag):])
                    if job is None or state["state"] not in ("done", "unknown"):
                        continue
                    del flying[job["item"]["id"]]
                    if state["state"] == "unknown":
                        waiting.append(job)
                        continue
                    rec, error = {}, None
                    try:
                        if state["http"] != 200:
                            raise client.http_failure(state["http"], state.get("error"))
                        rec = client.parse_reply(job["item"], state["reply"])
                    except client.Retryable as e:
                        rec, error = getattr(e, "record", {}), str(e)
                        if job["tries"] <= cfg["request_retries"]:
                            job["tries"] += 1
                            job["number"] += 1
                            waiting.append(job)
                            continue
                    except ValueError as e:
                        error = str(e)
                    record(job["item"], rec, error, job["tries"], job["started"])
            if errors_in_row >= cfg["max_errors_in_row"]:
                return "aborted"
            if pending or flying or waiting:
                stop.wait(cfg["client_poll_s"])
        return "done"
    finally:
        out.close()


def merge(raw_path, out_path, ids):
    """One line per manifest id: its ok record, else its last error, else not_run."""
    best = {}
    for r in client.read_results(raw_path):
        if best.get(r["id"], {}).get("status") != "ok":
            best[r["id"]] = r
    with open(out_path + ".tmp", "w") as f:
        for item_id in ids:
            f.write(json.dumps(best.get(item_id, {"id": item_id, "status": "not_run"})) + "\n")
    os.replace(out_path + ".tmp", out_path)
