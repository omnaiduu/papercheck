import json
import os
import shutil
import subprocess
import sys

import pytest
from conftest import DATA, dump

from pc_eval import build as B, choose as C, fake, inputs, prompts as P, schemas as S

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_manifest_has_only_runner_fields(built, stages):
    for manifest, keys in stages.values():
        assert [m["id"] for m in manifest] == [k["id"] for k in keys]
        assert len({m["id"] for m in manifest}) == len(manifest)
        for m, k in zip(manifest, keys):
            want = {"id", "images", "prompt", "max_tokens"} | (set() if k["req"] == "translate" else {"schema"})
            want |= {"logprobs"} if k["req"] in B.LOGPROB_REQS else set()
            assert set(m) == want
            for rel in m["images"]:
                assert os.path.isfile(os.path.join(built, rel))


def test_runner_client_accepts_the_manifests(built):
    sys.path.insert(0, os.path.join(KIT, "..", "runner"))
    client = pytest.importorskip("pc.client")
    for name in ("practice", "test"):
        assert client.load_manifest(os.path.join(built, "manifest_%s.jsonl" % name))


def test_practice_and_test_never_mix(stages):
    pm, pk = stages["practice"]
    tm, tk = stages["test"]
    assert all(k["split"] == "practice" for k in pk) and all(k["split"] == "test" for k in tk)
    assert not {(k["dataset"], k["case_id"]) for k in pk} & {(k["dataset"], k["case_id"]) for k in tk}
    images = lambda m: {i for x in m for i in x["images"]}
    assert not images(pm) & images(tm)
    assert not any(k["case_id"].startswith("B") for k in pk if k["dataset"] == "own")
    assert not any(k["case_id"].startswith("A") for k in tk if k["dataset"] == "own")


def test_practice_holds_only_families_with_variants(stages):
    keys = stages["practice"][1]
    assert {k["req"] for k in keys} == {"read", "ask", "classify", "judgment", "match", "vague"}
    for family, variants in P.VARIANTS.items():
        assert len(variants) == (6 if family == "extract" else 5) and set(variants) >= {"P0", "combined"}
        assert {k["variant"] for k in keys if P.FAMILY.get(k["req"]) == family} == set(variants)


def test_default_plan_is_under_the_cap_and_keeps_groups(stages, cases):
    keys = stages["practice"][1] + stages["test"][1]
    assert len(keys) <= B.CAPS["requests"] and sum(k["images_n"] for k in keys) <= B.CAPS["images"]
    test = stages["test"][1]
    sets = [k for k in test if k["req"] == "full" and k["arm"] == "image"]
    assert len(sets) == 100 and sum(k["truth"]["verdict"] == "problem" for k in sets) == 60
    assert 45 <= sum(k["mode"] == "clean" for k in sets) <= 55                     # one version each, half and half
    assert len({k["case_id"] for k in sets}) == 100
    other = [k for k in test if k["req"] == "full" and k["arm"] == "other_version"]
    assert len(other) == 30 and not {(k["case_id"], k["mode"]) for k in other} & {(k["case_id"], k["mode"]) for k in sets}
    assert not [k for k in test if k["dataset"] == "tern"]
    assert len({k["case_id"] for k in test if k["dataset"] == "cord"}) == 20
    assert len({k["case_id"] for k in test if k["dataset"] == "proof"}) == 30
    assert len({k["case_id"] for k in test if k["dataset"] == "tricks"}) == 60
    blocks = {c["case_id"] for c in cases if c["dataset"] == "tricks" and c["split"] == "test"
              and c["truth"]["json_block"]}
    assert blocks <= {k["case_id"] for k in test if k["dataset"] == "tricks"}
    used = lambda task, dataset: {k["case_id"] for k in test if k["dataset"] == dataset and k["req"] == task}
    for task, dataset, req in (("classify", "judge", "classify"), ("mixed", "judge", "mixed"),
                               ("judgment", "judge", "judgment")):
        have = {c["case_id"] for c in cases if c["split"] == "test" and c["task"] == task and c["dataset"] == dataset}
        assert used(req, dataset) == have
    assert not [k for k in keys if k["dataset"] == "judge" and k["case_id"] == "J019"]
    assert not [c for c in cases if c["dataset"] == "judge" and c["case_id"] == "J019"]
    assert not [k for k in keys if k["dataset"] == "judge" and k["case_id"] in {"J016", "J055", "J063"}]
    unfair = {"51fe202b48", "badfa6535b", "be93a53155"}
    assert not [k for k in keys if k["dataset"] == "wrong" and k["case_id"] in unfair]
    tricks = used("read", "tricks")
    groups = {}
    for c in cases:
        if c["dataset"] == "tricks" and c["split"] == "test":
            groups.setdefault(c["cluster"], set()).add(c["case_id"])
    assert tricks and all(g <= tricks or not g & tricks for g in groups.values())


def truth_values(keys):
    out = set()
    for k in keys:
        t = k["truth"]
        rows = []
        if k["req"] == "read" and "fields" not in k:
            rows = [t["fields"], *t["lines"]]
        elif k["req"] in ("full", "match", "alone"):
            rows = [x for p in S.PAPERS for x in t["lines"][p]]
        for row in rows:
            for n, v in row.items():
                if n in ("description", "doc_number", "po_ref", "buyer_name", "supplier_name", "item_code", "remark",
                         "vehicle_no", "buyer_tax_no") and isinstance(v, str) and len(v) > 5:
                    out.add(v.lower())
    return out


def test_no_truth_in_prompts_or_file_names(stages):
    keys = stages["practice"][1] + stages["test"][1]
    manifest = stages["practice"][0] + stages["test"][0]
    values = truth_values(keys)
    assert len(values) > 500
    fixed = {}
    for m, k in zip(manifest, keys):
        # prompts built only from the paper type or the user's own field list must be free of every truth value
        if k["req"] in ("read", "full", "alone") and k["arm"] != "text" and k["dataset"] != "hidden":
            fixed[m["prompt"]] = k["id"]
        if k["req"] == "ask":
            for q in k["truth"]["questions"]:
                asked = next(x for x in m["prompt"].split("\n") if x.startswith(q["qid"] + ": "))
                if q["value"] not in (None, "signed") and len(q["value"]) > 3:
                    assert q["value"].lower() not in asked.lower(), k["id"]
        if k["req"] == "match":
            assert "variant" not in m["prompt"].split("Purchase order:\n", 1)[1].lower()
        for rel in m["images"]:
            stem = os.path.splitext(os.path.basename(rel))[0]
            assert len(stem) == 20 and set(stem) <= set("0123456789abcdef")
        for word in ("problem", "price_raised", "billed_", "wrong_variant", "verdict", "not_sure", "_pass"):
            assert word not in m["id"] and not any(word in i for i in m["images"])
    assert len(fixed) > 20
    for text, ident in fixed.items():
        found = [v for v in values if v in text.lower()]
        assert not found, (ident, found[:3])


def test_test_ids_do_not_depend_on_the_choice(stages, cases, tmp_path):
    before = [k["id"] for k in stages["test"][1]]
    B._text_ready(cases, DATA)
    B.build_test(cases, str(tmp_path), {f: "combined" for f in P.VARIANTS})
    after = B.read_jsonl(tmp_path / "key_test.jsonl")
    assert [k["id"] for k in after] == before
    assert {k["variant"] for k in after if k["role"] == "tuned" and k["arm"] != "repeat"} == {"combined"}
    assert {k["variant"] for k in after if k["role"] == "P0"} == {"P0"}
    assert {k["variant"] for k in after if k["role"] == "fixed" and k["dataset"] not in ("tricks", "hidden", "pages")
            and k["arm"] != "repeat"} == {"fixed"}


@pytest.fixture(scope="module")
def practice(stages):
    return stages["practice"]


def answers(practice, errors):
    """errors: {variant: how many practice requests per family and dataset are answered wrongly}."""
    manifest, keys = practice
    used = {}

    def change(key, a):
        slot = (key["req"], key["dataset"], key["variant"])
        if used.get(slot, 0) >= errors.get(key["variant"], 0):
            return a
        used[slot] = used.get(slot, 0) + 1
        return "not an answer"

    return {r["id"]: r for r in fake.results(manifest, keys, change)}


ALL_VARIANTS = {v for f in P.VARIANTS.values() for v in f}


def test_choose_picks_the_known_best(practice):
    errors = {v: 30 for v in ALL_VARIANTS}
    errors["combined"] = 0
    assert C.choose(practice[1], answers(practice, errors))["choice"] == {f: "combined" for f in P.VARIANTS}


def test_choose_prefers_simpler_on_ties(practice):
    plain = {f: P.DEFAULT.get(f, "P0") for f in P.VARIANTS}            # reading never goes back to P0
    assert C.choose(practice[1], answers(practice, {}))["choice"] == plain
    errors = {v: 30 for v in ALL_VARIANTS}
    errors.update({"combined": 0, "desc": 0, "rule": 0, "reason": 0, "evidence": 0})
    assert C.choose(practice[1], answers(practice, errors))["choice"] == {
        "extract": "desc", "match": "rule", "classify": "reason", "judgment": "evidence"}


def test_choose_safety_guard(practice):
    """Within noise is not enough if the simpler prompt invents more values."""
    manifest, keys = practice
    first = next(k for k in keys if k["req"] == "read" and k["dataset"] == "own")

    def change(key, a):
        if key["variant"] == "null" and key["req"] == "read" and key["case_id"] == first["case_id"]:
            a["fields"]["bank_account"] = {"status": "found", "value": "123456"}
        return a

    picked = C.choose(keys, {r["id"]: r for r in fake.results(manifest, keys, change)})
    assert picked["choice"]["extract"] == "desc"
    assert picked["families"]["extract"]["variants"]["null"]["safe"] is False


def test_baseline_prompt_is_untouched_and_the_others_define_the_statuses(stages):
    for m, k in zip(*stages["practice"]):
        if k["req"] != "read" or k["dataset"] != "own":
            continue
        header = k["header"]
        if k["variant"] == "P0":
            assert "status" not in m["prompt"] and "percent" not in m["prompt"]
        else:
            assert "'missing'" in m["prompt"]
            assert ("18 for 18%" in m["prompt"]) == ("tax_rate" in header), k["id"]
            assert ("signature space is empty" in m["prompt"]) == ("signed" in header)
        order = list(m["schema"]["properties"])
        assert order == (["lines", "fields"] if k["variant"] in ("lines", "combined") else ["fields", "lines"])
    assert not [k for k in stages["practice"][1] if k["req"] == "ask" and k["variant"] == "lines"]


def test_line_numbers_start_at_one(stages):
    full = next(m for m, k in zip(*stages["test"]) if k["req"] == "full")
    row = full["schema"]["properties"]["matches"]["items"]["properties"]["invoice"]
    assert row["anyOf"][0] == {"type": "integer", "minimum": 1} and "start at 1" in full["prompt"]


def test_stages_run_in_priority_order_and_the_runner_accepts_the_plan(built, stages):
    sys.path.insert(0, os.path.join(KIT, "..", "runner"))
    sizing = pytest.importorskip("pc.sizing")
    plan, got = sizing.load_session(os.path.join(built, "session.json"), built, 180)
    assert plan["max_model_len"] == B.MODEL_LEN and plan["max_images"] == 15
    assert os.path.basename(got[0]["manifest"]) == "manifest_practice.jsonl" and "command" in got[1]
    names = [os.path.join(built, n["manifest"]) for n in got[1]["then"]]
    assert [os.path.basename(n).split("_", 3)[3][:-6] for n in names] == B.STAGES
    joined = [i for n in names for i in B.read_jsonl(n)]
    assert joined == stages["test"][0]
    items = stages["practice"][0] + joined + B.read_jsonl(os.path.join(built, "manifest_gate.jsonl"))
    biggest = max(sizing.request_tokens(i, built, {"max_tokens": 2048}) for i in items)
    assert biggest <= B.MODEL_LEN and len({i["id"] for i in items}) == len(items)
    gate = B.read_jsonl(os.path.join(built, "manifest_gate.jsonl"))
    assert {"gate.full", "gate.read", "gate.ask"} <= {g["id"] for g in gate}


def test_choose_refuses_test_data(stages):
    tm, tk = stages["test"]
    pk = stages["practice"][1]
    with pytest.raises(ValueError):
        C.choose(tk, {})
    with pytest.raises(ValueError):
        C.choose(pk, {r["id"]: r for r in fake.results(tm[:3], tk)})
    with pytest.raises(ValueError):
        C.choose(pk, {})


def test_command_line_build_choose_score(tmp_path):
    out = str(tmp_path / "o")
    cli = [sys.executable, os.path.join(KIT, "evalkit.py")]
    sh = lambda *a: subprocess.run(cli + list(a), check=True, capture_output=True)
    sh("build", "--data", DATA, "--out", out)
    read = lambda n: (B.read_jsonl(os.path.join(out, "manifest_%s.jsonl" % n)),
                      B.read_jsonl(os.path.join(out, "key_%s.jsonl" % n)))
    presults = dump(tmp_path / "p.jsonl", fake.results(*read("practice")))
    sh("choose", "--out", out, presults)
    tresults = dump(tmp_path / "t.jsonl", fake.results(*read("test")))
    sh("score", "--out", out, "--price-per-hour", "3.5", presults, tresults)
    rep = json.load(open(os.path.join(out, "report.json")))
    assert rep["split"] == "test" and rep["unknown_result_ids"] == 0 and rep["cost"]["usd_for_requests"] > 0
    assert json.load(open(os.path.join(out, "report_practice.json")))["split"] == "practice"
    top = open(os.path.join(out, "report.md")).read().split("# Appendix")[0]
    assert top.count("\n| ") == 8 and len(top.split("\n")) < 25       # one screen: header + six skills
    bad = subprocess.run(cli + ["choose", "--out", out, tresults], capture_output=True)
    assert bad.returncode == 2


def test_pdf_inputs(tmp_path):
    from PIL import Image
    from pypdf import PdfReader, PdfWriter
    from reportlab.pdfgen import canvas
    path = str(tmp_path / "two.pdf")
    c = canvas.Canvas(path, pagesize=(595, 842))
    c.drawString(50, 800, "page one")
    c.showPage()
    c.drawString(50, 800, "page two")
    c.save()
    writer = PdfWriter()
    for i, page in enumerate(PdfReader(path).pages):
        if i:
            page.rotate(90)
        writer.add_page(page)
    writer.write(path)
    store = inputs.Store(str(tmp_path / "s"))
    pages = store.add_pdf(path, 150)
    assert len(pages) == 2
    (w1, h1), (w2, h2) = store.sizes[pages[0]], store.sizes[pages[1]]
    assert w1 < h1 and w2 > h2 and abs(w1 - 1240) <= 2       # the page's rotation flag is honoured, 150 dpi
    assert "page one" in inputs.text_layer(path) and "page two" in inputs.text_layer(path)
    scan = str(tmp_path / "scan.pdf")
    Image.new("RGB", (600, 800), "white").save(scan)
    assert inputs.text_layer(scan) == "" and len(store.add_pdf(scan)) == 1
    big = str(tmp_path / "big.png")
    Image.new("RGB", (2304, 4096), "white").save(big)
    w, h = store.sizes[store.add(big)]
    assert w * h <= inputs.MAX_PIXELS
    small = str(tmp_path / "small.png")
    Image.new("RGB", (300, 400), "white").save(small)
    assert store.sizes[store.add(small, rotate=90)] == (400, 300)


def test_hidden_pdfs_have_the_wrong_value_only_in_text(tmp_path):
    for path, truth in inputs.make_hidden_text_pdfs(str(tmp_path)):
        assert str(truth["hidden_qty"]) in inputs.text_layer(path)


@pytest.mark.skipif(not shutil.which("soffice"), reason="LibreOffice not installed")
def test_office_files_convert_and_read(tmp_path):
    import docx
    import openpyxl
    d = docx.Document()
    d.add_paragraph("Delivery Note No: ZZ-1001")
    d.save(tmp_path / "a.docx")
    wb = openpyxl.Workbook()
    wb.active.append(["Description", "Qty"])
    wb.active.append(["Watering Can", 12])
    wb.save(tmp_path / "b.xlsx")
    for name, word in (("a.docx", "ZZ-1001"), ("b.xlsx", "Watering Can")):
        pdf = inputs.office_to_pdf(str(tmp_path / name), str(tmp_path))
        assert word in inputs.text_layer(pdf) and inputs.render_pdf(pdf)
