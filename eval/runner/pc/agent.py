"""Runs on the machine (embedded in job.sh): fetch the bundle, and sync results, heartbeat and log.

Every settings value comes from the environment that job.sh sets.
"""
import base64
import fcntl
import hashlib
import io
import json
import os
import sys
import tarfile
import time

from transport import TransportError, open_transport

WORK = os.environ["PC_WORK"]
RUN = "runs/" + os.environ["PC_RUN_ID"]
ATTEMPT = os.environ["PC_ATTEMPT"]
MINE = "%s/attempts/%s" % (RUN, ATTEMPT)
LOG_TAIL = 100_000


def w(name):
    return os.path.join(WORK, name)


def read(name, default=""):
    try:
        with open(w(name), errors="replace") as f:
            return f.read()
    except FileNotFoundError:
        return default


def write(name, text):
    with open(w(name) + ".tmp", "w") as f:
        f.write(text)
    os.replace(w(name) + ".tmp", w(name))


def transport():
    return open_transport(os.environ["PC_TRANSPORT"], os.environ.get("PC_HF_TOKEN"))


def retry(fn, tries=5):
    for i in range(tries):
        try:
            return fn()
        except TransportError:
            if i == tries - 1:
                raise
            time.sleep(float(os.environ.get("PC_RETRY_WAIT", "5")) * (i + 1))


def fetch():
    t = transport()
    index = retry(lambda: t.get(RUN + "/bundle/index.json"))
    if index is None:
        sys.exit("bundle index not found")
    index = json.loads(index)
    blob = b""
    for part in index["parts"]:
        data = retry(lambda p=part: t.get(RUN + "/bundle/" + p))
        if data is None:
            sys.exit("bundle part missing: " + part)
        blob += base64.b64decode(data)
    if hashlib.sha256(blob).hexdigest() != index["sha256"]:
        sys.exit("bundle checksum mismatch")
    os.makedirs(w("bundle"), exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tar:
        for m in tar.getmembers():
            if not m.isfile() or m.name.startswith("/") or ".." in m.name.split("/"):
                sys.exit("unsafe path in bundle")
        tar.extractall(w("bundle"))
    # Resume: bring back what earlier attempts finished, so it is not run again.
    done = b""
    for path in retry(lambda: t.list(RUN + "/results")):
        data = retry(lambda p=path: t.get(p))
        if data:
            done += data if data.endswith(b"\n") else data + b"\n"
    with open(w("results.jsonl"), "wb") as f:
        f.write(done)
    write("offset", str(len(done)))


def sync(state=None, reason=""):
    """One commit with new result lines, heartbeat and log; with `state` also the final status."""
    with open(w("sync.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        files = {}
        try:
            with open(w("results.jsonl"), "rb") as f:
                data = f.read()
        except FileNotFoundError:
            data = b""
        offset = int(read("offset", "0") or 0)
        end = data.rfind(b"\n") + 1  # only whole lines
        if end > offset:
            files["%s/results/part-%020d-%s.jsonl" % (RUN, time.time_ns(), ATTEMPT)] = data[offset:end]
        latest = {}
        for line in data[:end].splitlines():
            try:
                r = json.loads(line)
                if latest.get(r["id"]) != "ok":
                    latest[r["id"]] = r["status"]
            except (ValueError, KeyError):
                pass
        seq = int(read("seq", "0") or 0) + 1
        write("seq", str(seq))
        n_ok = sum(1 for s in latest.values() if s == "ok")
        beat = {"seq": seq, "attempt": ATTEMPT, "stage": read("stage").strip(),
                "n_ok": n_ok, "n_error": len(latest) - n_ok, "time": time.time()}
        files[MINE + "/heartbeat.json"] = json.dumps(beat).encode()
        try:
            with open(w("log.txt"), "rb") as f:
                f.seek(max(0, os.fstat(f.fileno()).st_size - LOG_TAIL))
                log = f.read()
            token = os.environ.get("PC_HF_TOKEN")
            if token:
                log = log.replace(token.encode(), b"<token>")
            files[MINE + "/log.txt"] = log.decode(errors="replace").encode()
        except FileNotFoundError:
            pass
        if state:
            files[MINE + "/status.json"] = json.dumps(dict(beat, state=state, reason=reason)).encode()
        transport().put(files)
        if end > offset:
            write("offset", str(end))  # only after a successful upload


if __name__ == "__main__":
    cmd = sys.argv[1]
    try:
        if cmd == "fetch":
            fetch()
        elif cmd == "beat":
            sync()
        elif cmd == "final":
            retry(lambda: sync(sys.argv[2], sys.argv[3]), tries=int(os.environ.get("PC_FINAL_TRIES", "8")))
        else:
            sys.exit("unknown command")
    except TransportError as e:
        sys.exit("agent %s: %s" % (cmd, e))
