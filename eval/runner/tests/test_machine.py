"""job.sh by itself, and the Hugging Face transport against a fake hub."""
import base64
import json
import os
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from conftest import ROOT
from fakes import HERE
from pc import controller, jobgen
from pc.transport import HFTransport, TransportError

SHELLCHECK = os.environ.get("PC_SHELLCHECK") or os.path.normpath(os.path.join(
    ROOT, "../../sc/x/shellcheck_py-0.10.0.1.data/scripts/shellcheck"))


def make_job(world, **over):
    blob, _ = controller.build_bundle(world.manifest, os.path.join(world.tmp, "img"), False)
    from pc.transport import LocalTransport
    controller.upload_bundle(LocalTransport(world.store), "r1", blob, part_size=1000)
    cfg = dict(controller.DEFAULTS, run_id="r1", attempt="a1", transport="local:" + world.store,
               max_images=1, job_limit_s=40, port=int(world.env["PC_PORT"]), min_disk_gb=0, beat_every_s=0.5,
               health_limit_s=10, retry_wait_s=0.05, concurrency=2, work_base=os.path.join(world.tmp, "pc-job"))
    cfg.update(over)
    path = os.path.join(world.tmp, "job.sh")
    with open(path, "w") as f:
        f.write(jobgen.render(cfg))
    env = dict(world.env, PATH=os.path.join(HERE, "stubs") + os.pathsep + os.environ["PATH"], STUB_DIR=world.stub,
               HOME=os.path.join(world.tmp, "machine-home"))
    return path, env


def status(world):
    with open(os.path.join(world.store, "runs/r1/attempts/a1/status.json")) as f:
        return json.load(f)


@pytest.mark.parametrize("machine, expected", [
    ("g7e.2xlarge", ["VLLM_USE_DEEP_GEMM=0"]),
    ("massedcompute_H100", []),
])
def test_file_transport_docker_env(world, monkeypatch, machine, expected):
    monkeypatch.delenv("PC_DOCKER_ENV", raising=False)
    path, env = make_job(world, docker_env=controller.settings(machine)["docker_env"])
    subprocess.run(["bash", path], env=env, timeout=60, check=True)
    with open(os.path.join(world.stub, "docker_run.json")) as f:
        args = json.load(f)
    assert [args[i + 1] for i, arg in enumerate(args) if arg == "-e"] == expected


def test_job_twice_in_a_row(world):
    path, env = make_job(world)
    assert subprocess.run(["bash", path], env=env, timeout=60).returncode == 0
    first, sent = status(world), len(world.sent())
    second = subprocess.run(["bash", path], env=env, timeout=30, capture_output=True, text=True)
    assert "already ran" in second.stdout
    assert status(world) == first and len(world.sent()) == sent == 8


def test_job_twice_at_the_same_moment(world):
    world.vllm(delay=0.5)
    path, env = make_job(world)
    runs = [subprocess.Popen(["bash", path], env=env, stdout=subprocess.PIPE, text=True) for _ in range(2)]
    outs = [p.communicate(timeout=60)[0] for p in runs]
    assert sum("doing nothing" in o for o in outs) == 1
    assert status(world)["state"] == "done" and sorted(world.sent()) == sorted(world.ids)


def test_job_signal_still_uploads_final_status(world):
    world.vllm(delay=20)
    path, env = make_job(world)
    p = subprocess.Popen(["bash", path], env=env)
    from fakes import wait_for
    wait_for(lambda: world.sent())
    p.terminate()
    assert p.wait(30) == 143
    assert status(world)["state"] == "failed" and "signal" in status(world)["reason"]


def test_job_bundle_missing_reports_failure(world):
    path, env = make_job(world)
    os.remove(os.path.join(world.store, "runs/r1/bundle/index.json"))
    assert subprocess.run(["bash", path], env=env, timeout=60).returncode == 1
    assert status(world)["reason"] == "could not fetch the bundle"


def test_shellcheck(world):
    if not os.path.exists(SHELLCHECK):
        pytest.skip("shellcheck not found")
    path, _ = make_job(world)
    stages = os.path.join(world.tmp, "stages.sh")
    with open(path) as f, open(stages, "w") as out:
        out.write("#!/bin/bash\n" + f.read().split("<<'PC_STAGES'\n")[1].split("\nPC_STAGES")[0] + "\n")
    subprocess.run([SHELLCHECK, path, stages], check=True)


class Hub(BaseHTTPRequestHandler):
    files, seen_auth, private = {}, [], True

    def log_message(self, *a):
        pass

    def reply(self, code, data=b"", headers=()):
        self.send_response(code)
        for k, v in headers:
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        assert self.path == "/api/datasets/o/r/commit/main"
        assert self.headers["Content-Type"] == "application/x-ndjson"
        body = self.rfile.read(int(self.headers["Content-Length"]))
        lines = [json.loads(x) for x in body.splitlines()]
        assert lines[0]["key"] == "header"
        for x in lines[1:]:
            self.files[x["value"]["path"]] = base64.b64decode(x["value"]["content"])
        self.reply(200, b"{}")

    def do_GET(self):
        self.seen_auth.append(self.headers.get("Authorization"))
        path = self.path.split("?")[0]
        if path.startswith("/datasets/o/r/resolve/main/"):
            name = path.split("/main/", 1)[1]
            return self.reply(200, self.files[name]) if name in self.files else self.reply(404)
        if path.startswith("/api/datasets/o/r/tree/main/"):
            prefix = path.split("/main/", 1)[1]
            rows = [{"type": "file", "path": p} for p in sorted(self.files) if p.startswith(prefix + "/")]
            if not rows:
                return self.reply(404)
            if "cursor" in self.path:
                return self.reply(200, json.dumps(rows[1:]).encode())
            link = '<http://%s%s?cursor=1>; rel="next"' % (self.headers["Host"], path)
            return self.reply(200, json.dumps(rows[:1]).encode(), [("Link", link)])
        self.reply(500)


def test_hf_transport(monkeypatch):
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    server = ThreadingHTTPServer(("127.0.0.1", 0), Hub)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        t = HFTransport("o/r", "tok", "http://127.0.0.1:%d" % server.server_address[1])
        t.put({"a/one": b"1", "a/two": b"2"})
        assert t.get("a/one") == b"1" and t.get("a/none") is None
        assert t.list("a") == ["a/one", "a/two"] and t.list("zz") == []
        assert set(Hub.seen_auth) == {"Bearer tok"}
        with pytest.raises(TransportError):
            t.info()  # a 500 is an error, never "nothing"
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture
def private_store(world):
    class PrivateHub(Hub):
        files = {}
        seen_auth = []
        deny_reply = False

        def do_GET(self):
            if self.path == "/api/datasets/o/r":
                self.reply(200, json.dumps({"private": self.private}).encode())
            else:
                super().do_GET()

        def do_POST(self):
            auth = self.headers.get("Authorization")
            if auth == "Bearer machine" and self.deny_reply:
                self.reply(403)
                return
            assert auth in ("Bearer controller", "Bearer machine")
            super().do_POST()

    server = ThreadingHTTPServer(("127.0.0.1", 0), PrivateHub)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    world.env.update(PC_HF_ENDPOINT="http://127.0.0.1:%d" % server.server_address[1],
                     PC_HF_CONTROLLER_TOKEN="controller", PC_HF_MACHINE_TOKEN="machine")
    try:
        yield PrivateHub
    finally:
        server.shutdown()
        server.server_close()


def test_store_check_no_gpu(world, private_store):
    result = world.run("check-store", "--transport", "hf:o/r")
    assert result.returncode == 0 and not world.fake.posts
    assert len(private_store.files) == 2
    assert all(k.startswith("checks/") for k in private_store.files)
    assert set(private_store.seen_auth) == {"Bearer controller", "Bearer machine"}


@pytest.mark.parametrize("problem", ["public", "no_write"])
def test_hf_start_fails_before_rental(world, private_store, problem):
    if problem == "public":
        private_store.private = False
    else:
        private_store.deny_reply = True
    args = world.start_args()
    args[-1] = "hf:o/r"
    result = world.run(*args)
    assert result.returncode == 2 and not world.fake.posts
    assert all(k.startswith("checks/") for k in private_store.files)
    if problem == "public":
        assert not private_store.files


def test_private_store_end_to_end(world, private_store):
    args = world.start_args()
    args[-1] = "hf:o/r"
    result = world.run(*args)
    assert result.returncode == 0, result.stderr
    assert sorted(row["id"] for row in world.results() if row["status"] == "ok") == sorted(world.ids)
    world.assert_deleted()
