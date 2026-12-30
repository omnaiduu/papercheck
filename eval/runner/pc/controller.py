"""Start one machine, watch it, delete it for certain."""
import base64
import fcntl
import hashlib
import io
import json
import os
import re
import secrets
import shlex
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time

from . import client, direct, jobgen, proxy, sizing
from .brev import Brev, BrevError, ListError
from .transport import TransportError, open_transport

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = "pc-eval-"
EXIT_OK, EXIT_RUN_FAILED, EXIT_REFUSED, EXIT_NOT_DELETED, EXIT_OTHER_MACHINES = 0, 1, 2, 3, 4

# Every number can be overridden with PC_<NAME> in the environment.
DEFAULTS = {
    "instance_type": "massedcompute_H100", "max_price": 4.10,
    "image": "vllm/vllm-openai:v0.35.0", "model": "Qwen/Qwen3.8-27B-FP8",
    "max_model_len": 16384, "concurrency": 32, "gpu_memory": 0.92, "max_tokens": 2048, "port": 8000,
    "min_disk_gb": 70, "pull_limit_s": 900, "health_limit_s": 1500, "smoke_n": 2,
    "request_timeout_s": 300, "request_retries": 2, "retry_wait_s": 3.0, "final_tries": 8,
    "beat_every_s": 120.0, "max_minutes": 240.0, "min_runtime_s": 1500.0, "boot_allowance_s": 720.0,
    "delete_reserve_s": 1200.0, "poll_s": 30.0, "first_beat_s": 1200.0, "stale_s": 600.0,
    "settle_s": 600.0, "confirm_reads": 3, "gap_s": 10.0, "delete_timeout_s": 1200.0, "redelete_s": 120.0,
    "call_timeout_s": 60.0, "create_timeout_s": 180.0, "lookup_s": 60.0, "list_every": 4,
    "reaper_grace_s": 120.0, "reaper_retry_s": 300.0, "reaper_give_up_s": 43200.0, "work_base": "",
    # direct mode
    "vllm_port": 8001, "port_limit_s": 900.0, "allow_limit_s": 900.0, "auth_wall_limit_s": 180.0,
    "ready_limit_s": 2700.0, "lost_s": 600.0, "health_poll_s": 10.0, "client_poll_s": 2.0,
    "upload_timeout_s": 120.0, "status_timeout_s": 20.0, "max_errors_in_row": 10, "gate_limit_s": 600.0,
    "host_suffixes": ".brev.nvidia.com,.gobrev.dev,.brevlab.com", "chunk_chars": 700000, "command_limit_s": 180.0,
    "disk_gb": 0, "docker_env": "",  # disk_gb 0: the CLI's default (120 GB where the size is a choice)
    # sizing and estimates (guesses, see README)
    # measured on run 261228-120602: 1,180 output tokens a request; setup (boot + pull + load) 17 minutes
    "kv_tokens": 400000, "est_out_per_request": 1180, "est_out_per_image": 0, "est_setup_min": 10.0,
    "est_approval_min": 0.0,
    # live mode
    "live_context": 32768, "live_max_images": 12, "live_concurrency": 16, "live_kv_dtype": "fp8",
    "live_request_limit_s": 900.0,
}

# What differs between machine types. A type that is not listed here is refused: nothing is guessed
# and nothing switches type. PC_<NAME> in the environment still overrides a value.
# est_* are guesses used only to print estimates.
TYPES = {
    # H100 decode curve: Spheron's measured FP8 table for H100 SXM, times 0.7 because this is likely PCIe.
    "massedcompute_H100": {"gpu_gib": 79, "listed_price": 3.756, "max_price": 4.10, "concurrency": 32, "gpu_memory": 0.92, "max_model_len": 16384,
                           "kv_tokens": 400000, "est_boot_min": 7.0, "est_prefill_tok_s": 8000,
                           "est_decode": {1: 20, 4: 75, 8: 143, 16: 264, 32: 455}},
    # AWS RTX PRO 6000 96 GB. Flexible ports. Speed is assumed equal to the H100 figures (a guess).
    "g7e.2xlarge": {"gpu_gib": 95, "listed_price": 4.069, "max_price": 4.10, "concurrency": 32, "gpu_memory": 0.92,
                    "max_model_len": 16384, "kv_tokens": 500000, "disk_gb": 200,
                    "docker_env": "VLLM_USE_DEEP_GEMM=0", "est_boot_min": 7.0, "est_prefill_tok_s": 8000,
                    "est_decode": {1: 20, 4: 75, 8: 143, 16: 264, 32: 455}},
    # L40S: same source; nothing was measured above 8 requests.
    "massedcompute_L40S": {"gpu_gib": 45, "listed_price": 1.176, "max_price": 1.40, "concurrency": 16, "gpu_memory": 0.92, "max_model_len": 16384,
                           "kv_tokens": 90000, "est_boot_min": 6.5, "est_prefill_tok_s": 2000,
                           "est_decode": {1: 26, 4: 95, 8: 181}},
    # L40: same memory and same provider as the L40S, not measured here. Speeds are half of the L40S figures (a guess).
    "massedcompute_L40": {"gpu_gib": 45, "listed_price": 1.068, "max_price": 1.25, "concurrency": 16, "gpu_memory": 0.92, "max_model_len": 16384,
                          "kv_tokens": 90000, "est_boot_min": 6.5, "est_prefill_tok_s": 1000,
                          "est_decode": {1: 13, 4: 48, 8: 90}},
    # RTX 6000 Ada: the same chip and memory size as the L40, not measured here. L40 figures.
    "massedcompute_RTX6000Ada": {"gpu_gib": 45, "listed_price": 0.89, "max_price": 1.05, "concurrency": 16, "gpu_memory": 0.92, "max_model_len": 16384,
                                 "kv_tokens": 90000, "est_boot_min": 6.5, "est_prefill_tok_s": 1000,
                                 "est_decode": {1: 13, 4: 48, 8: 90}},
    "l40s-48gb.1x": {"gpu_gib": 45, "listed_price": 1.74, "max_price": 1.90, "concurrency": 16, "gpu_memory": 0.92, "max_model_len": 16384,
                     "kv_tokens": 90000, "est_boot_min": 7.0, "est_prefill_tok_s": 2000,
                     "est_decode": {1: 26, 4: 95, 8: 181}},
}

def settings(instance_type=None):
    profile = dict(TYPES.get(instance_type or DEFAULTS["instance_type"], {}))
    cfg = {"instance_type": instance_type or DEFAULTS["instance_type"]}
    for key, default in DEFAULTS.items():
        if key == "instance_type":
            continue  # only --type (or the run's record) chooses the machine
        default = profile.get(key, default)
        raw = os.environ.get("PC_" + key.upper())
        cfg[key] = type(default)(raw) if raw not in (None, "") else default
    return cfg


class Refused(Exception):
    pass


def say(text):
    print("%s %s" % (time.strftime("%H:%M:%S", time.gmtime()), text), flush=True)


class State:
    """state.json: what was started. Written before create is called. Holds no secrets."""

    def __init__(self, directory):
        self.dir = os.path.abspath(directory)
        self.path = os.path.join(self.dir, "state.json")

    def load(self):
        try:
            with open(self.path) as f:
                return json.load(f)
        except FileNotFoundError:
            return None
        except ValueError:
            raise Refused("state.json is damaged: %s. Run `delete`, then move the file away." % self.path)

    def _write(self, data):
        tmp = "%s.tmp%d" % (self.path, os.getpid())
        with open(tmp, "w") as f:
            json.dump(data, f, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self.path)

    def create(self, data):
        os.makedirs(self.dir, exist_ok=True)
        tmp = "%s.new%d" % (self.path, os.getpid())
        with open(tmp, "w") as f:
            json.dump(data, f, indent=1)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.link(tmp, self.path)  # fails if a record already exists
        except FileExistsError:
            raise Refused("a run is already recorded in %s" % self.path)
        finally:
            os.remove(tmp)

    def update(self, **changes):
        with open(self.path + ".lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            data = self.load()
            if data is None:
                return None
            data.update(changes)
            self._write(data)
            return data


def controller_lock(directory):
    """Held by start and watch, so only one of them drives a run. delete never needs it."""
    os.makedirs(directory, exist_ok=True)
    f = open(os.path.join(directory, "controller.lock"), "a")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise Refused("another start or watch is running on this state folder")
    return f


def global_lock():
    """One start per computer, even with different state folders."""
    path = os.environ.get("PC_GLOBAL_LOCK") or os.path.expanduser("~/.papercheck-eval.lock")
    f = open(path, "a")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise Refused("another start is running on this computer")
    return f


def matches(row, rec):
    if rec is None:
        return row["name"].startswith(PREFIX)
    return (row["name"] == rec["name"] or row["name"].startswith(rec["name"] + "-")
            or (rec.get("workspace_id") and row["id"] == rec["workspace_id"]))


def ensure_deleted(brev, cfg, rec=None, delete_all=False):
    """Delete until the list shows the machine gone. Returns (confirmed, other_machines, last_problem).

    Confirmed means `confirm_reads` good listings in a row without it. If the machine was never seen
    after a create attempt, that must also hold `settle_s` after the attempt: it can appear late.
    """
    ignore_signals()  # do not let a second Ctrl-C leave a paid machine
    seen = bool(rec and rec.get("seen"))
    settle_until = 0 if rec is None or seen else rec["created_at"] + cfg["settle_s"]
    deadline = max(time.time() + cfg["delete_timeout_s"], settle_until + cfg["delete_timeout_s"] / 2)
    absent, asked, known, problem, others = 0, {}, set(), "", []
    if rec and rec.get("workspace_id"):
        known.add(rec["workspace_id"])

    def target(row):
        return delete_all or matches(row, rec)

    def request(workspace_id):
        nonlocal problem
        if time.time() - asked.get(workspace_id, 0) < cfg["redelete_s"]:
            return
        ok, detail = brev.delete(workspace_id)
        say("delete request for %s: %s" % (workspace_id, detail[:300]))
        if ok:
            asked[workspace_id] = time.time()
        else:
            problem = detail

    while True:
        try:
            rows = brev.list()
        except BrevError as e:
            absent, problem = 0, str(e)
            say("cannot list machines: %s" % e)
            try:  # still try to delete what we can find another way
                known |= {r["id"] for r in brev.rest_list() if target(r)}
            except BrevError:
                pass
            for workspace_id in sorted(known):
                try:
                    request(workspace_id)
                except BrevError as e2:
                    problem = str(e2)
        else:
            found = [r for r in rows if target(r)]
            others = [r["name"] for r in rows if not target(r)]
            if found:
                absent, settle_until = 0, 0
                for row in found:
                    known.add(row["id"])
                    if row.get("status") == "DELETING" and row["id"] in asked:
                        continue
                    try:
                        request(row["id"])
                    except BrevError as e:
                        problem = str(e)
                problem = problem or "still listed as %s" % found[0].get("status")
            else:
                absent += 1
                if absent >= cfg["confirm_reads"] and time.time() >= settle_until:
                    return True, others, ""
        if time.time() >= deadline:
            return False, others, problem or "not confirmed in time"
        time.sleep(cfg["gap_s"])


def shout_not_deleted(rec, problem):
    name = rec["name"] if rec else "(any machine)"
    bar = "!" * 70
    print("\n%s\nTHE MACHINE IS NOT CONFIRMED DELETED: %s\nIT MAY STILL BE COSTING MONEY.\n"
          "Delete it now by hand in the Brev console (https://brev.nvidia.com).\nLast problem: %s\n%s\n"
          % (bar, name, problem, bar), file=sys.stderr, flush=True)


def delete_and_record(brev, cfg, state, delete_all=False):
    rec = state.load() if state else None
    confirmed, others, problem = ensure_deleted(brev, cfg, rec, delete_all)
    if not confirmed:
        shout_not_deleted(rec, problem)
        with open(os.path.join(ensure_dir(state.dir), "NOT_DELETED"), "a") as f:
            f.write("%s %s\n" % (time.ctime(), problem))
        return EXIT_NOT_DELETED
    say("confirmed: the machine is gone")
    if state:
        remove_key(state)
    if rec:
        state.update(phase="closed", deleted_at=(rec["phase"] == "closed" and rec.get("deleted_at")) or time.time())
        try:
            os.remove(os.path.join(state.dir, "NOT_DELETED"))
        except FileNotFoundError:
            pass
    if others:
        print("WARNING: other machines exist and were NOT deleted: %s\nIf they are yours to remove: "
              "`delete --all`, or the Brev console." % ", ".join(others), file=sys.stderr, flush=True)
        return EXIT_OTHER_MACHINES
    return EXIT_OK


def ensure_dir(path):
    os.makedirs(path, exist_ok=True)
    return path


def key_path(state):
    return os.path.join(state.dir, "key")


def write_key(state, key):
    """The run's key lives only here (owner-readable) until the machine is confirmed deleted."""
    ensure_dir(state.dir)
    remove_key(state)
    with os.fdopen(os.open(key_path(state), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        f.write(key)


def remove_key(state):
    try:
        os.remove(key_path(state))
    except FileNotFoundError:
        pass


# ---------------------------------------------------------------- bundle and results

def build_bundle(manifest, images_root, allow_missing):
    items = client.load_manifest(manifest)
    if not items:
        raise Refused("the manifest is empty")
    out, packed, missing = [], {}, []
    for item in items:
        rels = []
        for rel in item["images"]:
            full = os.path.join(images_root, rel)
            if full not in packed:
                packed[full] = "images/%05d%s" % (len(packed), os.path.splitext(rel)[1])
                if not os.path.isfile(full):
                    missing.append(rel)
            rels.append(packed[full])
        out.append(dict(item, images=rels))
    if missing and not allow_missing:
        raise Refused("missing image files (nothing was started): %s" % ", ".join(missing[:5]))
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", compresslevel=1) as tar:
        def add(name, data):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        add("manifest.jsonl", "".join(json.dumps(x) + "\n" for x in out).encode())
        with open(client.__file__, "rb") as f:
            add("client.py", f.read())
        for full, name in packed.items():
            if os.path.isfile(full):
                with open(full, "rb") as f:
                    add(name, f.read())
    return buf.getvalue(), items


def check_private_store(spec, token):
    """Verify both credentials before spending. Only random probe bytes cross the wire."""
    if not spec.startswith("hf:") or not token:
        raise Refused("need hf:OWNER/DATASET and a temporary machine token")
    controller = transport_for(spec)
    machine = open_transport(spec, token)
    for side in (controller, machine):
        if side.info().get("private") is not True:
            raise Refused("the Hugging Face dataset must be private")
    prefix = "checks/" + secrets.token_hex(10)
    probe = secrets.token_hex(16).encode()
    controller.put({prefix + "/input.txt": probe})
    if machine.get(prefix + "/input.txt") != probe:
        raise Refused("the machine credential cannot read the controller's probe")
    path = prefix + "/reply.txt"
    machine.put({path: probe})
    if path not in controller.list(prefix) or controller.get(path) != probe:
        raise Refused("the controller cannot retrieve the machine's probe")
    return controller


def upload_bundle(transport, run_id, blob, part_size=4_000_000):
    base = "runs/%s/bundle" % run_id
    chunks = [blob[i:i + part_size * 3 // 4] for i in range(0, len(blob), part_size * 3 // 4)]
    names = ["part-%04d.b64" % i for i in range(len(chunks))]
    for i in range(0, len(chunks), 4):
        transport.put({"%s/%s" % (base, names[j]): base64.b64encode(chunks[j])
                       for j in range(i, min(i + 4, len(chunks)))})
    index = json.dumps({"parts": names, "sha256": hashlib.sha256(blob).hexdigest()}).encode()
    transport.put({base + "/index.json": index})
    if transport.get(base + "/index.json") != index:
        raise Refused("the file store did not return what was just uploaded")


def fetch_results(transport, state):
    """Download result parts and the log; merge into results.jsonl (an ok record wins)."""
    rec = state.load()
    out = ensure_dir(os.path.join(state.dir, "out", rec["run_id"]))
    parts = ensure_dir(os.path.join(out, "parts"))
    try:
        for path in transport.list("runs/%s/results" % rec["run_id"]):
            local = os.path.join(parts, os.path.basename(path))
            if not os.path.exists(local):
                data = transport.get(path)
                if data is not None:
                    with open(local + ".tmp", "wb") as f:
                        f.write(data)
                    os.replace(local + ".tmp", local)
        log = transport.get("runs/%s/attempts/%s/log.txt" % (rec["run_id"], rec["attempt"]))
        if log is not None:
            with open(os.path.join(out, "log.txt"), "wb") as f:
                f.write(log)
    except TransportError as e:
        say("could not fetch all results yet: %s" % e)
    best = {}
    for name in sorted(os.listdir(parts)):
        if name.endswith(".jsonl"):
            with open(os.path.join(parts, name)) as f:
                for line in f:
                    try:
                        r = json.loads(line)
                        if best.get(r["id"], {}).get("status") != "ok":
                            best[r["id"]] = r
                    except (ValueError, KeyError):
                        pass
    with open(os.path.join(out, "results.jsonl"), "w") as f:
        for item_id in rec["ids"]:  # every manifest item gets a line
            f.write(json.dumps(best.get(item_id, {"id": item_id, "status": "not_run"})) + "\n")
    n_ok = sum(1 for i in rec["ids"] if best.get(i, {}).get("status") == "ok")
    n_err = sum(1 for i in rec["ids"] if i in best and best[i]["status"] != "ok")
    return out, n_ok, n_err, len(rec["ids"]) - n_ok - n_err


def get_json(transport, path):
    data = transport.get(path)
    return None if data is None else json.loads(data)


def transport_for(spec, env_token="PC_HF_CONTROLLER_TOKEN"):
    # On the owner's proxy the real credential replaces this placeholder.
    return open_transport(spec, os.environ.get(env_token) or os.environ.get("HF_TOKEN") or "proxy-injected")


# ---------------------------------------------------------------- plan and start

def budget(cfg, price, max_spend=None):
    """Longest the controller lets the machine live, so time plus deletion stays within max_spend."""
    run_s = cfg["max_minutes"] * 60
    if max_spend is not None:
        run_s = min(run_s, max_spend / price * 3600 - cfg["delete_reserve_s"])
    return run_s


def check_type(instance_type):
    if instance_type not in TYPES:
        raise Refused("unknown machine type %r; known: %s" % (instance_type, ", ".join(TYPES)))


def stage_name(number, stage):
    """File prefix of a stage's results: "" for the first, else "NN-manifestname-"."""
    if number == 0:
        return ""
    stem = os.path.splitext(os.path.basename(stage["manifest"]))[0] if "manifest" in stage else "command"
    return "%02d-%s-" % (number + 1, re.sub(r"[^A-Za-z0-9]+", "_", stem))


def session_stages(manifest, images_root, session, cfg):
    """(session plan, stages). Stage 0 is --manifest (the gate), then the plan's stages in order."""
    first = {"manifest": os.path.abspath(manifest), "images_root": os.path.abspath(images_root),
             "repeat": 1, "minutes": None}
    plan_file, stages = {}, []
    if session:
        plan_file, stages = sizing.load_session(session, images_root, cfg["command_limit_s"])
    stages = [first] + stages
    for number, stage in enumerate(stages):
        stage["id"], stage["name"] = number, stage_name(number, stage)
    return plan_file, stages


def with_planned(stages):
    """The stages, with each command's already existing "then" manifests after it, for the estimate."""
    for stage in stages:
        yield stage
        if "command" in stage and stage.get("then"):
            yield from [s for s in sizing.then_stages(stage, stages[0]["images_root"])
                        if os.path.exists(s["manifest"])]
        elif "command" in stage:
            say("  (manifests that command writes are NOT in this estimate)")


def live_settings(cfg, max_model_len=None, max_images=None):
    """The server settings of a live session."""
    cfg = dict(cfg, live=True, max_model_len=max_model_len or cfg["live_context"],
               max_images=max_images or cfg["live_max_images"],
               concurrency=min(cfg["concurrency"], cfg["live_concurrency"]))
    if cfg["max_model_len"] < 1024 or cfg["max_images"] < 1:
        raise Refused("the context or the images per request are too small")
    return cfg


def live_budget(cfg, price, max_spend=None, minutes=None):
    run_s = budget(cfg, price, max_spend)
    return run_s if minutes is None else min(run_s, minutes * 60)


def say_live(cfg):
    fit = sizing.live_fit(TYPES[cfg["instance_type"]]["gpu_gib"], cfg)
    say("live server: context %d tokens a conversation, up to %d images a request, %d requests at once"
        % (cfg["max_model_len"], cfg["max_images"], cfg["concurrency"]))
    say("estimate of what fits: about %d KV tokens, so %d conversations of the full context at once, or %d of "
        "about %d tokens each; more than that wait or restart, they do not fail"
        % (fit["kv_tokens"], fit["full"], cfg["concurrency"], fit["each"]))
    flags = jobgen.vllm_flags(cfg)
    say("vLLM flags: %s" % " ".join(shlex.quote(f) for f in flags))


def plan(brev, instance_type=None, max_spend=None, stages=(), live=None):
    """Prints cost figures. Changes nothing."""
    name = instance_type or DEFAULTS["instance_type"]
    check_type(name)
    cfg, profile = settings(name), TYPES[name]
    try:
        say("balance: $%.2f" % brev.balance())
        say("machines that exist now: %s" % (", ".join(r["name"] for r in brev.list()) or "none"))
    except BrevError as e:
        say("could not read balance or list: %s" % e)
    say("machine type: %s" % name)
    try:
        price = brev.price(name, cfg["disk_gb"])
        say("live price: $%.3f per hour (refused above $%.2f); at most %d requests at once"
            % (price, cfg["max_price"], cfg["concurrency"]))
    except BrevError as e:
        price = profile["listed_price"]
        say("NOT AVAILABLE NOW: %s" % e)
        say("the figures below use the earlier listed price $%.3f per hour; start would refuse" % price)
    run_s = budget(cfg, price, max_spend)
    if live is not None:
        cfg = live_settings(cfg, live.get("max_model_len"), live.get("max_images"))
        run_s = live_budget(cfg, price, max_spend, live.get("minutes"))
        say_live(cfg)
    say("smallest --max-spend that start accepts: $%.2f"
        % (price * (cfg["min_runtime_s"] + cfg["delete_reserve_s"]) / 3600 + 0.01))
    if stages:
        setup = profile["est_boot_min"] + cfg["est_approval_min"] + cfg["est_setup_min"]
        total = setup
        say("assumptions (all guesses): boot %.1f min, host approval %.0f min, image pull + model download + load "
            "%.0f min; image tokens read from the files; output %d tokens a request plus %d an image; input read at "
            "%d tokens/s; output tokens/s by requests at once %s; KV cache room %d tokens"
            % (profile["est_boot_min"], cfg["est_approval_min"], cfg["est_setup_min"], cfg["est_out_per_request"],
               cfg["est_out_per_image"], profile["est_prefill_tok_s"], profile["est_decode"], cfg["kv_tokens"]))
        for stage in with_planned(stages):
            if "command" in stage:
                total += stage["time_limit_s"] / 60
                say("local command: at most %.1f min, $%.2f" % (stage["time_limit_s"] / 60,
                                                             price * stage["time_limit_s"] / 3600))
                continue
            c = sizing.describe(stage, cfg)
            minutes = sizing.seconds(c, profile) / 60
            total += minutes
            say("%s x%d: %d requests, %d images (up to %d a request, biggest about %d tokens), %d at once: "
                "%.1f min, $%.2f; done by minute %.0f%s"
                % (os.path.basename(stage["manifest"]), stage["repeat"], c["requests"], c["images"],
                   c["max_images"], c["biggest_tokens"], c["parallel"], minutes, price * minutes / 60, total,
                   "" if total <= run_s / 60 else "  <-- past the run limit: would not run or would be cut off"))
        say("estimate: %.0f minutes, $%.2f (setup alone %.0f minutes, $%.2f)"
            % (total + 2, price * (total + 2) / 60, setup, price * setup / 60))
    if run_s < cfg["min_runtime_s"]:
        if live is not None and live.get("minutes") is not None and live["minutes"] * 60 < cfg["min_runtime_s"]:
            say("live would refuse --minutes below %.0f" % (cfg["min_runtime_s"] / 60))
        else:
            say("with --max-spend $%.2f start would refuse this type" % max_spend)
    else:
        say("watch starts deleting the machine after at most %.0f minutes" % (run_s / 60))
        say("MAXIMUM if deletion works: $%.2f (run limit plus %.0f minutes for deleting)"
            % (price * (run_s + cfg["delete_reserve_s"]) / 3600, cfg["delete_reserve_s"] / 60))
    say("if deletion fails or this computer dies, billing continues until you delete it by hand")
    return EXIT_OK


class Stop(BaseException):
    pass


def ignore_signals():
    for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(s, signal.SIG_IGN)


def install_signals():
    def handler(signum, _frame):
        ignore_signals()
        raise Stop("signal %d" % signum)
    for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        if s == signal.SIGHUP and signal.getsignal(s) == signal.SIG_IGN:
            continue  # started with nohup: a closed terminal must not end the run
        signal.signal(s, handler)


def spawn_reaper(state):
    """A separate process that deletes at the time limit even if start/watch dies."""
    log = open(os.path.join(state.dir, "reaper.log"), "a")
    p = subprocess.Popen([sys.executable, os.path.join(ROOT, "runner.py"), "--state-dir", state.dir, "reaper"],
                         stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
    state.update(reaper_pid=p.pid)


def preflight(brev, cfg, state, a):
    """Every check made before spending. Returns (locks to hold until the run ends, price, run limit)."""
    if not a.confirm_spend or a.max_spend is None or not a.max_spend > 0:
        raise Refused("%s spends money. It needs --confirm-spend and --max-spend DOLLARS." % a.cmd)
    only_one = global_lock()
    lock = controller_lock(state.dir)
    if state.load() is not None:
        raise Refused("a run is already recorded in %s. Use watch, delete, or (when the machine is "
                      "gone) archive." % state.path)
    check_type(cfg["instance_type"])
    price = brev.price(cfg["instance_type"], cfg["disk_gb"])
    if price > cfg["max_price"]:
        raise Refused("live price $%.3f is above the allowed $%.2f" % (price, cfg["max_price"]))
    balance = brev.balance()
    if a.max_spend > balance:
        raise Refused("--max-spend $%.2f is more than the balance $%.2f" % (a.max_spend, balance))
    run_s = budget(cfg, price, a.max_spend)
    if run_s < cfg["min_runtime_s"]:
        raise Refused("--max-spend $%.2f buys only %.0f minutes; too short to finish a run"
                      % (a.max_spend, max(run_s, 0) / 60))
    rows = brev.list()
    if rows:
        raise Refused("machines already exist: %s. Nothing was started." % ", ".join(r["name"] for r in rows))
    return (only_one, lock), price, run_s


def new_run(run_id):
    run_id = run_id or time.strftime("%y%m%d-%H%M%S", time.gmtime())
    if not run_id.replace("-", "").isalnum():
        raise Refused("--run-id may hold only letters, digits and hyphens")
    attempt = secrets.token_hex(4)
    return run_id, attempt, "%s%s-%s" % (PREFIX, run_id, attempt[:4])


def start(brev, cfg, state, a):
    locks, price, run_s = preflight(brev, cfg, state, a)
    token, is_direct = "", a.transport == "direct"
    if a.session and not is_direct:
        raise Refused("--session works only in direct mode")
    if a.gate_check and not a.session:
        raise Refused("--gate-check needs --session")
    if a.transport.startswith("hf:"):
        if a.machine_token_file:
            with open(a.machine_token_file) as f:
                token = f.read().strip()
        token = token or os.environ.get("PC_HF_MACHINE_TOKEN", "")
        if not token:
            raise Refused("need the machine's Hugging Face token: --machine-token-file or PC_HF_MACHINE_TOKEN")
    stages = []
    if is_direct:
        items = check_manifest(a.manifest, a.images_root, a.allow_missing)
        plan_file, stages = session_stages(a.manifest, a.images_root, a.session, cfg)
        max_images, biggest = 1, 0
        for stage in stages:
            stage["status"] = "not run"
            if "command" in stage:
                continue
            check_manifest(stage["manifest"], stage["images_root"], a.allow_missing)
            counts = sizing.describe(stage, cfg)
            stage["ids"] = [i["id"] for i in sizing.phase_items(stage)]
            stage["parallel"] = counts["parallel"]
            max_images, biggest = max(max_images, counts["max_images"]), max(biggest, counts["biggest_tokens"])
        # manifests written during the run are unknown now, so the plan file can ask for more room
        max_images = max(max_images, a.max_images or 0, plan_file.get("max_images") or 0)
        max_len = a.max_model_len or plan_file.get("max_model_len") or sizing.model_len(cfg, biggest)
        if max_len < biggest:
            raise Refused("a request needs about %d tokens; max model length %d is too small" % (biggest, max_len))
        if max_len > cfg["kv_tokens"]:
            raise Refused("max model length %d is more than %s holds (about %d tokens)"
                          % (max_len, cfg["instance_type"], cfg["kv_tokens"]))
        cfg = dict(cfg, max_model_len=max_len)
        say("server context %d tokens, up to %d images a request; requests at once per manifest: %s"
            % (max_len, max_images, ", ".join(str(s["parallel"]) for s in stages if "parallel" in s)))
    else:
        blob, items = build_bundle(a.manifest, a.images_root, a.allow_missing)
        max_images = max(len(i["images"]) for i in items) or 1
        if a.max_images is not None:
            if a.max_images < max_images:
                raise Refused("an item has %d images but --max-images is %d" % (max_images, a.max_images))
            max_images = a.max_images
    run_id, attempt, name = new_run(a.run_id)

    if not is_direct:
        transport = (check_private_store(a.transport, token) if a.transport.startswith("hf:")
                     else transport_for(a.transport))
        say("uploading the bundle (%.1f MB) before any machine exists" % (len(blob) / 1e6))
        upload_bundle(transport, run_id, blob)

    job = dict(cfg, run_id=run_id, attempt=attempt, transport=a.transport, max_images=max_images,
               job_limit_s=max(run_s - cfg["boot_allowance_s"], run_s / 2),
               hf_endpoint=os.environ.get("PC_HF_ENDPOINT", ""))
    record = {"name": name, "run_id": run_id, "attempt": attempt, "price": price, "max_spend": a.max_spend,
              "max_runtime_s": run_s, "transport": a.transport, "ids": [i["id"] for i in items],
              "gate_check": a.gate_check, "stages": stages, "max_images": max_images}
    code = launch(brev, cfg, state, record, job, token, a.no_reaper)
    if code is not None:
        return code
    if a.no_watch:
        say("NOT WATCHING. Run `watch` now.")
        return EXIT_OK
    return watch(brev, cfg, state, locks[1])


def live(brev, cfg, state, a):
    """Rent the machine like start, then serve conversations on a local address until a limit or `stop`."""
    locks, price, run_s = preflight(brev, cfg, state, a)
    run_s = live_budget(cfg, price, a.max_spend, a.minutes)
    if run_s < cfg["min_runtime_s"]:
        raise Refused("--minutes must be at least %.0f: the start-up alone takes much of that"
                      % (cfg["min_runtime_s"] / 60))
    cfg = live_settings(cfg, a.max_model_len, a.max_images)
    if cfg["max_model_len"] > cfg["kv_tokens"]:
        raise Refused("max model length %d is more than %s holds (about %d tokens)"
                      % (cfg["max_model_len"], cfg["instance_type"], cfg["kv_tokens"]))
    try:
        server = proxy.Proxy(a.port, cfg["model"], cfg)  # a taken port is found before any money is spent
    except (OSError, OverflowError) as e:
        raise Refused("cannot listen on 127.0.0.1:%d: %s" % (a.port, e)) from None
    say_live(cfg)
    run_id, attempt, name = new_run(a.run_id)
    # the server's own limit on the machine comes after ours, so that it never stops serving first
    job = dict(cfg, run_id=run_id, attempt=attempt, job_limit_s=run_s + 120)
    record = {"name": name, "run_id": run_id, "attempt": attempt, "price": price, "max_spend": a.max_spend,
              "max_runtime_s": run_s, "transport": "direct", "ids": [], "gate_check": None, "stages": [],
              "max_images": cfg["max_images"], "mode": "live", "proxy_port": server.port}
    code = launch(brev, cfg, state, record, job, "", a.no_reaper)
    if code is not None:
        server.close()
        return code
    return watch(brev, cfg, state, locks[1], server)


def stop_path(state):
    return os.path.join(state.dir, "STOP")


def launch(brev, cfg, state, record, job, token, no_reaper):
    """Record the run, create the machine. None when it exists and must now be watched, else an exit code."""
    is_direct, name, run_s = record["transport"] == "direct", record["name"], record["max_runtime_s"]
    key = secrets.token_urlsafe(32)  # never printed, logged or put on a command line
    fd, script = tempfile.mkstemp(prefix="job-", suffix=".sh")  # may hold the HF token; removed below
    try:
        with os.fdopen(fd, "w") as f:
            f.write(jobgen.render_direct(job, hashlib.sha256(key.encode()).hexdigest()) if is_direct
                    else jobgen.render(job, token))
        brev.dry_run(name, cfg["instance_type"], script, cfg["disk_gb"])
        ensure_dir(state.dir)
        try:
            os.remove(stop_path(state))  # left over from an earlier run
        except FileNotFoundError:
            pass
        state.create(dict(record, type=cfg["instance_type"], phase="creating", created_at=time.time(),
                          workspace_id=None, seen=False, hb_seq=0, hb_at=None, port=cfg["port"], host=None,
                          endpoint=None, reachable_at=None, ready_at=None, gate=None,
                          max_model_len=cfg["max_model_len"]))
        if is_direct:
            write_key(state, key)
        install_signals()
        try:
            if not no_reaper:
                spawn_reaper(state)
            say("creating %s (%s), at most %.0f minutes" % (name, cfg["instance_type"], run_s / 60))
            result = brev.create(name, cfg["instance_type"], script, cfg["disk_gb"])
            found = look_up(brev, cfg, state)
            if result.code != 0:
                say("create did not clearly succeed (%s)" % result.why())
            if len(found) != 1 or (result.code != 0 and not result.timed_out):
                say("found %d matching machine(s); not creating again, cleaning up" % len(found))
                code = delete_and_record(brev, cfg, state)
                return EXIT_RUN_FAILED if code == EXIT_OK else code
            row = found[0]
            if row.get("instance_type") not in (cfg["instance_type"], "", None):
                say("wrong machine type %s; deleting" % row.get("instance_type"))
                code = delete_and_record(brev, cfg, state)
                return EXIT_RUN_FAILED if code == EXIT_OK else code
            state.update(phase="running", workspace_id=row["id"], seen=True)
            if is_direct:
                say("the address will probably be (a guess until the port is open): %s-%s.apps.run.brev.nvidia.com"
                    % (cfg["port"], row["id"].lower()))
        except BaseException as e:  # anything at all, after create may have happened
            say("start was interrupted: %s: %s. Deleting." % (type(e).__name__, e))
            return max(delete_and_record(brev, cfg, state), EXIT_RUN_FAILED)
    finally:
        os.remove(script)
    return None


def look_up(brev, cfg, state):
    """After create: find our machine in the list. Never creates anything."""
    rec = state.load()
    end = time.time() + cfg["lookup_s"]
    while True:
        try:
            found = [r for r in brev.list() if matches(r, rec)]
            if found:
                state.update(seen=True, workspace_id=found[0]["id"])
                return found
        except ListError as e:
            say("cannot list machines: %s" % e)
        if time.time() >= end:
            return []
        time.sleep(cfg["gap_s"])


def check_manifest(manifest, images_root, allow_missing):
    items = client.load_manifest(manifest)
    if not items:
        raise Refused("the manifest is empty")
    missing = [p for i in items for p in i["images"] if not os.path.isfile(os.path.join(images_root, p))]
    if missing and not allow_missing:
        raise Refused("missing image files (nothing was started): %s" % ", ".join(missing[:5]))
    return items


# ---------------------------------------------------------------- watch


def machine_check(brev, cfg, state, rec, gone, elapsed):
    """(reason to stop or None, times in a row it was missing, its list row or None)."""
    try:
        rows = [r for r in brev.list() if matches(r, rec)]
    except ListError as e:
        say("cannot list machines: %s" % e)
        return None, gone, None
    if not rows:
        if rec["seen"]:
            gone += 1
            return ("the machine is gone" if gone >= cfg["confirm_reads"] else None), gone, None
        return ("no machine was ever listed" if elapsed >= cfg["settle_s"] else None), gone, None
    state.update(seen=True, workspace_id=rows[0]["id"])
    why = None
    if len(rows) > 1:
        why = "more than one machine for this run"
    elif rows[0].get("status") == "FAILURE":
        why = "Brev reports the machine failed"
    elif rows[0].get("status") == "DELETING":
        why = "the machine is being deleted"
    return why, 0, rows[0]

def nap(state, seconds):
    """Sleep, but wake at once for the `stop` command."""
    end = time.time() + seconds
    while not os.path.exists(stop_path(state)) and time.time() < end:
        time.sleep(max(0, min(0.2, end - time.time())))


STOPPED = "stopped by the stop command"


def watch(brev, cfg, state, lock=None, server=None):
    lock = lock or controller_lock(state.dir)
    rec = state.load()
    if rec is None:
        raise Refused("no run is recorded. If a machine exists, run `delete`.")
    if rec["phase"] == "closed":
        say("this run is closed; its machine was confirmed deleted")
        return report(state)
    if rec["transport"] == "direct":
        return watch_direct(brev, cfg, state, server)
    install_signals()
    why, status, transport = None, None, None
    try:
        transport = transport_for(rec["transport"])
        base = "runs/%s/attempts/%s" % (rec["run_id"], rec["attempt"])
        polls, gone = 0, 0
        hb_at = rec["hb_at"]
        seq = rec["hb_seq"]
        while why is None:
            rec = state.load()
            now = time.time()
            if rec["phase"] == "closed":
                why = "deleted by another process"
                break
            if os.path.exists(stop_path(state)):
                why = STOPPED
                break
            try:
                status = get_json(transport, base + "/status.json")
                beat = status or get_json(transport, base + "/heartbeat.json")
                if beat and beat["seq"] > seq:
                    seq, hb_at = beat["seq"], now
                    state.update(hb_seq=seq, hb_at=now)
                    say("heartbeat: stage=%s ok=%s error=%s ($%.2f so far)" % (
                        beat.get("stage"), beat.get("n_ok"), beat.get("n_error"),
                        (now - rec["created_at"]) / 3600 * rec["price"]))
                    fetch_results(transport, state)
            except (TransportError, ValueError, KeyError, TypeError) as e:
                say("cannot read the job's status: %s" % e)
                status = None
            elapsed = now - rec["created_at"]
            if status:
                why = "job %s: %s" % (status.get("state"), status.get("reason"))
            elif elapsed >= rec["max_runtime_s"] or elapsed / 3600 * rec["price"] >= rec["max_spend"]:
                why = "time or cost limit reached"
            elif hb_at is None and elapsed >= cfg["first_beat_s"]:
                why = "the job never sent a heartbeat"
            elif hb_at is not None and now - hb_at >= cfg["stale_s"]:
                why = "heartbeat went stale"
            elif polls % cfg["list_every"] == 0:
                why, gone, _ = machine_check(brev, cfg, state, rec, gone, elapsed)
            polls += 1
            if why is None:
                nap(state, cfg["poll_s"])
    except BaseException as e:
        why = "watch interrupted: %s: %s" % (type(e).__name__, e)
    ignore_signals()
    say("stopping: %s" % why)
    state.update(outcome=why, job_state=(status or {}).get("state"))
    code = delete_and_record(brev, cfg, state)  # delete first; the results are already off the machine
    if transport is not None:
        fetch_results(transport, state)
    result = report(state)
    return code if code != EXIT_OK else result


def banner(host):
    bar = "=" * 70
    print("\n%s\nALLOW THIS HOST NOW (network settings of this session):\n\n    %s\n\n"
          "The machine is billing while this waits. It is deleted if not reachable in time.\n%s\n"
          % (bar, host, bar), flush=True)


def reopen_proxy(cfg, state, rec):
    """After a crash: the same local address if it is still free, else another."""
    try:
        return proxy.Proxy(rec["proxy_port"], cfg["model"], cfg)
    except OSError:
        server = proxy.Proxy(0, cfg["model"], cfg)
        state.update(proxy_port=server.port)
        return server


def watch_direct(brev, cfg, state, server=None):
    """Open the port, wait to reach it, wait for the server; then run the items here (or, live, serve
    requests from this computer), and delete."""
    install_signals()
    stop = threading.Event()
    why, job_state, worker, outcome = None, None, None, []
    rec = state.load()
    out = ensure_dir(os.path.join(state.dir, "out", rec["run_id"]))
    live_run, serving = rec.get("mode") == "live", False
    try:
        if live_run:
            server = server or reopen_proxy(cfg, state, rec)
            server.serve()
            say("local address: %s (answers 503 until the server is ready)" % server.url)
        with open(key_path(state)) as f:
            key = f.read()
        jobs = load_jobs(cfg, rec, out)
        edge, polls, gone, row, shown, contact = None, 0, 0, None, None, time.time()
        port_problem, wall_since = "not tried", None
        while why is None:
            rec = state.load()
            now = time.time()
            elapsed = now - rec["created_at"]
            if rec["phase"] == "closed":
                why = "deleted by another process"
                break
            if os.path.exists(stop_path(state)):
                why = STOPPED
                break
            if elapsed >= rec["max_runtime_s"] or elapsed / 3600 * rec["price"] >= rec["max_spend"]:
                why = "time or cost limit reached"
                break
            if polls % cfg["list_every"] == 0 or row is None:
                why, gone, found = machine_check(brev, cfg, state, rec, gone, elapsed)
                row = found or row
                if why:
                    break
            polls += 1
            text = None
            if rec["endpoint"] is None:
                if row is not None and row.get("status") in ("RUNNING", "", None):
                    try:
                        endpoint = (brev.http_endpoint(row["id"], rec["port"])
                                    or brev.open_http_port(row["id"], rec["port"]))
                    except BrevError as e:
                        port_problem = str(e)
                        text = "the port is not open yet: %s" % port_problem[:300]
                    else:
                        host = direct.check_endpoint(endpoint, row["id"], cfg["host_suffixes"])
                        rec = state.update(endpoint=endpoint, host=host, port_at=time.time())
                        with open(os.path.join(state.dir, "ALLOW_HOST"), "w") as f:
                            f.write(host + "\n")
                        banner(host)
                if rec["endpoint"] is None and time.time() - rec["created_at"] >= cfg["port_limit_s"]:
                    why = "the port could not be opened: %s" % port_problem
            else:
                if edge is None:
                    edge = direct.Edge(rec["endpoint"], key, cfg["status_timeout_s"])
                    contact = now
                kind, data = edge.request("/status")
                if kind == direct.OK:
                    if data.get("run_id") != rec["run_id"]:
                        why = "the address answers for another run"
                        break
                    wall_since = None
                    if rec["reachable_at"] is None:
                        say("reachable")
                        rec = state.update(reachable_at=now)
                    with open(os.path.join(out, "log.txt"), "w") as f:
                        f.write(data.get("log", ""))
                    text = "stage=%s ($%.2f so far)" % (data["stage"], elapsed / 3600 * rec["price"])
                    if data["stage"] == "failed" or data.get("reason"):
                        why = "job failed: %s" % data.get("reason")
                        say("end of the machine's log:\n%s" % data.get("log", "")[-2000:])
                    elif data["ready"] and live_run:
                        if not serving:
                            serving = True
                            server.open(edge)
                            rec = state.update(ready_at=rec["ready_at"] or now)
                            say("READY: %s (any API key)" % server.url)
                    elif data["ready"] and worker is None:
                        rec = state.update(ready_at=now)
                        worker = start_client(edge, cfg, state, jobs, stop, outcome)
                else:
                    text = "%s: %s" % (kind, str(data)[:200])
                    if kind == direct.WRONG_KEY:
                        why = "the machine rejected this run's key"
                    elif kind in (direct.AUTH_WALL, direct.HTTP_FORBIDDEN):
                        wall_since = wall_since or now
                        if now - wall_since >= cfg["auth_wall_limit_s"]:
                            why = "%s: %s" % (kind, str(data)[:200])
                    if why is None and rec["reachable_at"] is None and now - rec["port_at"] >= cfg["allow_limit_s"]:
                        why = "address %s not reachable in time (%s)" % (rec["host"], kind)
                if rec["reachable_at"] is not None:
                    contact = max(contact, edge.last_ok or 0)
                    if why is None and now - contact >= cfg["lost_s"]:
                        why = "lost contact with the machine (%s)" % text
                    elif (why is None and worker is None and not serving
                            and now - rec["reachable_at"] >= cfg["ready_limit_s"]):
                        why = "the server was not ready in time"
            if worker is not None and not worker.is_alive() and why is None:
                job_state = outcome[0] if outcome else "failed"
                why = "job %s" % job_state
            if text:
                short = text.split(" ($")[0]
                if short != shown:
                    say(text)
                    shown = short
            if why is None:
                nap(state, cfg["poll_s"] if worker is None and not serving else min(cfg["poll_s"], 5))
    except BaseException as e:
        why = "watch interrupted: %s: %s" % (type(e).__name__, e)
    ignore_signals()
    stop.set()
    if live_run:
        rec = state.load()
        # ending at the limit or on request, after it served, is how a live run succeeds
        if rec["ready_at"] and why in (STOPPED, "time or cost limit reached"):
            job_state = "done"
        if server is not None:
            server.close()
            state.update(answered=server.answered, failed=server.failed)
    say("stopping: %s" % why)
    state.update(outcome=why, job_state=job_state)
    code = delete_and_record(brev, cfg, state)
    if worker is not None:
        worker.join(10)
    result = report(state)
    return code if code != EXIT_OK else result


def manifest_stages(rec):
    return [s for s in rec.get("stages") or [] if "manifest" in s]


def load_jobs(cfg, rec, out):
    """The stages in order; manifest stages get their items, raw results file and request settings."""
    jobs = []
    for stage in rec["stages"]:
        if "command" in stage:
            jobs.append(dict(stage))
            continue
        items = sizing.phase_items(stage)
        if [i["id"] for i in items] != stage["ids"]:
            raise Refused("%s changed since start" % stage["manifest"])
        jobs.append(dict(stage, items=items, raw=os.path.join(out, stage["name"] + "raw.jsonl"),
                         args=direct.client_args(cfg, stage["manifest"], stage["images_root"])))
    return jobs


def merge_results(state, out):
    for stage in manifest_stages(state.load()):
        direct.merge(os.path.join(out, stage["name"] + "raw.jsonl"),
                     os.path.join(out, stage["name"] + "results.jsonl"), stage["ids"])


def check_gate(cfg, rec, job):
    """(passed, why). Every first-manifest item must be ok; --gate-check may add its own test."""
    merged = job["raw"] + ".gate"
    direct.merge(job["raw"], merged, job["ids"])
    records = client.read_results(merged)
    bad = [r["id"] for r in records if r["status"] != "ok"]
    if bad:
        return False, "%d of %d items are not ok (%s)" % (len(bad), len(records), ", ".join(bad[:5]))
    if rec.get("gate_check"):
        try:
            p = subprocess.run(shlex.split(rec["gate_check"]) + [merged], stdin=subprocess.DEVNULL,
                               timeout=cfg["gate_limit_s"])
        except (OSError, ValueError, subprocess.TimeoutExpired) as e:
            return False, "the gate check could not finish: %s" % type(e).__name__
        if p.returncode != 0:
            return False, "the gate check exited %d" % p.returncode
    return True, "ok"


class CommandFailed(Exception):
    pass


def fill(word, out, target, rec):
    """{results}, {out} and {results:MANIFESTNAME} in a command word."""
    def swap(match):
        if match.group(1) == "out":
            return target
        if not match.group(2):
            return out
        for stage in manifest_stages(rec):
            if os.path.splitext(os.path.basename(stage["manifest"]))[0] == match.group(2):
                return os.path.join(out, stage["name"] + "results.jsonl")
        raise CommandFailed("no earlier manifest is called %s" % match.group(2))
    return re.sub(r"\{(out|results)(?::([^}]+))?\}", swap, word)


def mtimes(stages):
    return {s["manifest"]: os.stat(s["manifest"]).st_mtime_ns for s in stages if os.path.exists(s["manifest"])}


def run_command(cfg, state, job, out, stop):
    """Run the session plan's local command and check what it wrote. Returns the new manifest stages.

    With "then" in the stage, those manifests must be written by the command. Without it, the command
    must write {out}/queue.json.
    """
    write_summary(state, out)
    target = tempfile.mkdtemp(prefix=job["name"] + "out-", dir=out)
    rec = state.load()
    first = manifest_stages(rec)[0]
    argv = [fill(word, out, target, rec) for word in job["command"]]
    before = mtimes(sizing.then_stages(job, first["images_root"]))
    env = {k: v for k, v in os.environ.items() if not k.startswith(("BREV_", "HF_", "PC_HF"))}
    end = time.time() + job["time_limit_s"]
    with open(os.path.join(target, "command.log"), "w") as log:
        try:
            env.update(PC_RESULTS_DIR=out, PC_OUT_DIR=target)
            p = subprocess.Popen(argv, cwd=job["cwd"], env=env, stdout=log, stderr=log,
                                 stdin=subprocess.DEVNULL, start_new_session=True)
        except OSError as e:
            raise CommandFailed("it could not be started: %s" % e) from None
        while p.poll() is None and time.time() < end and not stop.is_set():
            time.sleep(0.1)
        if p.poll() is None:
            os.killpg(p.pid, signal.SIGKILL)  # our own child and its children
            p.wait()
            raise CommandFailed("stopped with the run" if stop.is_set() else
                                "it ran longer than %d seconds" % job["time_limit_s"])
    if p.returncode != 0:
        raise CommandFailed("it exited %d (see %s)" % (p.returncode, os.path.join(target, "command.log")))
    try:
        if job.get("then"):
            written = sizing.then_stages(job, first["images_root"])
            after = mtimes(written)
            stale = [s["manifest"] for s in written if after.get(s["manifest"]) in (None, before.get(s["manifest"]))]
            if stale:
                raise ValueError("it did not write %s" % ", ".join(stale))
        else:
            written = sizing.load_written(target, first["images_root"])
        for n, stage in enumerate(written):
            check_manifest(stage["manifest"], stage["images_root"], False)
            counts = sizing.describe(stage, cfg)
            if counts["max_images"] > rec["max_images"]:
                raise ValueError("%d images in a request; the server allows %d"
                                 % (counts["max_images"], rec["max_images"]))
            if counts["biggest_tokens"] > rec["max_model_len"]:
                raise ValueError("a request needs about %d tokens; the server context is %d"
                                 % (counts["biggest_tokens"], rec["max_model_len"]))
            number = len(rec["stages"]) + n
            stage.update(id=number, name=stage_name(number, stage), status="not run",
                         ids=[i["id"] for i in sizing.phase_items(stage)], parallel=counts["parallel"])
    except (Refused, OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        raise CommandFailed("what it wrote is not valid: %s" % e) from None
    return written


def room_for(rec, first, job, pending, measured=None):
    """(fits, minutes needed, minutes left). Uses the wall time per image of the last large manifest,
    else the time per image measured on the first manifest."""
    left = rec["created_at"] + rec["max_runtime_s"] - time.time()
    if job.get("minutes"):
        need = job["minutes"] * 60
    elif measured:
        need = measured * sum(max(1, len(i["images"])) for i in pending) * 1.2
    else:
        ok = {r["id"]: r["latency_s"] for r in client.read_results(first["raw"]) if r.get("status") == "ok"}
        images = sum(max(1, len(i["images"])) for i in first["items"] if i["id"] in ok)
        per_image = sum(ok.values()) / images if images else float("inf")
        need = per_image * sum(max(1, len(i["images"])) for i in pending) / min(job["parallel"], len(pending)) * 1.5
    return need <= left, need / 60, left / 60


def start_client(edge, cfg, state, jobs, stop, outcome):
    """Smoke test, the first manifest (the gate), then the stages. A thread, so it dies with this process."""
    out = os.path.dirname(jobs[0]["raw"])

    def ok_ids(job):
        return {r["id"] for r in client.read_results(job["raw"]) if r.get("status") == "ok"}

    def mark(job, status):
        stages = state.load()["stages"]
        next(s for s in stages if s["id"] == job["id"])["status"] = status
        state.update(stages=stages)
        merge_results(state, out)

    def phase(job, items):
        limits = dict(cfg, concurrency=job["parallel"])
        return direct.run_items(edge, job["args"], items, job["raw"], limits, stop, say,
                                "" if job["id"] == 0 else "%d/" % job["id"])

    def work():
        first = jobs[0]
        smoke = [i for i in first["items"] if i["id"] not in ok_ids(first) and i["images"] and all(
            os.path.isfile(os.path.join(first["args"].images_root, p)) for p in i["images"])][:cfg["smoke_n"]]
        say("smoke test: %d items" % len(smoke))
        result = phase(first, smoke)
        if result == "done" and not all(i["id"] in ok_ids(first) for i in smoke):
            return "smoke test failed"
        if result != "done":
            return result
        say("smoke test passed; running the rest")
        result = phase(first, first["items"])
        mark(first, result)
        if result != "done" or len(jobs) == 1:
            return result
        rec = state.load()
        passed, reason = (True, "ok") if rec.get("gate") == "passed" else check_gate(cfg, rec, first)
        state.update(gate="passed" if passed else "failed: " + reason)
        if not passed:
            say("GATE FAILED: %s. Nothing else is run." % reason)
            return "gate failed"
        say("gate passed")
        complete, aborts, todo = True, 0, list(jobs[1:])
        measured = None  # wall seconds per image, from a manifest large enough to keep the server busy
        while todo:
            job = todo.pop(0)
            if stop.is_set():
                return "stopped"
            if "command" in job:
                if job["status"] == "done":  # already ran before a restart; its stages are in the record
                    continue
                say("running the local command (at most %d s)" % job["time_limit_s"])
                try:
                    written = run_command(cfg, state, job, out, stop)
                except CommandFailed as e:
                    mark(job, "failed: %s" % e)
                    return "local command failed: %s" % e
                stages = state.load()["stages"]
                at = next(n for n, s in enumerate(stages) if s["id"] == job["id"])
                stages[at]["status"] = "done"
                stages[at + 1:at + 1] = written
                state.update(stages=stages)  # one write: a restart sees both or neither
                new = load_jobs(cfg, state.load(), out)
                ids = {s["id"] for s in written}
                todo[0:0] = [j for j in new if j["id"] in ids]
                say("the command wrote %d manifest(s)" % len(written))
                continue
            pending = [i for i in job["items"] if i["id"] not in ok_ids(job)]
            label = os.path.basename(job["manifest"])
            if pending:
                fits, need, left = room_for(state.load(), first, job, pending, measured)
                say("%s: %d requests, about %.1f minutes needed, %.1f left" % (label, len(pending), need, left))
                if not fits:
                    say("%s NOT RUN: not enough time or money left" % label)
                    mark(job, "not run: not enough time or money left")
                    complete = False
                    continue
            began = time.time()
            result = phase(job, job["items"])
            if result == "done" and len(pending) >= 2 * job["parallel"]:
                measured = (time.time() - began) / sum(max(1, len(i["images"])) for i in pending)
            mark(job, result)
            if result == "stopped":
                return result
            aborts = aborts + 1 if result == "aborted" else 0
            complete = complete and result == "done"
            if aborts >= 2:
                return "aborted: two manifests in a row only failed"
        return "done" if complete else "incomplete"

    def run():
        try:
            outcome.append(work())
        except Exception as e:
            outcome.append("client crashed: %s: %s" % (type(e).__name__, e))
    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    return worker


def write_summary(state, out):
    """summary.json: every manifest stage, its results file and counts. Read this to find results."""
    merge_results(state, out)
    rec = state.load()
    rows = []
    for stage in manifest_stages(rec):
        path = os.path.join(out, stage["name"] + "results.jsonl")
        records = client.read_results(path)
        counts = {k: sum(1 for r in records if r["status"] == k) for k in ("ok", "error", "not_run")}
        rows.append(dict(counts, results=path, manifest=stage["manifest"], images_root=stage["images_root"],
                         repeat=stage["repeat"], status=stage["status"], requests=len(stage["ids"])))
    data = {"outcome": rec.get("outcome"), "gate": rec.get("gate"), "manifests": rows,
            "commands": [{"command": s["command"], "status": s["status"]}
                         for s in rec["stages"] if "command" in s]}
    with open(os.path.join(out, "summary.json.tmp"), "w") as f:
        json.dump(data, f, indent=1)
    os.replace(os.path.join(out, "summary.json.tmp"), os.path.join(out, "summary.json"))
    return data


def money_used(rec):
    """From the run's age and the price at start; Brev's bill may differ a little."""
    seconds = max(0, (rec.get("deleted_at") or time.time()) - rec["created_at"])
    return "money used: about $%.2f of at most $%.2f (%.0f minutes at $%.3f an hour)" % (
        seconds / 3600 * rec["price"], rec["max_spend"], seconds / 60, rec["price"])


def stop(brev, cfg, state):
    """End the run early and delete its machine."""
    rec = state.load()
    if rec is None:
        say("no run is recorded; nothing to stop. If a machine exists, run `delete`.")
        return EXIT_OK
    if rec["phase"] == "closed":
        say("this run is already closed; %s" % money_used(rec))
        return EXIT_OK
    with open(stop_path(state), "w") as f:
        f.write("stop\n")
    end = time.time() + cfg["delete_timeout_s"]
    say("asked the run to stop")
    while True:
        rec = state.load()
        if rec["phase"] == "closed":
            say("the machine is gone; %s" % money_used(rec))
            return EXIT_OK
        try:
            lock = controller_lock(state.dir)
        except Refused:
            if time.time() < end and not os.path.exists(os.path.join(state.dir, "NOT_DELETED")):
                time.sleep(0.2)
                continue
            say("the running process did not finish; deleting from here")
        else:
            lock.close()
            say("no process is watching the run; deleting from here")
        return delete_and_record(brev, cfg, state)


def report(state):
    rec = state.load()
    out = ensure_dir(os.path.join(state.dir, "out", rec["run_id"]))
    complete = True
    if rec.get("mode") == "live":
        say("live session: %d requests answered, %d failed; %s" % (
            rec.get("answered", 0), rec.get("failed", 0), money_used(rec)))
    elif rec.get("stages"):
        for row in write_summary(state, out)["manifests"]:
            complete = complete and row["ok"] == row["requests"]
            say("%s: %d ok, %d errors, %d not run of %d%s; results in %s" % (
                os.path.basename(row["manifest"]), row["ok"], row["error"], row["not_run"], row["requests"],
                "" if row["status"] == "done" else " (%s)" % row["status"], row["results"]))
    else:  # file-store transport
        path = os.path.join(out, "results.jsonl")
        records = client.read_results(path) if os.path.exists(path) else []
        n_ok = sum(1 for r in records if r["status"] == "ok")
        complete = n_ok == len(rec["ids"])
        say("%d of %d items ok; results in %s" % (n_ok, len(rec["ids"]), path))
    say("outcome: %s" % rec.get("outcome"))
    return EXIT_OK if rec.get("job_state") == "done" and complete else EXIT_RUN_FAILED


def reaper(brev, cfg, state):
    rec = state.load()
    if rec is None:
        return EXIT_OK
    when = rec["created_at"] + rec["max_runtime_s"] + cfg["reaper_grace_s"]
    say("reaper waiting until the time limit")
    while time.time() < when and not os.path.exists(os.path.join(state.dir, "NOT_DELETED")):
        now = state.load()
        if now is None or now["phase"] == "closed" or now["name"] != rec["name"]:
            return EXIT_OK
        time.sleep(min(cfg["poll_s"], max(0.05, when - time.time())))
    give_up = time.time() + cfg["reaper_give_up_s"]
    while True:
        now = state.load()
        if now is None or now["phase"] == "closed" or now["name"] != rec["name"]:
            return EXIT_OK
        say("reaper: deleting (time limit, or an earlier delete failed)")
        code = delete_and_record(brev, cfg, state)
        if code != EXIT_NOT_DELETED or time.time() >= give_up:
            return code
        time.sleep(cfg["reaper_retry_s"])


def status(brev, state):
    rec = state.load()
    if rec:
        rec = {k: v for k, v in rec.items() if k != "ids"}
        rec["stages"] = [{k: v for k, v in x.items() if k != "ids"} for x in rec.get("stages") or []]
    print(json.dumps(rec or {"run": None}, indent=1))
    full = state.load()
    if full:
        print(money_used(full))
        if full.get("mode") == "live" and full["phase"] != "closed":
            print("live address: http://127.0.0.1:%d/v1 (%s)" % (
                full["proxy_port"], "ready" if full.get("ready_at") else "not ready yet"))
    try:
        rows = brev.list()
    except BrevError as e:
        print("machines: UNKNOWN (%s)" % e)
        return EXIT_RUN_FAILED
    print("machines: %s" % (", ".join("%s [%s]" % (r["name"], r.get("status")) for r in rows) or "none"))
    return EXIT_OK


def archive(brev, state):
    lock = controller_lock(state.dir)  # noqa: F841 (held until return)
    rec = state.load()
    if rec is None:
        say("nothing to archive")
        return EXIT_OK
    if rec["phase"] != "closed":
        raise Refused("the machine is not confirmed deleted yet; run `delete` first")
    rows = brev.list()
    if any(matches(r, rec) for r in rows):
        raise Refused("that machine is listed again; run `delete`")
    os.replace(state.path, os.path.join(state.dir, "state-%s-%s.json" % (rec["run_id"], rec["attempt"])))
    say("archived. To resume unfinished items, start again with --run-id %s" % rec["run_id"])
    return EXIT_OK


def make_brev(cfg):
    return Brev(os.environ.get("PC_BREV_BIN") or "brev", os.environ.get("PC_BREV_HOME"),
                cfg["call_timeout_s"], cfg["create_timeout_s"])
