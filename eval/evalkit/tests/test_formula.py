import pytest

from pc_eval import formula as F, normalize as N, rules, schemas as S, stats

C, K = lambda f: {"field": f}, lambda v: {"const": v}


def test_three_values_and_if():
    ctx = F.context({"a": 5, "b": None}, {"b": "unreadable"})
    yes, unknown = {"eq": [C("a"), K(5)]}, {"gt": [C("b"), K(1)]}
    no = {"not": yes}
    assert F.verdict(yes, ctx) == "pass" and F.verdict(no, ctx) == "problem" and F.verdict(unknown, ctx) == "not_sure"
    assert F.evaluate({"and": [no, unknown]}, ctx) is False and F.evaluate({"or": [yes, unknown]}, ctx) is True
    assert F.evaluate({"and": [yes, unknown]}, ctx) is None
    assert F.evaluate({"if": [no, unknown]}, ctx) is True and F.evaluate({"if": [yes, unknown]}, ctx) is None
    assert F.evaluate({"present": C("b")}, ctx) is True


RULES = {"rules": [
    {"id": "low", "priority": 2, "when": {"class_is": "teams"}, "then": {"action": "webhook", "target": "w"}},
    {"id": "high", "priority": 1, "when": {"eq": [C("x"), K(20)]}, "then": {"action": "email", "target": "a@x"},
     "else": {"action": "workflow", "target": "review"}}], "default": {"action": "none"}}


def test_priority_else_and_unknown():
    assert F.run(RULES, F.context({"x": 20}, classes=["teams"]))[0] == {"action": "email", "target": "a@x"}
    assert F.run(RULES, F.context({"x": 1}, classes=["teams"]))[0] == {"action": "workflow", "target": "review"}
    assert F.run(RULES, F.context({"x": None}, classes=["teams"])) == ({"action": "to_person"}, "high")
    only_low = {"rules": RULES["rules"][:1], "default": {"action": "none"}}
    assert F.run(only_low, F.context(classes=["builders"]))[0] == {"action": "none"}
    assert F.run(only_low, F.context(classes=["not_sure"]))[0] == {"action": "to_person"}


def test_class_nodes_and_paper_order():
    ctx = F.context(classes=["teams", "builders"])
    assert F.evaluate({"comes_before": ["teams", "builders"]}, ctx) is True
    assert F.evaluate({"comes_before": ["builders", "teams"]}, ctx) is False
    assert F.evaluate({"eq": [{"class_of": 2}, K("builders")]}, ctx) is True
    assert F.evaluate({"comes_before": ["teams", "builders"]}, F.context(classes=["teams", "not_sure"])) is None


def test_formulas_are_compared_by_behaviour():
    fields = [{"name": "a", "type": "money"}, {"name": "b", "type": "money"}]
    le = {"le": [C("a"), C("b")]}
    assert F.equivalent(le, {"ge": [C("b"), C("a")]}, fields)
    assert F.equivalent(le, {"not": {"gt": [C("a"), C("b")]}}, fields)
    assert not F.equivalent(le, {"lt": [C("a"), C("b")]}, fields)          # differs only when equal
    assert not F.equivalent(le, {"le": [C("a"), C("c")]}, fields)
    assert not F.equivalent(le, {"nonsense": 1}, fields) and not F.equivalent(le, "le", fields)
    dates = [{"name": "d", "type": "date"}, {"name": "e", "type": "date"}]
    week = {"le": [{"days": [C("d"), C("e")]}, K(7)]}
    assert not F.equivalent(week, {"le": [{"days": [C("d"), C("e")]}, K(8)]}, dates)
    swapped = {"rules": [dict(r, priority=3 - r["priority"]) for r in RULES["rules"]], "default": {"action": "none"}}
    assert F.equivalent(RULES, RULES, [{"name": "x", "type": "integer"}])
    assert not F.equivalent(RULES, swapped, [{"name": "x", "type": "integer"}])


def test_general_formulas_reproduce_every_truth_verdict(cases):
    mine = [c for c in cases if c["dataset"] == "general" and c["task"] == "read"]
    assert len(mine) == 360
    for c in mine:
        t = c["truth"]
        ctx = F.context(dict(t["fields"], **t["tables"]), t["status"])
        assert F.verdict(t["formula"], ctx) == t["verdict"], c["case_id"]


def test_bill_rule_reproduces_every_truth_verdict(cases):
    sets = [c for c in cases if c["task"] == "set"]
    assert len(sets) == 240
    for c in sets:
        t = c["truth"]
        lines = {p: [rules.cells(x) for x in t["lines"][p]] for p in S.PAPERS}
        assert rules.apply(rules.BILL_CHECK, lines, t["matches"])[0] == t["verdict"], c["case_id"]


@pytest.mark.parametrize("kind,truth,got", [
    ("money", 1250, "1,250.00"), ("money", 1250, "Rs. 1,250/-"), ("money", 123456, "1,23,456.00"),
    ("date", "2026-07-31", "31-Jul-2026"), ("date", "2026-07-31", "July 31, 2026"), ("date", "2026-07-31", "31/07/2026"),
    ("unit", "Nos", "pcs"), ("unit", "ton", "MT"), ("unit", "bag", "Bags"), ("code", "VCS/PO/00103", "vcs/po/00103 "),
    ("desc", "Bib Cock Tap 15 mm", "bib  cock tap 15mm."), ("desc", "Bag 19x21", "Bag 19×21"),
    ("address", "71 Orchard Path, Delmaran", "71 Orchard Path\nDelmaran"), ("bool", True, "true"),
    ("choice", "Approved", "approved"), ("integer", 12, "12.0"),
])
def test_format_only_differences_are_not_wrong(kind, truth, got):
    assert N.same(kind, truth, got)


@pytest.mark.parametrize("kind,truth,got", [
    ("money", 1250, "1250.5"), ("money", 1250, "12500"), ("money", 1250, None), ("date", "2026-07-31", "2026-07-13"),
    ("unit", "box", "bag"), ("code", "VCS/PO/00103", "VCS/PO/00108"), ("desc", "Tap 15 mm", "Tap 20 mm"),
    ("text", "Net 15 days", "Net 30 days"), ("bool", True, "false"), ("number", 33, "38"),
])
def test_real_differences_are_wrong(kind, truth, got):
    assert not N.same(kind, truth, got)


def test_indonesian_and_us_formats():
    assert N.number("24.000", "id") == 24000 and N.number("24,000", "id") == 24000
    assert N.number("24.000") == 24
    assert N.date("07/31/2026", "MDY") == N.date("2026-07-31")


def test_a_big_dataset_does_not_dominate():
    units = {("big", i): ("big", i, 1) for i in range(900)}
    units.update({("small", i): ("small", i, 0) for i in range(10)})
    s = stats.score(units)
    assert s["rate"] == 0.5 and s["k"] == 900 and s["n"] == 910
    lo, hi = stats.wilson(8, 8)
    assert hi == 1.0 and abs(lo - 0.676) < 0.002
    a = {i: ("d", i % 5, 0) for i in range(20)}
    b = {i: ("d", i % 5, 1) for i in range(20)}
    d = stats.paired(a, b)
    assert d["diff"] == 1 and d["lo"] == 1 and d["better"] == 20 and d["mcnemar_p"] < 0.001
