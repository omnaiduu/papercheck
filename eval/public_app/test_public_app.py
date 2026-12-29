"""Free test of the whole path: request lists, the runner's own client, session plan and gateway, a stand-in for the model
server that knows the printed values, and the scoring. No machine, no model, nothing outside this computer.

    PUBLIC_WORK=WORK_DIR python3 -m pytest test_public_app.py -q      # WORK_DIR as made by prepare.py"""
import collections, hashlib, json, os, pathlib, re, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "runner"))
from pc import client, controller, direct, gateway, sizing  # noqa: E402

SELECTION, TRUTH = (json.loads((HERE / f).read_text()) for f in ("selection.json", "truth.json"))
SETS = {s["id"]: s for s in [SELECTION["gate"]] + SELECTION["sets"]}
KEY = "test-key"
KNOWN_STYLE_LIMIT = {"wrong_passes": 0, "false_alarms": 0, "not_sure": 8, "right": 22}


def node(*args, ok=True):
    p = subprocess.run(["node", str(HERE / "eval.mjs"), *map(str, args)], capture_output=True, text=True)
    assert not ok or p.returncode == 0, p.stdout + p.stderr
    return p.stdout + p.stderr


@pytest.fixture(scope="module")
def work(tmp_path_factory):
    """A copy of the work folder with links to the pages, so that a test never writes into a prepared run."""
    real = os.environ.get("PUBLIC_WORK")
    if not real:
        pytest.fail("set PUBLIC_WORK to the folder made by prepare.py")
    new = tmp_path_factory.mktemp("work")
    (new / "pages").symlink_to(pathlib.Path(real).resolve() / "pages")
    node("build", new)
    return new


class Reader:
    """Answers like a model that reads perfectly. `faults` changes single answers: {(set, what): function or "500"}."""

    def __init__(self, pages, faults=None, exact=False):
        self.exact = exact
        self.names = {hashlib.sha256(p.read_bytes()).hexdigest(): p.name for p in pages.iterdir()}
        self.faults, self.seen, self.lock = faults or {}, collections.Counter(), threading.Lock()

    def answer(self, body):
        import base64
        content = body["messages"][0]["content"]
        assert [c["type"] for c in content] == ["image_url"] * (len(content) - 1) + ["text"]
        assert body["temperature"] == 0 and body["chat_template_kwargs"] == {"enable_thinking": False}
        names = [self.names[hashlib.sha256(base64.b64decode(c["image_url"]["url"].split(",", 1)[1])).hexdigest()]
                 for c in content[:-1]]
        prompt, schema = content[-1]["text"], body["response_format"]["json_schema"]["schema"]
        if not names:
            set_id, what, out = self.match(prompt)
        else:
            set_id, paper, _ = names[0].split("-")
            what = "alone" if "verdict" in schema["properties"] else paper
            out = {"checks": "", "verdict": SETS[set_id]["expected"]} if what == "alone" else self.read(set_id, schema)
        with self.lock:
            self.seen[set_id, what] += 1
        fault = self.faults.get((set_id, what))
        if fault == "500":
            return None
        return fault(out) if fault else out

    def read(self, set_id, schema):
        cell = lambda v: {"status": "found", "value": v if isinstance(v, str) else f"{v:,}"}
        parts, truth = schema["properties"], TRUTH[set_id]
        if self.exact and "printed" in truth:   # the characters on the receipt, such as 26.250
            total, *amounts = truth["printed"]
            rows = [dict(r, amount=a) for r, a in zip(truth["tables"]["receipt.items"], amounts)]
            truth = {"cells": {"receipt.total": total}, "tables": {"receipt.items": rows}}
        return {"fields": {n: cell(truth["cells"][n]) for n in parts["fields"]["properties"]},
                "tables": {n: {"rows": [{c: cell(row[c]) for c in t["properties"]["rows"]["items"]["properties"]}
                                     for row in truth["tables"][n]], "doubt": "", "status": "found"}
                           for n, t in parts["tables"]["properties"].items()}}

    def match(self, prompt):
        a, b = ([re.sub(r"^\d+\. ", "", l) for l in part.strip().split("\n")]
                for part in prompt.split("List A:\n")[1].split("\n\nList B:\n"))
        for set_id, t in TRUTH.items():
            for name, pairs in t.get("matches", {}).items():
                if [r["item"] for r in t["tables"]["bill.items"]] == a and [r["item"] for r in t["tables"][name]] == b:
                    return set_id, "match", {"matches": [{"from": i + 1, "to": [n + 1 for n in to], "sure": True}
                                                         for i, to in enumerate(pairs)]}
        raise AssertionError("names that are on no paper: %s %s" % (a, b))


def serve(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return "http://127.0.0.1:%d" % server.server_address[1]


def model_server(reader):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            out = reader.answer(body)
            text = out if isinstance(out, str) else json.dumps(out)
            data = json.dumps({"choices": [{"message": {"content": text}, "finish_reason": "stop"}], "usage": {}}).encode()
            self.send_response(500 if out is None else 200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def run_session(work, tmp, reader, monkeypatch):
    """The part of `runner.py start` that comes after the machine is ready, with the real functions."""
    monkeypatch.setenv("PC_REQUEST_RETRIES", "1")
    monkeypatch.setenv("PC_CLIENT_POLL_S", "0.05")
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        monkeypatch.delenv(name, raising=False)
    cfg = controller.settings("massedcompute_L40S")
    run = work / "run"
    plan, stages = controller.session_stages(str(run / "gate.jsonl"), str(work / "pages"), str(run / "session.json"), cfg)
    biggest = 0
    for s in stages:
        s["status"] = "not run"
        if "manifest" in s:
            controller.check_manifest(s["manifest"], s["images_root"], False)
            counts = sizing.describe(s, cfg)
            biggest = max(biggest, counts["biggest_tokens"])
            s.update(ids=[i["id"] for i in sizing.phase_items(s)], parallel=counts["parallel"])
    rec = {"run_id": "test", "stages": stages, "created_at": time.time(), "max_runtime_s": 3600, "gate": None,
           "max_images": plan["max_images"], "max_model_len": sizing.model_len(cfg, biggest)}
    assert rec["max_model_len"] == 16384, "the server would need a larger context than planned"
    state = controller.State(str(tmp / "state"))
    state.create(rec)
    out = tmp / "state" / "out" / "test"
    out.mkdir(parents=True)
    (tmp / "stage").write_text("serving")
    model = model_server(reader)
    port = serve(model).rsplit(":", 1)[1]
    gate = gateway.make_server(gateway.Gateway({
        "PC_KEY_SHA256": hashlib.sha256(KEY.encode()).hexdigest(), "PC_RUN_ID": "test", "PC_WORK": str(tmp),
        "PC_MODEL": cfg["model"], "PC_VLLM_PORT": port, "PC_REQUEST_TIMEOUT": "30", "PC_CONCURRENCY": "16"}), 0)
    edge, outcome = direct.Edge(serve(gate), KEY), []
    try:
        controller.start_client(edge, cfg, state, controller.load_jobs(cfg, state.load(), str(out)), threading.Event(),
                                outcome).join(300)
    finally:
        model.shutdown(); gate.shutdown()
    return outcome[0] if outcome else "still running", out


def report(work, out):
    text = node("score", work, out)
    return json.loads((out / "report.json").read_text()), text


def marks(result):
    return {k: result[k]["k"] for k in ("wrong_passes", "false_alarms", "not_sure", "right")}


def test_the_answers_give_the_expected_verdicts():
    assert "81 of 81" in node("truth")


def test_selection_is_what_the_plan_says():
    kinds = collections.Counter((s["workflow"], s["expected"]) for s in SELECTION["sets"])
    assert kinds == {("orders", "problem"): 30, ("orders", "pass"): 20, ("receipts", "pass"): 15, ("receipts", "problem"): 15}
    pages = json.loads((HERE / "pages.json").read_text())["pages"]
    assert len(pages) == 183 and len(set(pages.values())) == 183


def test_perfect_reader(work, tmp_path, monkeypatch):
    reader = Reader(work / "pages")
    outcome, out = run_session(work, tmp_path, reader, monkeypatch)
    assert outcome == "done"
    assert max(reader.seen.values()) <= 2 and sum(v for (_, w), v in reader.seen.items() if w != "match") == 263
    r, text = report(work, out)
    assert r["complete"] and not r["failed"]
    for name, n in (("orders", 50), ("receipts", 30)):
        for method in ("app", "alone"):
            assert marks(r["results"][name][method]) == {"wrong_passes": 0, "false_alarms": 0, "not_sure": 0, "right": n}
        assert r["results"][name]["right_values"]["share"] == 1 and r["results"][name]["extra_rows"] == 0
        assert not r["results"][name]["caught_for_another_reason"] and all(r["results"][name]["reached"].values())
    assert not [s for s in r["sets"] if s["wrong_matches"]]
    assert "Incomplete" not in text


def test_what_the_printed_number_style_does(work, tmp_path, monkeypatch):
    """Even a perfect reader leaves the app unsure where nothing on the receipt shows what "26.250" means."""
    _, out = run_session(work, tmp_path, Reader(work / "pages", exact=True), monkeypatch)
    r, _ = report(work, out)
    assert marks(r["results"]["orders"]["app"])["right"] == 50
    found = marks(r["results"]["receipts"]["app"])
    print(found, [s["id"] + " " + str(s["reason"]) for s in r["sets"] if s["app"] != s["expected"]])
    assert found == KNOWN_STYLE_LIMIT
    receipts = r["results"]["receipts"]
    assert receipts["right_values"]["share"] == 1 and receipts["read_right_but_unclear_to_the_app"] > 0
    assert receipts["wrong_values"] == receipts["values_not_read"] == 0


def change(path, value):
    def apply(out):
        *way, last = path
        at = out
        for p in way:
            at = at[p]
        at[last] = value
        return out
    return apply


def test_mistakes_are_counted(work, tmp_path, monkeypatch):
    of = lambda scenario: [s["id"] for s in SELECTION["sets"] if s["scenario"] == scenario]
    short, good, price, receipts = of("short_shipment_overbilled"), of("exact_match"), of("unit_price_hike"), of("items add up")
    t = TRUTH[short[0]]["tables"]
    row = next(i for i, (b, n) in enumerate(zip(t["bill.items"], t["note.items"])) if b["qty"] > n["accepted"])
    faults = {
        # the short delivery is read as complete: a wrong pass, one wrong value
        (short[0], "note"): change(("tables", "note.items", "rows", row, "accepted", "value"), str(t["bill.items"][row]["qty"])),
        # a price is read too high on the bill of a good set: a false alarm
        (good[0], "bill"): change(("tables", "bill.items", "rows", 0, "price", "value"), "99,999.00"),
        # not JSON, twice: the page is unreadable for the app
        (good[1], "order"): lambda out: "{not json",
        # a covered row: nothing may pass
        (good[2], "note"): change(("tables", "note.items", "status"), "unreadable"),
        # the server fails: the run goes to a person
        (price[0], "bill"): "500",
        # the model alone lets a bad set through
        (price[1], "alone"): change(("verdict",), "pass"),
        # one more row on a receipt
        (receipts[0], "receipt"): lambda out: (out["tables"]["receipt.items"]["rows"].append(
            {"item": {"status": "found", "value": "Extra"}, "amount": {"status": "found", "value": "5,000"}}), out)[1],
        # a free extra that the answers leave out is no mistake
        (receipts[1], "receipt"): lambda out: (out["tables"]["receipt.items"]["rows"].append(
            {"item": {"status": "found", "value": "Less ice"}, "amount": {"status": "found", "value": "0"}}), out)[1],
    }
    reader = Reader(work / "pages", faults)
    outcome, out = run_session(work, tmp_path, reader, monkeypatch)
    assert outcome == "done"
    assert reader.seen[good[1], "order"] == 2, "a bad answer is asked for twice, as in the app"
    r, _ = report(work, out)
    app = {s["id"]: s for s in r["sets"]}
    assert app[short[0]]["app"] == "pass" and app[good[0]]["app"] == "problem"
    assert [app[i]["app"] for i in (good[1], good[2], price[0])] == ["not_sure"] * 3
    assert marks(r["results"]["orders"]["app"]) == {"wrong_passes": 1, "false_alarms": 1, "not_sure": 3, "right": 45}
    assert marks(r["results"]["orders"]["alone"]) == {"wrong_passes": 1, "false_alarms": 0, "not_sure": 0, "right": 49}
    assert marks(r["results"]["receipts"]["app"]) == {"wrong_passes": 0, "false_alarms": 1, "not_sure": 0, "right": 29}
    assert r["results"]["orders"]["wrong_values"] == 2 and r["results"]["receipts"]["extra_rows"] == 1
    assert r["failed"] == [f"{price[0]} app"] and r["complete"]


def test_a_missing_answer_makes_the_report_incomplete(work, tmp_path):
    r, text = report(work, tmp_path)
    assert not r["complete"] and "Do not report a score" in text


def test_a_changed_page_is_refused(work, tmp_path):
    (tmp_path / "pages").mkdir()
    for p in (work / "pages").iterdir():
        (tmp_path / "pages" / p.name).symlink_to(p.resolve())
    first = next((tmp_path / "pages").iterdir())
    first.unlink(); first.write_bytes(b"other")
    assert "pages differ" in node("build", tmp_path, ok=False)
