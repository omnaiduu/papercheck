"""Fake Brev API. The REAL brev CLI talks to it; response shapes follow brev-cli's Go source.

On an accepted create it runs the received startup script as the "machine", with docker and
nvidia-smi stubbed. Deleting the machine kills that script.
"""
import json
import os
import signal
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ORG = {"id": "org-test", "name": "test-org"}


def fixture(name):
    with open(os.path.join(HERE, "fixtures", name), "rb") as f:
        return f.read()


def varint(n):
    out = b""
    while n > 127:
        out += bytes([n & 127 | 128])
        n >>= 7
    return out + bytes([n])


def pb(number, value):
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    value = value.encode() if isinstance(value, str) else value
    return varint(number << 3 | 2) + varint(len(value)) + value


def pb_read(data):
    fields, i = {}, 0

    def next_varint():
        nonlocal i
        n = shift = 0
        while True:
            byte = data[i]
            i += 1
            n |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                return n
    while i < len(data):
        tag = next_varint()
        if tag & 7 == 0:
            fields[tag >> 3] = next_varint()
        else:
            size = next_varint()
            fields[tag >> 3] = data[i:i + size]
            i += size
    return fields


def pb_port(port):
    """devplaneapi.v1.Port; field numbers from the generated code brev-cli is built with."""
    out = pb(1, port["id"]) + pb(3, 443) + pb(4, port["server_port"]) + pb(7, 1) + pb(8, 1)
    return out + (pb(6, port["hostname"]) if port["hostname"] else b"")


class FakeBrev:
    def __init__(self, root):
        self.root = root
        self.lock = threading.RLock()
        self.machines = {}  # id -> workspace dict
        self.procs = {}
        self.posts = []  # create request bodies
        self.deletes = []
        self.credits = 1051
        # behaviour switches
        self.create_mode = "ok"  # ok | fail400 | fail500_made | hang_made | hang_not_made | late
        self.late_s = 1.5
        self.run_script = True
        self.list_errors = 0  # number of list calls that fail; -1 = all
        self.delete_fail = 0  # DELETE calls answering 500; -1 = all
        self.delete_hang = 0  # DELETE calls that do not answer
        self.delete_ignore = 0  # DELETE calls accepted but with no effect; -1 = all
        self.release = threading.Event()
        self.on_create = None  # called after a machine is made, before the reply
        self.port_mode = "ok"  # ok | fail | empty (opened, but no address)
        self.ports = {}  # workspace id -> list of ports
        self.port_calls = []
        self.sold_out = False
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def reply(self, code, data, ctype="application/json"):
                if not isinstance(data, bytes):
                    data = json.dumps(data).encode()
                try:
                    self.send_response(code)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                except OSError:
                    pass

            def body(self):
                return self.rfile.read(int(self.headers.get("Content-Length") or 0))

            def do_GET(self):
                p = self.path.split("?")[0]
                if p == "/api/organizations":
                    return self.reply(200, [ORG])
                if p == "/api/organizations/org-test":
                    return self.reply(200, ORG)
                if p.endswith("/billingprofile"):
                    return self.reply(200, {"credit_details": {"remaining_credits": fake.credits}})
                if p == "/api/organizations/org-test/workspaces":
                    with fake.lock:
                        if fake.list_errors:
                            if fake.list_errors > 0:
                                fake.list_errors -= 1
                            return self.reply(500, {"errors": [{"type": "Internal", "message": "list broke"}]})
                        return self.reply(200, list(fake.machines.values()))
                self.reply(404, {"errors": [{"type": "NotFoundError", "message": "Not Found"}]})

            def do_POST(self):
                p = self.path.split("?")[0]
                data = self.body()
                if p.endswith(("/OpenHTTPPort", "/GetNetworkInfo")):
                    return fake.port_call(self, p.rsplit("/", 1)[1], pb_read(data))
                if p.startswith("/devplaneapi."):
                    out = b""
                    if p.endswith("/ListPublicInstanceType"):
                        out = fixture("public.bin")
                    elif p.endswith("/ListOrganizationAvailableInstanceTypes"):
                        out = fixture("org.bin")
                    return self.reply(200, b"" if fake.sold_out else out, "application/proto")
                if p != "/api/organizations/org-test/workspaces":
                    return self.reply(404, {})
                req = json.loads(data)
                fake.posts.append(req)
                mode = fake.create_mode
                error = {"errors": [{"type": "BadRequest", "message": "no capacity"}]}
                if mode == "fail400":
                    return self.reply(400, error)
                if mode == "hang_not_made":
                    fake.release.wait(60)
                    return
                if mode == "late":
                    threading.Timer(fake.late_s, fake.make, [req]).start()
                    return self.reply(500, error)
                ws = fake.make(req)
                if fake.on_create:
                    fake.on_create()
                if mode == "fail500_made":
                    return self.reply(500, error)
                if mode == "hang_made":
                    fake.release.wait(60)
                    return
                self.reply(200, ws)

            def do_DELETE(self):
                wid = self.path.split("?")[0].rsplit("/", 1)[1]
                with fake.lock:
                    fake.deletes.append(wid)
                    if fake.delete_hang:
                        fake.delete_hang -= 1 if fake.delete_hang > 0 else 0
                        hang = True
                    else:
                        hang = False
                if hang:
                    fake.release.wait(8)
                    return
                with fake.lock:
                    if fake.delete_fail:
                        fake.delete_fail -= 1 if fake.delete_fail > 0 else 0
                        return self.reply(500, {"errors": [{"type": "Internal", "message": "delete broke"}]})
                    ws = fake.machines.get(wid)
                    if ws is None:
                        return self.reply(404, {"errors": [{"type": "NotFoundError", "message": "Not Found"}]})
                    if fake.delete_ignore:
                        fake.delete_ignore -= 1 if fake.delete_ignore > 0 else 0
                    else:
                        del fake.machines[wid]
                        fake.kill(wid)
                    self.reply(200, ws)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server.daemon_threads = True
        self.url = "http://127.0.0.1:%d" % self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def port_call(self, handler, what, req):
        wid = req.get(1, b"").decode()
        with self.lock:
            self.port_calls.append((what, wid, req.get(2), req.get(6)))
            if wid not in self.machines:
                return handler.reply(404, {"code": "not_found", "message": "no such environment"})
            ports = self.ports.setdefault(wid, [])
            if what == "OpenHTTPPort":
                if self.port_mode == "fail":
                    return handler.reply(400, {"code": "failed_precondition",
                                               "message": "ports cannot be opened on this instance"})
                name = req[3].decode()
                port = {"id": "nport-%d" % len(self.port_calls), "server_port": req[2],
                        "hostname": "" if self.port_mode == "empty" else name + ".apps.run.brev.nvidia.com"}
                ports.append(port)
                return handler.reply(200, pb(1, pb_port(port)), "application/proto")
            info = pb(1, 1) + b"".join(pb(2, pb_port(p)) for p in ports)
            return handler.reply(200, pb(1, info), "application/proto")

    def make(self, req):
        with self.lock:
            wid = "ws-" + uuid.uuid4().hex[:8]
            ws = {"id": wid, "name": req["name"], "status": "RUNNING", "instanceType": req["instanceType"],
                  "organizationId": ORG["id"], "workspaceClassId": req.get("workspaceClassId", "")}
            self.machines[wid] = ws
        if self.run_script:
            self.boot(wid, req["vmBuild"]["lifeCycleScriptAttr"]["script"])
        return ws

    def add(self, name, status="RUNNING"):
        wid = "ws-" + uuid.uuid4().hex[:8]
        self.machines[wid] = {"id": wid, "name": name, "status": status, "instanceType": "massedcompute_L40S"}
        return wid

    def boot(self, wid, script):
        path = os.path.join(self.root, "startup-%s.sh" % wid)
        with open(path, "w") as f:
            f.write(script)
        stub = os.path.join(self.root, "stub")
        os.makedirs(stub, exist_ok=True)
        env = dict(os.environ, PATH=os.path.join(HERE, "stubs") + os.pathsep + os.environ["PATH"],
                   STUB_DIR=stub, HOME=os.path.join(self.root, "machine-home", wid))  # a fresh disk each time
        os.makedirs(env["HOME"], exist_ok=True)
        with open(os.path.join(self.root, "machine.out"), "a") as out:
            self.procs[wid] = subprocess.Popen(["bash", path], env=env, stdout=out, stderr=out,
                                               stdin=subprocess.DEVNULL, start_new_session=True)

    def kill(self, wid):
        """A deleted machine is gone at once: kill the script, its children and the fake server."""
        p = self.procs.pop(wid, None)
        if p is None:
            return
        for pid in descendants(p.pid) + [p.pid]:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        p.wait()
        try:
            with open(os.path.join(self.root, "stub", "vllm.pid")) as f:
                os.kill(int(f.read()), signal.SIGKILL)
        except (OSError, ValueError):
            pass

    def close(self):
        self.release.set()
        for wid in list(self.procs):
            self.kill(wid)
        self.server.shutdown()
        self.server.server_close()


def descendants(pid):
    children = {}
    for name in os.listdir("/proc"):
        if name.isdigit():
            try:
                with open("/proc/%s/stat" % name) as f:
                    ppid = int(f.read().rsplit(")", 1)[1].split()[1])
                children.setdefault(ppid, []).append(int(name))
            except OSError:
                pass
    out, todo = [], [pid]
    while todo:
        for c in children.get(todo.pop(), []):
            out.append(c)
            todo.append(c)
    return out


def wait_for(fn, seconds=20, every=0.05):
    end = time.time() + seconds
    while time.time() < end:
        value = fn()
        if value:
            return value
        time.sleep(every)
    raise AssertionError("waited %ss for a condition" % seconds)
