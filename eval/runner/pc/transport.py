"""Where files travel between the controller and the machine. Standard library only.

A transport has put(files: {path: bytes}), get(path) -> bytes | None, list(prefix) -> [path].
`local:/dir` is for tests. `hf:owner/name` is a PRIVATE Hugging Face dataset.
Only small text files are sent (inline commits, no LFS), so plain HTTPS is enough.
"""
import base64
import http.client
import json
import os
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 60


class TransportError(Exception):
    pass


class LocalTransport:
    def __init__(self, root):
        self.root = root

    def _p(self, path):
        return os.path.join(self.root, path)

    def put(self, files):
        if os.path.exists(os.path.join(self.root, "FAIL_PUT")):  # test hook
            raise TransportError("simulated upload failure")
        for path, data in files.items():
            full = self._p(path)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            tmp = full + ".tmp%d" % os.getpid()
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, full)

    def get(self, path):
        try:
            with open(self._p(path), "rb") as f:
                return f.read()
        except FileNotFoundError:
            return None

    def list(self, prefix):
        base = self._p(prefix)
        out = []
        for d, _, names in os.walk(base):
            for n in names:
                if ".tmp" not in n:
                    out.append(os.path.relpath(os.path.join(d, n), self.root))
        return sorted(out)


class _NoAuthOnOtherHost(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.headers.pop("Authorization", None)
        return new


class HFTransport:
    def __init__(self, repo, token, endpoint=None):
        self.repo = repo
        self.token = token
        self.endpoint = (endpoint or os.environ.get("PC_HF_ENDPOINT") or "https://huggingface.co").rstrip("/")
        self.opener = urllib.request.build_opener(_NoAuthOnOtherHost())

    def _open(self, url, data=None, content_type=None):
        req = urllib.request.Request(url, data=data)
        req.add_header("Authorization", "Bearer " + self.token)
        req.add_header("User-Agent", "eval-runner")
        if content_type:
            req.add_header("Content-Type", content_type)
        return self.opener.open(req, timeout=TIMEOUT)

    def _call(self, url, data=None, content_type=None, missing_ok=False):
        try:
            with self._open(url, data, content_type) as r:
                return r.read(), r.headers
        except urllib.error.HTTPError as e:
            if e.code == 404 and missing_ok:
                return None, None
            raise TransportError("HTTP %d from the file store" % e.code) from None
        except (OSError, ValueError, http.client.HTTPException) as e:
            raise TransportError("file store unreachable: %s" % type(e).__name__) from None

    def info(self):
        body, _ = self._call("%s/api/datasets/%s" % (self.endpoint, self.repo))
        return json.loads(body)

    def put(self, files):
        lines = [{"key": "header", "value": {"summary": "eval runner sync", "description": ""}}]
        for path, data in files.items():
            lines.append({"key": "file", "value": {"path": path, "encoding": "base64",
                                                   "content": base64.b64encode(data).decode()}})
        body = "".join(json.dumps(x) + "\n" for x in lines).encode()
        self._call("%s/api/datasets/%s/commit/main" % (self.endpoint, self.repo), body, "application/x-ndjson")

    def get(self, path):
        url = "%s/datasets/%s/resolve/main/%s" % (self.endpoint, self.repo, urllib.parse.quote(path))
        body, _ = self._call(url, missing_ok=True)
        return body

    def list(self, prefix):
        url = "%s/api/datasets/%s/tree/main/%s?recursive=true" % (self.endpoint, self.repo, urllib.parse.quote(prefix))
        out = []
        while url:
            body, headers = self._call(url, missing_ok=True)
            if body is None:
                return []
            out += [x["path"] for x in json.loads(body) if x.get("type") == "file"]
            url = None
            for part in (headers.get("Link") or "").split(","):
                if 'rel="next"' in part:
                    url = part[part.index("<") + 1:part.index(">")]
        return sorted(out)


def open_transport(spec, token=None):
    kind, _, rest = spec.partition(":")
    if kind == "local" and rest:
        return LocalTransport(rest)
    if kind == "hf" and rest.count("/") == 1:
        if not token:
            raise TransportError("no token for the Hugging Face transport")
        return HFTransport(rest, token)
    raise TransportError("transport must be local:/dir or hf:owner/name")
