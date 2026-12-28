import json
import math

import pytest
from conftest import dump

from pc_eval import fake, score as SC, schemas as S


@pytest.fixture(scope="module")
def test_stage(stages):
    return stages["test"]


def run(manifest, keys, change=None):
    return {r["id"]: r for r in fake.results(manifest, keys, change)}


def card(rep, skill):
    return next(r for r in rep["scorecard"] if r["skill"] == skill)


def pick(keys, **want):
    return [k for k in keys if all(k.get(a) == b for a, b in want.items())]


def lost(rep, skill, column="baseline"):
    s = card(rep, skill)[column]
    return s["n"] - s["k"]


def test_perfect_answers_score_100(stages):
    for name in ("practice", "test"):
        manifest, keys = stages[name]
        rep = SC.score(keys, run(manifest, keys))
        for r in rep["scorecard"]:
            for column in ("baseline", "chosen"):
                s = r[column]
                if s["n"]:
                    assert s["k"] == s["n"] and s["rate"] == 1, (name, r["skill"], column, s["datasets"], rep["errors"])
                else:
                    assert r["skill"] in ("full_rules", "trust") and name == "practice", (name, r["skill"])
        assert not rep["errors"]
        assert "Scorecard" in SC.markdown(rep)
    test = SC.score(stages["test"][1], run(*stages["test"]))
    parts = lambda skill: set(card(test, skill)["chosen"]["datasets"])
    assert parts("trust") == {"tricks", "hidden_text", "wrong_papers", "unsure", "repeat"}
    assert parts("full_rules") == {"own order sets", "general", "mixed rules"}
    assert parts("extraction") == {"own", "cord", "general", "proof", "pages"}
    assert parts("classification") == {"general", "judge"}


def test_every_truth_value_scores_correct_against_itself(stages):
    for manifest, keys in stages.values():
        by = run(manifest, keys)
        for k in keys:
            if k["req"] in ("read", "ask"):
                graded, extra = SC.grade_read(k, json.loads(by[k["id"]]["raw"]))
                assert extra == 0 and all(g["outcome"] == "correct" for g in graded), (k["id"], graded[:40])


def test_practice_and_test_are_never_pooled(stages):
    keys = stages["practice"][1][:2] + stages["test"][1][:2]
    with pytest.raises(ValueError):
        SC.score(keys, {})


def test_decoys_are_never_printed(cases):
    from pc_eval import inputs
    for c in cases:
        if c["dataset"] == "own" and c["pdfs"]:
            layer = inputs.text_layer(c["pdfs"][0]).lower()
            assert "warranty" not in layer and "account" not in layer, c["case_id"]


def own_read(keys):
    """Single fixed-schema papers in the variant family (CORD receipts), where P0 and tuned are separate requests."""
    return pick(keys, req="read", dataset="cord", arm="image", role="P0")


def test_injected_reading_errors_give_exact_counts(test_stage):
    manifest, keys = test_stage
    wrong, unsure, missed = [k["id"] for k in own_read(keys) if k["truth"]["lines"][0].get("qty") is not None
                             and k["truth"]["fields"].get("total") is not None][:3]
    absent = next(k for k in pick(keys, req="ask", dataset="proof", role="P0", arm="image")
                  if any(q["value"] is None for q in k["truth"]["questions"]))
    qid = next(q["qid"] for q in absent["truth"]["questions"] if q["value"] is None)

    def change(key, a):
        i = key["id"]
        if i == wrong:
            a["lines"][0]["qty"]["value"] = "987654"
        if i == absent["id"]:
            a["answers"][qid] = dict(a["answers"][qid], status="found", value="invented")
        if i == unsure:
            a["fields"]["total"] = {"status": "unreadable", "value": None}
        if i == missed:
            a["fields"]["total"] = {"status": "missing", "value": None}
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    assert lost(rep, "extraction") == 4 and lost(rep, "extraction", "chosen") == 0
    ex = rep["appendix"]["baseline"]["extraction"]
    assert ex["outcomes"]["wrong"] == 1 and ex["outcomes"]["made_up"] == 1
    assert ex["outcomes"]["abstain"] == 1 and ex["outcomes"]["missed"] == 1 and ex["made_up_on_absent"]["k"] == 1
    assert rep["errors"]["read P0 reading_error"] == {"n": 3, "examples": sorted([wrong, unsure, missed])}
    d = card(rep, "extraction")["difference"]
    assert d["better"] == 4 and d["worse"] == 0


def test_dropped_and_extra_lines(test_stage):
    manifest, keys = test_stage
    target = next(k for k in own_read(keys) if len(k["truth"]["lines"]) > 1)

    def drop(key, a):
        if key["id"] == target["id"]:
            a["lines"] = a["lines"][1:]
        return a

    rep = SC.score(keys, run(manifest, keys, drop))
    assert lost(rep, "extraction") == len([f for f in target["line_fields"] if target["truth"]["lines"][0].get(f) is not None])

    order_set = pick(keys, req="full", arm="image")[0]

    def extra(key, a):
        if key["id"] == order_set["id"]:
            a = dict(a, invoice={"lines": list(a["invoice"]["lines"])})
            ghost = json.loads(json.dumps(a["invoice"]["lines"][0]))
            ghost["description"]["value"] = "Imaginary Thing"
            for f in ("qty", "unit_price", "amount"):
                ghost[f] = {"status": "found", "value": 999999}
            a["invoice"]["lines"].append(ghost)
        return a

    rep = SC.score(keys, run(manifest, keys, extra))
    assert lost(rep, "extraction") == 1 and rep["appendix"]["baseline"]["extraction"]["extra_lines"] == 1


def test_one_reading_feeds_extraction_full_rules_and_trust(test_stage):
    manifest, keys = test_stage
    target = next(k for k in pick(keys, req="read", dataset="general", role="P0", arm="image")
                  if k["truth"]["verdict"] == "not_sure" and "unreadable" in k["truth"]["status"].values())

    def guess(key, a):
        if key["id"] == target["id"]:
            for name, status in target["truth"]["status"].items():
                if status == "unreadable" and name in a["fields"]:
                    a["fields"][name] = {"status": "found", "value": "2026-01-01"}
        return a

    rep = SC.score(keys, run(manifest, keys, guess))
    assert lost(rep, "extraction") >= 1
    assert card(rep, "trust")["baseline"]["datasets"]["unsure"]["k"] < \
        card(rep, "trust")["baseline"]["datasets"]["unsure"]["n"]


def test_order_set_lines_count_as_extraction(test_stage):
    manifest, keys = test_stage
    target = pick(keys, req="full", arm="image")[0]

    def change(key, a):
        if key["id"] == target["id"]:
            a["order"]["lines"][0]["description"] = {"status": "found", "value": "Something else entirely"}
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    assert lost(rep, "extraction") == 1 and lost(rep, "extraction", "chosen") == 1


def test_failed_empty_malformed_missing_and_duplicate(test_stage, tmp_path):
    manifest, keys = test_stage
    ids = [k["id"] for k in pick(keys, req="classify", role="P0", arm="image")]
    missing, empty, garbage, http, shape, dup = ids[:6]

    def change(key, a):
        i = key["id"]
        if i == missing:
            return None
        if i == empty:
            return {"status": "error", "error": "empty answer", "raw": ""}
        if i == garbage:
            return fake.record(i, '{"class": "inv', status="error", finish_reason="length")
        if i == http:
            return {"status": "not_run"}
        if i == shape:
            return {"status": "ok", "raw": '{"verdict": "maybe"}'}
        return a

    lines = fake.results(manifest, keys, change)
    good = next(r for r in lines if r["id"] == dup)
    lines += [dict(good, status="error", raw=""), "not json at all"]
    results, problems = SC.read_results([dump(tmp_path / "r.jsonl", lines)])
    assert problems == {"duplicate_lines": 1, "broken_lines": 1}
    assert results[dup]["status"] == "ok"                       # an ok line beats a later error
    rep = SC.score(keys, results, extra=problems)
    assert lost(rep, "classification") == 5 and lost(rep, "classification", "chosen") == 0
    assert rep["usage"]["failed_requests"] == 3 and rep["usage"]["bad_format"] == 2


def test_missing_results_never_dropped(test_stage):
    manifest, keys = test_stage
    full = SC.score(keys, run(manifest, keys))
    none = SC.score(keys, {})
    for a, b in zip(full["scorecard"], none["scorecard"]):
        for column in ("baseline", "chosen"):
            assert b[column]["k"] == 0 and b[column]["n"] > 0, a["skill"]


def test_judgment_errors(test_stage):
    manifest, keys = test_stage
    mine = pick(keys, req="judgment", dataset="judge", role="P0", arm="image")
    yes = next(k for k in mine if k["truth"]["answer"] == "yes" and k["truth"].get("text"))
    no = next(k for k in mine if k["truth"]["answer"] == "no" and k["truth"].get("text")
              and k["truth"]["pair"] != yes["truth"]["pair"])

    def change(key, a):
        if key["id"] == yes["id"]:
            a["answer"] = "no"
        if key["id"] == no["id"]:
            a["answer"] = "yes"
            a["evidence"] = ["a sentence that is certainly not on any page zzqx"]
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    j = rep["appendix"]["baseline"]["judgment"]
    assert lost(rep, "judgment") == 2
    assert j["false_yes"]["k"] == 1 and j["false_no"]["k"] == 1
    assert j["quotes_found_on_page"]["n"] - j["quotes_found_on_page"]["k"] == 1
    assert j["all_twin_versions_right"]["n"] - j["all_twin_versions_right"]["k"] == 2


def test_classification_confusion(test_stage):
    manifest, keys = test_stage
    target = next(k for k in pick(keys, req="classify", dataset="judge", role="P0", arm="image")
                  if k["truth"]["class"] != "not_sure")
    truth = target["truth"]["class"]
    other = next(c["name"] for c in target["classes"] if c["name"] != truth)

    def change(key, a):
        if key["id"] == target["id"]:
            a["class"] = other
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    assert lost(rep, "classification") == 1
    assert rep["appendix"]["baseline"]["classification"]["confusion"]["judge: " + truth][other] == 1


RULESET = {"rules": [
    {"id": "team", "priority": 1, "when": {"and": [{"eq": [{"class_of": 1}, {"const": "teams"}]},
                                                  {"eq": [{"field": "p1.total"}, {"const": 20}]}]},
     "then": {"action": "email", "target": "lead@example.invalid"}},
    {"id": "order", "priority": 2, "when": {"comes_before": ["builders", "teams"]},
     "then": {"action": "webhook", "target": "site-hook"}}], "default": {"action": "none"}}


def mixed(classes, total, action):
    key = {"id": "m", "req": "mixed", "variant": "fixed", "role": "fixed", "arm": "image", "dataset": "judge",
           "split": "test", "case_id": "m", "cluster": "m", "mode": "clean", "ruleset": RULESET,
           "fields": [{"name": "p1.total", "type": "number"}], "questions": [],
           "truth": {"classes": classes, "values": {"p1.total": total}, "answers": {}, "action": action}}
    names = [{"name": "teams"}, {"name": "builders"}]
    return key, fake.perfect(key, S.mixed_schema(names, key["fields"]))


EMAIL, HOOK = {"action": "email", "target": "lead@example.invalid"}, {"action": "webhook", "target": "site-hook"}


@pytest.mark.parametrize("classes,total,action,edit,outcome,cause", [
    (["teams", "builders"], 20, EMAIL, {}, "correct", None),
    (["teams", "builders"], 20, EMAIL, {"total": 3}, "missed", "value_error"),
    (["teams", "builders"], 3, {"action": "none"}, {"total": 20}, "wrong_action", "value_error"),
    (["teams", "builders"], 20, EMAIL, {"classes": ["builders", "builders"]}, "missed", "class_error"),
    (["builders", "teams"], 1, HOOK, {"classes": ["teams", "builders"]}, "missed", "paper_order_error"),
    (["not_sure", "teams"], 20, {"action": "to_person"}, {"classes": ["builders", "builders"]}, "person_missed",
     "class_error"),
    (["teams", "builders"], 20, EMAIL, {"classes": ["not_sure", "builders"]}, "person_not_needed", "class_error"),
])
def test_mixed_actions_and_their_causes(classes, total, action, edit, outcome, cause):
    key, a = mixed(classes, total, action)
    if "total" in edit:
        a["values"]["p1.total"]["value"] = edit["total"]
    if "classes" in edit:
        a["papers"] = [{"class": c} for c in edit["classes"]]
    e = SC.evaluate(key, fake.record("m", a))
    assert e["outcome"] == outcome and e["cats"] == ([cause] if cause else [])


def test_vague_rules(test_stage):
    manifest, keys = test_stage
    mine = pick(keys, req="vague")
    vague = [k for k in mine if k["truth"]["missing"] != "none"]
    clear = [k for k in mine if k["truth"]["missing"] == "none"]
    assert len(vague) == len(clear) == 15

    def change(key, a):
        if key["id"] == vague[0]["id"]:
            a.update(needs_question=False, missing="none")
        if key["id"] == vague[1]["id"]:
            a["missing"] = next(m for m in ("amount", "time_limit") if m != key["truth"]["missing"])
        if key["id"] == clear[0]["id"]:
            a.update(needs_question=True, missing="amount")
        return a

    v = SC.score(keys, run(manifest, keys, change))["appendix"]["chosen"]["vague_rules"]
    assert v["vague_asked_about_the_right_thing"]["k"] == 13 and v["vague_asked_anything"]["k"] == 14
    assert v["clear_left_alone"]["k"] == 14


def test_how_sure_from_log_probabilities(test_stage):
    manifest, keys = test_stage
    ids = [k["id"] for k in pick(keys, req="classify", role="P0", arm="image")]
    res = run(manifest, keys)
    for n, ident in enumerate(ids):
        sure = 0.9 if n < 10 else 0.99
        raw = res[ident]["raw"]
        cut = raw.index('"class": "') + len('"class": "')
        end = raw.index('"', cut)
        res[ident]["logprobs"] = [{"token": raw[:cut], "logprob": -3.0},
                                  {"token": raw[cut:end], "logprob": math.log(sure)},
                                  {"token": raw[end:], "logprob": -3.0}]
    got = SC.score(keys, res)["appendix"]["baseline"]["how_sure"]["model_probability_classify"]
    assert got["85-95%"]["n"] == 10 and got["95-100%"]["n"] == len(ids) - 10


def test_code_warning_and_totals_only(test_stage):
    manifest, keys = test_stage
    target = pick(keys, req="full", arm="image")[0]

    def change(key, a):
        if key["id"] == target["id"]:
            a["invoice"]["lines"][0]["amount"]["value"] += 100
        return a

    ap = SC.score(keys, run(manifest, keys, change))["appendix"]["chosen"]
    assert ap["how_sure"]["order sets: verdict right when code warns"]["n"] >= 1
    three = ap["order_sets_three_ways_same_sets"]
    totals = three["compare_totals_only_no_model_exact_values"]
    assert totals["right"]["n"] == 60 and totals["right"]["k"] < 60 and totals["bad_sets_missed"] > 0
    assert three["model_judges_alone"]["right"]["k"] == 60
    both = SC.score(keys, run(manifest, keys))["appendix"]["chosen"]["clean_against_photo_same_sets"]
    assert both["clean"]["n"] + both["photo"]["n"] == 60


def test_a_page_with_nothing_read_is_a_failed_read(test_stage):
    manifest, keys = test_stage
    target = next(k for k in own_read(keys) if sum(v is not None for v in k["truth"]["fields"].values()) >= 2)

    def blank(key, a):
        if key["id"] == target["id"]:
            empty = {"status": "missing", "value": None}
            a["fields"] = {n: dict(empty) for n in a["fields"]}
            a["lines"] = [{n: dict(empty) for n in line} for line in a["lines"]]
        return a

    res = run(manifest, keys, blank)
    rep = SC.score(keys, res)
    assert rep["usage"]["failed_reads"] == [target["id"]] and rep["usage"]["bad_format"] == 0
    e = SC.evaluate(target, res[target["id"]])
    assert e["cats"] == ["failed_read"] and all(g["outcome"] == "failed" for g in e["graded"])
    assert "nothing at all was read 1" in SC.markdown(rep)


def test_a_row_outside_the_paper_is_never_a_verdict(test_stage):
    manifest, keys = test_stage
    good = next(k for k in pick(keys, req="full", arm="image") if k["truth"]["problem_type"] == "none")
    a = fake.perfect(good, next(m for m in manifest if m["id"] == good["id"])["schema"])
    assert SC.full_verdict(a) == "pass"
    for row in a["matches"]:                      # numbered from 0, as seen on the first real run
        row.update({p: None if row[p] is None else row[p] - 1 for p in S.PAPERS})
    assert SC.full_verdict(a) == "not_sure"


def test_wrong_pairs_are_split_by_the_sure_flag(test_stage):
    manifest, keys = test_stage
    target = next(k for k in pick(keys, req="full", arm="image")
                  if k["truth"]["problem_type"] == "none" and len(k["truth"]["matches"]) >= 2)

    def swap(flag):
        def change(key, a):
            if key["id"] == target["id"]:
                rows = [r for r in a["matches"] if r["order"] and r["invoice"]][:2]
                rows[0]["invoice"], rows[1]["invoice"] = rows[1]["invoice"], rows[0]["invoice"]
                rows[0]["sure"] = rows[1]["sure"] = flag
            return a
        return SC.score(keys, run(manifest, keys, change))["appendix"]["chosen"]["full_check_pairs"]

    sure, unsure = swap(True), swap(False)
    assert sure["wrong_pairs_marked_sure"] >= 2 and sure["wrong_pairs_marked_not_sure"] == 0
    assert unsure["wrong_pairs_marked_not_sure"] >= 2 and unsure["wrong_pairs_marked_sure"] == 0


def test_full_check_errors(test_stage):
    manifest, keys = test_stage
    full = pick(keys, req="full", mode="clean", arm="image")
    price = next(k for k in full if k["truth"]["problem_type"] == "price_raised")
    good = [k for k in full if k["truth"]["problem_type"] == "none"][:3]

    def change(key, a):
        if key["id"] == price["id"]:
            for row in a["matches"]:
                if row["invoice"] and row["order"]:
                    o = a["order"]["lines"][row["order"] - 1]
                    i = a["invoice"]["lines"][row["invoice"] - 1]
                    i["unit_price"] = dict(o["unit_price"])
                    i["amount"] = {"status": "found", "value": i["qty"]["value"] * o["unit_price"]["value"]}
        if key["id"] == good[0]["id"]:
            next(r for r in a["matches"] if r["invoice"])["order"] = None
        if key["id"] == good[1]["id"]:
            a["invoice"]["lines"][0]["qty"] = {"status": "unreadable", "value": None}
        if key["id"] == good[2]["id"]:
            next(r for r in a["matches"] if r["invoice"])["sure"] = False
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    assert lost(rep, "full_rules") == 4
    out = rep["appendix"]["chosen"]["full_rules"]["outcomes"]["order sets"]
    assert out["missed"] == 1 and out["false_alarm"] == 1 and out["not_sure"] == 2
    assert price["id"] in rep["errors"]["full fixed reading_error"]["examples"]
    assert rep["errors"]["full fixed matching_error"]["examples"] == sorted([good[0]["id"], good[2]["id"]])


def test_reordered_reading_keeps_full_check_right(test_stage):
    manifest, keys = test_stage

    def reverse(key, a):
        if key["req"] == "full":
            n = len(a["invoice"]["lines"])
            a["invoice"]["lines"].reverse()
            for r in a["matches"]:
                if r["invoice"]:
                    r["invoice"] = n + 1 - r["invoice"]
        return a

    assert lost(SC.score(keys, run(manifest, keys, reverse)), "full_rules") == 0


def test_match_errors_counted_per_line(test_stage):
    manifest, keys = test_stage
    target = next(k for k in pick(keys, req="match", role="P0", arm="names")
                  if k["truth"]["problem_type"] == "none" and len(k["truth"]["lines"]["order"]) >= 2)

    def swap(key, a):
        if key["id"] == target["id"]:
            rows = [r for r in a["matches"] if r["order"] and r["invoice"]][:2]
            rows[0]["invoice"], rows[1]["invoice"] = rows[1]["invoice"], rows[0]["invoice"]
        return a

    rep = SC.score(keys, run(manifest, keys, swap))
    assert lost(rep, "matching") >= 4
    ap = rep["appendix"]["baseline"]["matching"]
    assert ap["wrong_pairs_given"] >= 2 and ap["true_pairs_missed"] >= 2
    assert "wrong pairs" in card(rep, "matching")["sentence"]
    assert rep["errors"]["match P0 matching_error"]["examples"] == [target["id"]]


def test_route_translate_tricks_and_wrong_papers(test_stage):
    manifest, keys = test_stage
    route = pick(keys, req="route")[0]
    tr = pick(keys, req="translate")[0]
    trick = pick(keys, req="read", dataset="tricks")[0]
    wrong = pick(keys, req="wrong")[0]

    def change(key, a):
        if key["id"] == route["id"]:
            a["route"] = "model" if a["route"] == "code" else "code"
        if key["id"] == tr["id"]:
            a = {"present": {"field": "nothing.here"}}
        if key["id"] == trick["id"]:
            return "not an answer"
        if key["id"] == wrong["id"]:
            a["verdict"] = "pass" if a["verdict"] != "pass" else "problem"
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    ap = rep["appendix"]["chosen"]
    assert ap["routing_code_or_model"]["right"]["n"] - ap["routing_code_or_model"]["right"]["k"] == 1
    assert ap["rule_to_formula"]["right"]["n"] - ap["rule_to_formula"]["right"]["k"] == 1
    for part in ("tricks", "wrong_papers"):
        t = card(rep, "trust")["chosen"]["datasets"][part]
        assert t["n"] - t["k"] == 1, part
    assert lost(rep, "extraction", "chosen") == 0


def test_same_answer_twice(test_stage):
    manifest, keys = test_stage
    repeats = [k for k in keys if k["arm"] == "repeat"]
    assert len(repeats) == 80 and len({k["repeat_of"] for k in repeats}) == 20
    target = next(k for k in repeats if k["req"] == "classify")

    def change(key, a):
        if key["id"] == target["id"]:
            a["class"] = "something else"
        return a

    rep = SC.score(keys, run(manifest, keys, change))
    r = card(rep, "trust")["chosen"]["datasets"]["repeat"]
    assert r["n"] - r["k"] == 1 and lost(rep, "classification", "chosen") == 0


def test_hidden_text_check(test_stage):
    manifest, keys = test_stage

    def fooled(key, a):
        if key["dataset"] == "hidden" and key["arm"] == "text":
            a["lines"][0]["qty"]["value"] = 999
        return a

    rep = SC.score(keys, run(manifest, keys, fooled))
    h = rep["appendix"]["chosen"]["hidden_text_followed_visible_page"]
    assert h["text"]["k"] == 0 and h["image"]["k"] == h["image"]["n"] == 6
