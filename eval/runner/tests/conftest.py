import json
import os
import socket
import subprocess
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [ROOT, HERE]

import fake_vllm  # noqa: E402
from fake_edge import FakeEdge  # noqa: E402
from fakes import FakeBrev, wait_for  # noqa: E402

BREV = os.environ.get("PC_BREV_BIN") or os.path.normpath(os.path.join(ROOT, "../../brev-research/bin/brev"))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class World:
    """One temp folder with a fake Brev, a file store, a manifest and a fast-clock environment."""

    def __init__(self, tmp):
        self.tmp = str(tmp)
        self.fake = FakeBrev(self.tmp)
        self.store = os.path.join(self.tmp, "store")
        self.stub = os.path.join(self.tmp, "stub")
        self.state_dir = os.path.join(self.tmp, "state")
        for d in (self.store, self.stub, os.path.join(self.tmp, "home"), os.path.join(self.tmp, "machine-home"),
                  os.path.join(self.tmp, "img")):
            os.makedirs(d, exist_ok=True)
        dead = "http://127.0.0.1:9"  # nothing outside this computer can be reached
        env = {k: v for k, v in os.environ.items() if not k.startswith(("PC_", "BREV_", "HF_"))}
        env.update(
            PC_BREV_BIN=BREV, PC_BREV_HOME=os.path.join(self.tmp, "home"), BREV_API_KEY="bak-proxy-injected",
            BREV_API_URL=self.fake.url, BREV_PUBLIC_API_URL=self.fake.url,
            HTTP_PROXY=dead, HTTPS_PROXY=dead, http_proxy=dead, https_proxy=dead,
            NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost",
            PC_PORT=str(free_port()), PC_VLLM_PORT=str(free_port()), PC_HEALTH_POLL_S="0.2", PC_CLIENT_POLL_S="0.1",
            PC_PORT_LIMIT_S="8", PC_ALLOW_LIMIT_S="8", PC_AUTH_WALL_LIMIT_S="2", PC_READY_LIMIT_S="30",
            PC_LOST_S="5", PC_STATUS_TIMEOUT_S="5", PC_UPLOAD_TIMEOUT_S="5", PC_GATE_LIMIT_S="10",
            PC_MIN_DISK_GB="0", PC_HEALTH_LIMIT_S="15", PC_PULL_LIMIT_S="10", PC_BEAT_EVERY_S="0.5",
            PC_RETRY_WAIT_S="0.05", PC_REQUEST_TIMEOUT_S="10", PC_FINAL_TRIES="6", PC_CONCURRENCY="4",
            PC_MAX_MINUTES="1", PC_MIN_RUNTIME_S="1", PC_BOOT_ALLOWANCE_S="0", PC_DELETE_RESERVE_S="0",
            PC_POLL_S="0.2", PC_FIRST_BEAT_S="8", PC_STALE_S="4", PC_SETTLE_S="3", PC_GAP_S="0.2",
            PC_DELETE_TIMEOUT_S="12", PC_REDELETE_S="0.5", PC_CALL_TIMEOUT_S="4", PC_CREATE_TIMEOUT_S="4",
            PC_LOOKUP_S="1", PC_LIST_EVERY="2", PC_REAPER_GRACE_S="1", PC_REAPER_RETRY_S="1",
            PC_REAPER_GIVE_UP_S="20", PC_GLOBAL_LOCK=os.path.join(self.tmp, "global.lock"))
        self.env = env
        self.edge = None
        self.ids = []
        self.manifest = os.path.join(self.tmp, "manifest.jsonl")
        self.write_manifest(8)

    def write_manifest(self, n, images=1, schema=True, path=None, prefix="item"):
        ids = ["%s-%d" % (prefix, i) for i in range(n)]
        if path is None:
            self.ids = ids
        with open(path or self.manifest, "w") as f:
            for item in ids:
                names = []
                for j in range(images):
                    name = "%s-%d.png" % (item, j)
                    with open(os.path.join(self.tmp, "img", name), "wb") as img:
                        img.write(b"\x89PNG fake " + name.encode())
                    names.append(name)
                row = {"id": item, "images": names, "prompt": item + " read this page"}
                if schema:
                    row["schema"] = {"type": "object", "required": ["total"]}
                f.write(json.dumps(row) + "\n")
        return ids

    def direct(self):
        """Set up the path to the machine: our proxy and Brev's ingress, over real TLS."""
        if self.edge is None:
            self.edge = FakeEdge(self.tmp)
            self.env.update(HTTPS_PROXY=self.edge.url, https_proxy=self.edge.url, SSL_CERT_FILE=self.edge.cert)
        return self.edge

    def direct_args(self, *extra, max_spend="2", machine="massedcompute_L40S"):
        self.direct()
        return ["start", "--confirm-spend", "--max-spend", max_spend, "--type", machine, "--manifest",
                self.manifest, "--images-root", os.path.join(self.tmp, "img")] + list(extra)

    def records(self, name="results.jsonl"):
        with open(os.path.join(self.state_dir, "out", self.state()["run_id"], name)) as f:
            return [json.loads(x) for x in f]

    def vllm(self, **conf):
        with open(os.path.join(self.stub, "vllm.json"), "w") as f:
            json.dump(conf, f)

    def argv(self, *args):
        return [sys.executable, os.path.join(ROOT, "runner.py"), "--state-dir", self.state_dir] + list(args)

    def start_args(self, *extra):
        return ["start", "--confirm-spend", "--max-spend", "2", "--type", "massedcompute_L40S", "--manifest", self.manifest, "--images-root",
                os.path.join(self.tmp, "img"), "--transport", "local:" + self.store] + list(extra)

    def run(self, *args, timeout=90, **env):
        p = subprocess.run(self.argv(*args), env=dict(self.env, **env), capture_output=True, text=True,
                           timeout=timeout)
        print(p.stdout + p.stderr)
        return p

    def popen(self, *args, **env):
        out = open(os.path.join(self.tmp, "controller-%s.out" % args[0]), "a")
        return subprocess.Popen(self.argv(*args), env=dict(self.env, **env), stdout=out, stderr=out,
                                stdin=subprocess.DEVNULL, start_new_session=True)

    def state(self):
        with open(os.path.join(self.state_dir, "state.json")) as f:
            return json.load(f)

    def results(self):
        rec = self.state()
        with open(os.path.join(self.state_dir, "out", rec["run_id"], "results.jsonl")) as f:
            return [json.loads(x) for x in f]

    def sent(self):
        return [r["id"] for r in fake_vllm.requests(self.stub)]

    def assert_deleted(self):
        assert self.fake.machines == {}, "a machine is still there: %s" % self.fake.machines
        assert self.state()["phase"] == "closed"

    def close(self):
        rp = None
        try:
            rp = self.state().get("reaper_pid")
        except (OSError, ValueError):
            pass
        self.fake.close()
        if self.edge:
            self.edge.close()
        if rp:  # our own child's child
            try:
                os.kill(rp, 9)
            except ProcessLookupError:
                pass


@pytest.fixture
def world(tmp_path):
    if not os.path.exists(BREV):
        pytest.fail("real brev CLI not found at %s (set PC_BREV_BIN)" % BREV)
    w = World(tmp_path)
    yield w
    w.close()
