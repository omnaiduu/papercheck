"""Direct mode: the real brev CLI against the fake Brev, the machine script and gateway run for real,
and the controller reaches them over TLS through a fake proxy and ingress."""
import glob
import hashlib
import json
import os
import signal
import subprocess
import ssl
import time
import urllib.error
import urllib.request

import pytest

from conftest import ROOT
from conftest import wait_for
from pc import controller, direct


def everything_written(world):
    """Every file the run left anywhere in the test folder, as bytes."""
    for root, _, files in os.walk(world.tmp):
        for name in files:
            if name not in ("edge.key", "edge.crt"):
                path = os.path.join(root, name)
                with open(path, "rb") as f:
                    yield path, f.read()


def assert_key_nowhere(world, output=""):
    assert world.edge.keys, "the key was never used, so this checks nothing"
    for key in world.edge.keys - {"some-other-key"}:
        assert key not in output
        for path, data in everything_written(world):
            assert key.encode() not in data, "the run's key is in %s" % path
    assert not os.path.exists(os.path.join(world.state_dir, "key"))


def out_of(world, name="start"):
    with open(os.path.join(world.tmp, "controller-%s.out" % name)) as f:
        return f.read()


def assert_once_each(world, ids, name="results.jsonl"):
    rows = world.records(name)
    assert [r["id"] for r in rows] == ids
    assert [r["status"] for r in rows] == ["ok"] * len(ids), rows
    sent = [i for i in world.sent() if i in ids]
    assert sorted(sent) == sorted(ids), "the model server saw: %s" % sent


def result_lines(world):
    paths = glob.glob(os.path.join(world.state_dir, "out", "*", "raw.jsonl"))
    if not paths:
        return 0
    with open(paths[0]) as f:
        return sum(1 for _ in f)


def test_normal_run(world):
    p = world.run(*world.direct_args())
    assert p.returncode == 0
    world.assert_deleted()
    assert_once_each(world, world.ids)
    assert len(world.fake.posts) == 1
    assert [c[0] for c in world.fake.port_calls].count("OpenHTTPPort") == 1
    host = world.state()["host"]
    assert host in p.stdout and "ALLOW THIS HOST NOW" in p.stdout
    script = world.fake.posts[0]["vmBuild"]["lifeCycleScriptAttr"]["script"]
    key, = world.edge.keys
    assert key not in script and hashlib.sha256(key.encode()).hexdigest() in script
    with open(os.path.join(world.stub, "docker_run.json")) as f:
        run = json.load(f)
    assert run[run.index("-p") + 1].startswith("127.0.0.1:"), "the model server must not be exposed"
    assert "--api-key" not in run
    assert_key_nowhere(world, p.stdout + p.stderr)


def test_port_open_fails(world):
    world.fake.port_mode = "fail"
    p = world.run(*world.direct_args(), PC_PORT_LIMIT_S="3")
    assert p.returncode == 1
    assert "the port could not be opened" in p.stdout and "cannot be opened on this instance" in p.stdout
    world.assert_deleted()
    assert world.sent() == [] and len(world.fake.posts) == 1


def test_port_open_returns_no_address(world):
    world.fake.port_mode = "empty"
    p = world.run(*world.direct_args(), PC_PORT_LIMIT_S="3")
    assert p.returncode == 1 and "no address" in p.stdout
    world.assert_deleted()
    assert world.sent() == []


def test_blocked_then_allowed(world):
    args = world.direct_args()
    world.edge.blocked_until = time.time() + 3600
    proc = world.popen(*args)
    wait_for(lambda: os.path.exists(os.path.join(world.state_dir, "ALLOW_HOST")), 30)
    wait_for(lambda: "blocked by our own network proxy" in out_of(world), 20)
    world.edge.blocked_until = 0  # the owner approved the host
    assert proc.wait(60) == 0, out_of(world)
    world.assert_deleted()
    assert_once_each(world, world.ids)


def test_never_allowed_deletes(world):
    args = world.direct_args()
    world.edge.blocked_until = time.time() + 3600
    p = world.run(*args, PC_ALLOW_LIMIT_S="2")
    assert p.returncode == 1
    assert "not reachable in time (blocked by our own network proxy)" in p.stdout
    world.assert_deleted()
    assert world.sent() == []


def test_http_403_after_connect_has_no_assumed_source(monkeypatch):
    edge = direct.Edge("https://example.invalid", "one-use-token")

    def forbidden(req, timeout):
        from io import BytesIO
        from urllib.error import HTTPError
        raise HTTPError(req.full_url, 403, "Forbidden", {}, BytesIO(b"Your request was blocked."))

    monkeypatch.setattr(edge.opener, "open", forbidden)
    kind, detail = edge.request("/status")
    assert kind == direct.HTTP_FORBIDDEN
    assert kind != direct.BLOCKED and "403" in detail
    assert edge.last_ok is None


def test_not_ready_is_not_reported_as_blocked(world):
    args = world.direct_args()
    world.edge.down_until = time.time() + 3600
    p = world.run(*args, PC_ALLOW_LIMIT_S="2")
    assert "port not ready" in p.stdout and "blocked by our own" not in p.stdout
    world.assert_deleted()


def test_sign_in_page_deletes(world):
    args = world.direct_args()
    world.edge.auth_wall = True
    p = world.run(*args, PC_ALLOW_LIMIT_S="30")
    assert p.returncode == 1 and "sign-in page or redirect" in p.stdout
    world.assert_deleted()


def test_wrong_key_rejected(world):
    args = world.direct_args()
    world.edge.swap_key = True
    p = world.run(*args)
    assert p.returncode == 1 and "rejected this run's key" in p.stdout
    world.assert_deleted()
    assert world.sent() == []


def test_gateway_serves_nothing_without_the_key(world):
    args = world.direct_args()
    world.vllm(delay=1)
    proc = world.popen(*args)
    wait_for(lambda: world.sent(), 30)
    port = world.env["PC_PORT"]

    def call(path, key, data=None):
        req = urllib.request.Request("http://127.0.0.1:%s%s" % (port, path), data,
                                     {"Authorization": "Bearer " + key} if key else {})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    job = json.dumps({"id": "intruder", "attempt": 1, "body": {"messages": []}}).encode()
    for key in ("", "wrong"):
        assert call("/status", key)[0] == 401
        assert call("/jobs", key, job)[0] == 401
        assert call("/poll", key, b'{"ids": ["item-0"]}')[0] == 401
        assert call("/invocations", key, job)[0] == 401
    with open(os.path.join(world.state_dir, "key")) as f:
        key = f.read()
    assert os.stat(os.path.join(world.state_dir, "key")).st_mode & 0o77 == 0
    for path in ("/invocations", "/pause", "/v1/chat/completions", "/metrics"):
        assert call(path, key, b"{}")[0] == 404
    assert proc.wait(60) == 0, out_of(world)
    assert_key_nowhere(world, out_of(world))


def test_server_never_healthy(world):
    world.vllm(healthy=False)
    p = world.run(*world.direct_args(), PC_HEALTH_LIMIT_S="3")
    assert p.returncode == 1
    assert "job failed: server never became healthy" in p.stdout and "fake server log" in p.stdout
    world.assert_deleted()
    assert world.sent() == []


def test_connection_drops_then_recovers(world):
    world.write_manifest(14)
    world.vllm(delay=0.5)
    proc = world.popen(*world.direct_args())
    wait_for(lambda: len(world.sent()) >= 4, 30)
    world.edge.drop_until = time.time() + 2
    assert proc.wait(60) == 0, out_of(world)
    world.assert_deleted()
    assert_once_each(world, world.ids)
    assert result_lines(world) == 14, "no item may be written twice"


def test_contact_lost_for_good_deletes(world):
    world.write_manifest(14)
    world.vllm(delay=0.5)
    proc = world.popen(*world.direct_args(), PC_LOST_S="3")
    wait_for(lambda: len(world.sent()) >= 4, 30)
    world.edge.down_until = time.time() + 3600
    assert proc.wait(60) == 1
    assert "lost contact" in out_of(world)
    world.assert_deleted()


@pytest.mark.parametrize("sig", [signal.SIGINT, signal.SIGTERM])
def test_interrupted_run_deletes(world, sig):
    world.write_manifest(30)
    world.vllm(delay=0.5)
    proc = world.popen(*world.direct_args("--no-reaper"))
    wait_for(lambda: len(world.sent()) >= 4, 30)
    proc.send_signal(sig)
    assert proc.wait(60) == 1
    world.assert_deleted()
    assert_key_nowhere(world, out_of(world))


def test_controller_killed_and_resumed(world):
    world.write_manifest(24)
    world.vllm(delay=0.7)
    proc = world.popen(*world.direct_args())
    wait_for(lambda: result_lines(world) >= 4, 40)
    proc.kill()
    proc.wait()
    assert world.fake.machines, "the kill came too late to test anything"
    p = world.run("watch")
    assert p.returncode == 0
    world.assert_deleted()
    assert_once_each(world, world.ids)  # also: the model server ran nothing twice
    assert result_lines(world) == 24
    assert len(world.fake.posts) == 1
    assert_key_nowhere(world, p.stdout + out_of(world))


def test_reaper_deletes_when_controller_dies(world):
    world.vllm(delay=60)
    proc = world.popen(*world.direct_args(), PC_MAX_MINUTES="0.1")
    wait_for(lambda: world.sent(), 30)
    proc.kill()
    proc.wait()
    assert world.fake.machines
    wait_for(lambda: world.state()["phase"] == "closed", 30)
    assert world.fake.machines == {} and not os.path.exists(os.path.join(world.state_dir, "key"))


def test_delete_command_after_a_dead_controller(world):
    world.vllm(delay=60)
    proc = world.popen(*world.direct_args("--no-reaper"))
    wait_for(lambda: world.sent(), 30)
    proc.kill()
    proc.wait()
    assert world.run("delete").returncode == 0
    world.assert_deleted()
    assert_key_nowhere(world)


@pytest.mark.parametrize("endpoint", [
    "http://8000-ws-1.apps.run.brev.nvidia.com", "https://evil.example.com", "https://8000-ws-2.gobrev.dev",
    "https://8000-ws-1.brev.nvidia.com.evil.example", "https://u:p@8000-ws-1.gobrev.dev", ""])
def test_key_only_goes_to_a_brev_host_for_this_machine(endpoint):
    with pytest.raises(ValueError):
        direct.check_endpoint(endpoint, "ws-1", controller.DEFAULTS["host_suffixes"])


# ------------------------------------------------------------ machine types


def docker_flags(world):
    with open(os.path.join(world.stub, "docker_run.json")) as f:
        run = json.load(f)
    return {run[i]: run[i + 1] for i in range(len(run) - 1) if run[i].startswith("--")}


@pytest.mark.parametrize("machine,seqs", [("massedcompute_L40S", "16"), ("massedcompute_H100", "32"),
                                          ("l40s-48gb.1x", "16")])
def test_settings_follow_the_type(world, machine, seqs):
    world.env.pop("PC_CONCURRENCY")
    p = world.run(*world.direct_args(machine=machine, max_spend="6"))
    assert p.returncode == 0
    assert world.fake.posts[0]["instanceType"] == machine and len(world.fake.posts) == 1
    assert docker_flags(world)["--max-num-seqs"] == seqs
    assert world.state()["type"] == machine
    world.assert_deleted()


def test_plan_estimates_from_the_manifests(world):
    ids, then = second(world, 5, repeat=3)
    args = ["plan", "--max-spend", "7", "--manifest", world.manifest, "--images-root", world.tmp + "/img"]
    p = world.run(*args, *then, PC_DELETE_RESERVE_S="1200", PC_MIN_RUNTIME_S="1500", PC_MAX_MINUTES="240")
    assert p.returncode == 0 and world.fake.posts == []
    assert "machine type: massedcompute_H100" in p.stdout and "$3.756 per hour (refused above $4.10)" in p.stdout
    assert "assumptions (all guesses)" in p.stdout
    assert "manifest.jsonl x1: 8 requests, 8 images" in p.stdout
    assert "second.jsonl x3: 15 requests, 15 images" in p.stdout
    assert "smallest --max-spend that start accepts: $2.83" in p.stdout
    assert "MAXIMUM if deletion works: $7.00" in p.stdout
    other = world.run("plan", "--type", "massedcompute_L40S")
    assert "$1.176 per hour" in other.stdout


def test_h100_is_the_default_type(world):
    args = world.direct_args(max_spend="6")
    at = args.index("--type")
    del args[at:at + 2]
    world.env.pop("PC_CONCURRENCY")
    p = world.run(*args)
    assert p.returncode == 0
    assert world.fake.posts[0]["instanceType"] == "massedcompute_H100"
    assert docker_flags(world)["--max-num-seqs"] == "32"


@pytest.mark.parametrize("change,why", [
    (lambda a: [x.replace("massedcompute_L40S", "massedcompute_A100") for x in a], "unknown machine type"),
    (lambda a: [x.replace("massedcompute_L40S", "massedcompute_H100") for x in a], "too short"),
])
def test_type_must_be_known_and_affordable(world, change, why):
    p = world.run(*change(world.direct_args()), PC_MIN_RUNTIME_S="1500", PC_DELETE_RESERVE_S="1200",
                  PC_MAX_MINUTES="240")
    assert p.returncode == 2 and why in p.stderr
    assert world.fake.posts == []


def test_environment_cannot_switch_the_type(world):
    p = world.run(*world.direct_args(), PC_INSTANCE_TYPE="massedcompute_H100")
    assert p.returncode == 0
    assert world.fake.posts[0]["instanceType"] == "massedcompute_L40S"


def test_price_above_the_types_cap_is_refused(world):
    p = world.run(*world.direct_args(machine="massedcompute_H100", max_spend="6"), PC_MAX_PRICE="3.00")
    assert p.returncode == 2 and "above the allowed" in p.stderr and world.fake.posts == []


# ------------------------------------------------------------ large requests


def png(path, width, height, size):
    head = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + width.to_bytes(4, "big") + height.to_bytes(4, "big")
    with open(path, "wb") as f:
        f.write(head + os.urandom(size))


def test_request_with_15_large_pages(world):
    world.write_manifest(3, images=15)
    for name in glob.glob(world.tmp + "/img/*.png"):
        png(name, 1242, 1756, 1_500_000 if name.endswith("-0.png") else 300_000)
    world.env.pop("PC_CONCURRENCY")
    p = world.run(*world.direct_args(machine="massedcompute_H100", max_spend="6"), timeout=150)
    assert p.returncode == 0
    flags = docker_flags(world)
    assert json.loads(flags["--limit-mm-per-prompt"])["image"] == 15
    assert int(flags["--max-model-len"]) >= 15 * 2145 + 2048
    assert int(flags["--max-model-len"]) % 4096 == 0
    with open(os.path.join(world.stub, "requests.jsonl")) as f:
        requests = [json.loads(x) for x in f]
    assert [r["images"] for r in requests] == [15, 15, 15]
    for name in ("item-0-0.png", "item-2-14.png"):  # the model server got the files byte for byte
        with open(os.path.join(world.tmp, "img", name), "rb") as f:
            assert hashlib.sha256(f.read()).hexdigest() in {h for r in requests for h in r["image_sha"]}
    assert max(world.edge.sizes) < 1_000_000, "no request through the port may be large"
    assert world.state()["stages"][0]["parallel"] <= 32


def test_large_requests_run_fewer_at_once(world):
    world.write_manifest(4, images=15)
    for name in glob.glob(world.tmp + "/img/*.png"):
        png(name, 2304, 4096, 10)
    world.env.pop("PC_CONCURRENCY")
    p = world.run("plan", "--manifest", world.manifest, "--images-root", world.tmp + "/img")
    assert "biggest about 140" in p.stdout and ", 2 at once" in p.stdout
    start = world.run(*world.direct_args(machine="massedcompute_L40S"))
    assert start.returncode == 2 and "holds (about" in start.stderr and world.fake.posts == []


def test_context_too_small_is_refused(world):
    world.write_manifest(2, images=15)
    p = world.run(*world.direct_args("--max-model-len", "16384"))
    assert p.returncode == 2 and "too small" in p.stderr and world.fake.posts == []


# ------------------------------------------------------------ gate, then the session plan


def session(world, stages, **extra):
    path = os.path.join(world.tmp, "session.json")
    with open(path, "w") as f:
        json.dump(dict(extra, stages=stages), f)
    return ["--session", path]


def second(world, n=5, **entry):
    ids = world.write_manifest(n, path=os.path.join(world.tmp, "second.jsonl"), prefix="full")
    return ids, session(world, [dict(entry, manifest="second.jsonl")])


def stage_rows(world):
    with open(os.path.join(world.state_dir, "out", world.state()["run_id"], "summary.json")) as f:
        return json.load(f)["manifests"]


def check_script(world, code, sleep=0):
    path = os.path.join(world.tmp, "gate.sh")
    with open(path, "w") as f:
        f.write('cp "$1" "%s/gate-saw.jsonl"\nsleep %s\nexit %d\n' % (world.tmp, sleep, code))
    return ["--gate-check", "bash " + path]


@pytest.mark.parametrize("extra", [None, 0])
def test_gate_passes_and_second_runs_on_the_same_machine(world, extra):
    ids, then = second(world)
    if extra is not None:
        then += check_script(world, extra)
    p = world.run(*world.direct_args(*then))
    assert p.returncode == 0 and "gate passed" in p.stdout
    world.assert_deleted()
    assert len(world.fake.posts) == 1
    assert_once_each(world, world.ids)
    assert_once_each(world, ids, "02-second-results.jsonl")
    assert world.sent().index("full-0") > max(world.sent().index(i) for i in world.ids)
    if extra is not None:
        with open(os.path.join(world.tmp, "gate-saw.jsonl")) as f:
            assert [json.loads(x)["id"] for x in f] == world.ids


@pytest.mark.parametrize("case", ["bad item", "check says no", "check too slow"])
def test_gate_fails_and_second_is_not_run(world, case):
    ids, then = second(world)
    env = {}
    if case == "bad item":
        world.vllm(by_id={"item-5": "500"})
    else:
        then += check_script(world, 1 if case == "check says no" else 0, sleep=30 if "slow" in case else 0)
        env = {"PC_GATE_LIMIT_S": "1"} if "slow" in case else {}
    p = world.run(*world.direct_args(*then), **env)
    assert p.returncode == 1 and "GATE FAILED" in p.stdout
    world.assert_deleted()
    assert not [i for i in world.sent() if i.startswith("full")]
    assert stage_rows(world)[1]["not_run"] == len(ids)


def test_stops_between_manifests_and_reports_the_rest(world):
    """Priority order: the one that does not fit is not started; a later small one that fits still runs."""
    big = world.write_manifest(5, path=os.path.join(world.tmp, "big.jsonl"), prefix="big")
    small = world.write_manifest(3, path=os.path.join(world.tmp, "small.jsonl"), prefix="small")
    then = session(world, [{"manifest": "big.jsonl", "minutes": 30}, {"manifest": "small.jsonl", "minutes": 0.1}])
    p = world.run(*world.direct_args(*then))
    assert p.returncode == 1 and "big.jsonl NOT RUN" in p.stdout
    world.assert_deleted()
    assert not set(big) & set(world.sent())
    assert set(small) <= set(world.sent())
    rows = stage_rows(world)
    assert [r["not_run"] for r in rows] == [0, 5, 0] and "not enough" in rows[1]["status"]


def test_time_limit_in_the_middle_of_the_queue(world):
    a = world.write_manifest(6, path=os.path.join(world.tmp, "a.jsonl"), prefix="aa")
    b = world.write_manifest(3, path=os.path.join(world.tmp, "b.jsonl"), prefix="bb")
    then = session(world, [{"manifest": "a.jsonl", "minutes": 0.01}, {"manifest": "b.jsonl"}])
    world.vllm(by_id={}, delay=0)
    proc = world.popen(*world.direct_args(*then), PC_MAX_MINUTES="0.15")
    wait_for(lambda: world.sent(), 30)
    world.vllm(delay=30)
    assert proc.wait(60) == 1, out_of(world)
    world.assert_deleted()
    assert "time or cost limit" in out_of(world) or "hard time limit" in out_of(world)  # whichever fires first
    rows = stage_rows(world)
    assert rows[-1]["not_run"] == len(b)


def test_repeat_gets_separate_ids(world):
    ids, then = second(world, 3, repeat=3)
    p = world.run(*world.direct_args(*then))
    assert p.returncode == 0
    want = ["%s#%d" % (i, k) for k in (1, 2, 3) for i in ids]
    assert [r["id"] for r in world.records("02-second-results.jsonl")] == want
    sent = [i for i in world.sent() if i.startswith("full")]
    assert sorted(sent) == sorted(ids * 3), "each repeat is its own run on the model server"


def test_killed_during_the_second_manifest_and_resumed(world):
    ids, then = second(world, 24)
    world.vllm(delay=0.6)
    proc = world.popen(*world.direct_args(*then))
    wait_for(lambda: [i for i in world.sent() if i.startswith("full")], 40)
    time.sleep(1)
    proc.kill()
    proc.wait()
    assert world.fake.machines
    p = world.run("watch")
    assert p.returncode == 0
    world.assert_deleted()
    assert_once_each(world, world.ids)
    assert_once_each(world, ids, "02-second-results.jsonl")
    assert len(world.fake.posts) == 1


def test_missing_second_image_is_refused_before_any_machine(world):
    ids, then = second(world)
    os.remove(os.path.join(world.tmp, "img", "full-2-0.png"))
    p = world.run(*world.direct_args(*then))
    assert p.returncode == 2 and world.fake.posts == []


# ------------------------------------------------------------ the local command between stages

COMMAND = """import json, os, sys, time
results, out = sys.argv[2:4]
mode = sys.argv[1]
with open(os.path.join(os.path.dirname(__file__), "calls"), "a") as f:
    f.write(json.dumps({"env": sorted(k for k in os.environ if k.startswith(("BREV_", "HF_")))}) + "\\n")
if mode == "fail":
    sys.exit(3)
if mode == "hang":
    time.sleep(60)
if mode == "slow":
    time.sleep(2)
summary = json.load(open(os.path.join(results, "summary.json")))
assert summary["manifests"][1]["ok"] == 4, summary
seen = [json.loads(x) for x in open(summary["manifests"][1]["results"])]
rows = [{"id": "next-" + r["id"], "images": ["item-0-0.png"], "prompt": "next-" + r["id"] + " again"} for r in seen]
if mode == "bad manifest":
    rows = [{"id": "x", "prompt": "no images key"}]
if mode == "too many images":
    rows = [{"id": "x", "images": ["item-0-0.png"] * 5, "prompt": "x"}]
if mode != "no manifest":
    with open(os.path.join(out, "next.jsonl"), "w") as f:
        f.writelines(json.dumps(r) + "\\n" for r in rows)
if mode != "nothing":
    with open(os.path.join(out, "queue.json"), "w") as f:
        f.write("not json" if mode == "bad queue" else json.dumps([{"manifest": "next.jsonl"}]))
"""


def with_command(world, mode, **extra):
    path = os.path.join(world.tmp, "pick.py")
    with open(path, "w") as f:
        f.write(COMMAND)
    world.write_manifest(4, path=os.path.join(world.tmp, "practice.jsonl"), prefix="practice")
    return session(world, [{"manifest": "practice.jsonl"},
                           dict(extra, command=["python3", "pick.py", mode, "{results}", "{out}"])])


def test_command_writes_the_next_manifests(world):
    then = with_command(world, "ok")
    p = world.run(*world.direct_args(*then), HF_TOKEN="dummy-value")
    assert p.returncode == 0, p.stdout
    world.assert_deleted()
    assert len(world.fake.posts) == 1
    assert_once_each(world, ["next-practice-%d" % i for i in range(4)], "04-next-results.jsonl")
    assert [r["ok"] for r in stage_rows(world)] == [8, 4, 4]
    with open(os.path.join(world.tmp, "calls")) as f:
        assert [json.loads(x)["env"] for x in f] == [[]], "the command gets no Brev or Hugging Face variables"


@pytest.mark.parametrize("mode,why", [
    ("fail", "it exited 3"), ("hang", "ran longer than"), ("bad manifest", "not valid"),
    ("bad queue", "not valid"), ("no manifest", "not valid"), ("nothing", "not valid"),
    ("too many images", "not valid")])
def test_command_that_goes_wrong_deletes_the_machine(world, mode, why):
    then = with_command(world, mode, time_limit_s=2)
    p = world.run(*world.direct_args(*then))
    assert p.returncode == 1 and "local command failed" in p.stdout and why in p.stdout, p.stdout
    world.assert_deleted()
    assert not [i for i in world.sent() if i.startswith("next")]
    assert [r["ok"] for r in stage_rows(world)] == [8, 4], "earlier results are kept"


def test_killed_while_the_command_runs_and_resumed(world):
    then = with_command(world, "slow")
    proc = world.popen(*world.direct_args(*then))
    wait_for(lambda: os.path.exists(os.path.join(world.tmp, "calls")), 40)
    proc.kill()
    proc.wait()
    p = world.run("watch")
    assert p.returncode == 0, p.stdout
    world.assert_deleted()
    assert [r["ok"] for r in stage_rows(world)] == [8, 4, 4]
    assert sorted(world.sent()) == sorted(set(world.sent())), "nothing ran twice"


def test_bad_session_plan_is_refused_before_any_machine(world):
    for stages in ([], [{"manifest": "nope.jsonl"}], [{"command": []}], [{"manifest": "m", "typo": 1}]):
        p = world.run(*world.direct_args(*session(world, stages)))
        assert p.returncode == 2, stages
    assert world.fake.posts == []


REWRITE = """import sys
rows = open(sys.argv[1]).read()
assert rows.count('"status": "ok"') == 4
if sys.argv[3] == "rewrite":
    text = open(sys.argv[2]).read().replace('"id": "untuned', '"id": "tuned')
    open(sys.argv[2], "w").write(text)
"""


@pytest.mark.parametrize("mode", ["rewrite", "leave"])
def test_command_rewrites_a_prepared_manifest(world, mode):
    """For a command that rewrites its test manifest in place, named under "then"."""
    with open(os.path.join(world.tmp, "choose.py"), "w") as f:
        f.write(REWRITE)
    world.write_manifest(4, path=os.path.join(world.tmp, "practice.jsonl"), prefix="practice")
    ids = world.write_manifest(3, path=os.path.join(world.tmp, "test.jsonl"), prefix="untuned")
    then = session(world, [
        {"manifest": "practice.jsonl"},
        {"command": ["python3", "choose.py", "{results:practice}", "test.jsonl", mode], "then":
         [{"manifest": "test.jsonl"}]}])
    plan = world.run("plan", "--manifest", world.manifest, "--images-root", world.tmp + "/img", *then)
    assert "test.jsonl x1: 3 requests" in plan.stdout
    p = world.run(*world.direct_args(*then))
    world.assert_deleted()
    if mode == "rewrite":
        assert p.returncode == 0, p.stdout
        assert [r["ok"] for r in stage_rows(world)] == [8, 4, 3]
    else:
        assert p.returncode == 1 and "it did not write" in p.stdout
        assert not [i for i in world.sent() if i.startswith("untuned")]
    assert ids


def test_direct_job_script_passes_shellcheck(world):
    from pc import controller, jobgen
    cfg = dict(controller.DEFAULTS, run_id="r1", attempt="a1", max_images=15, job_limit_s=600, port=8000,
               work_base="/tmp/pc-job")
    script = jobgen.render_direct(cfg, "0" * 64)
    assert "@" + "PC_" not in script and "#@GATEWAY@" not in script
    start = script.index("\n", script.index("stages.sh\" <<")) + 1
    marker = script[:start].rsplit("<<", 1)[1].strip().strip("'\"")
    inner = script[start:script.index("\n" + marker, start)]
    exe = os.environ.get("PC_SHELLCHECK") or os.path.normpath(os.path.join(
        ROOT, "../../sc/x/shellcheck_py-0.10.0.1.data/scripts/shellcheck"))
    for text in (script, "#!/bin/bash\n" + inner):
        p = subprocess.run([exe, "-"], input=text, capture_output=True, text=True)
        assert p.returncode == 0, p.stdout


def test_g7e_asks_for_its_disk_and_counts_its_price(world):
    p = world.run(*world.direct_args(machine="g7e.2xlarge", max_spend="3.5"))
    assert p.returncode == 0, p.stdout
    world.assert_deleted()
    body, = world.fake.posts
    assert body["instanceType"] == "g7e.2xlarge" and body["diskStorage"] == "200Gi"
    assert world.state()["price"] == pytest.approx(4.035744 + 0.000164 * 200, abs=1e-4)
    with open(os.path.join(world.stub, "docker_run.json")) as f:
        assert "VLLM_USE_DEEP_GEMM=0" in json.load(f)


def test_g7e_above_the_cap_with_its_disk_is_refused(world):
    p = world.run(*world.direct_args(machine="g7e.2xlarge", max_spend="3.5"), PC_DISK_GB="1000")
    assert p.returncode == 2 and "above the allowed $4.10" in p.stderr and world.fake.posts == []
