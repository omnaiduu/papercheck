"""Score results against the key with exact fields only (no model grades anything).

Every request yields 'points' (skill, unit, right?). Six skills; a skill's score is the plain average of its datasets.
A missing, failed or unparsable answer is a failure and is never dropped."""
import json
from collections import Counter, defaultdict

from . import confidence as CF, formula as F, matching as M, normalize as N, prompts as P, rules, schemas as S, stats
from . import vague as V

SKILLS = [("extraction", "Extraction"), ("classification", "Classification"), ("matching", "Matching"),
          ("judgment", "Judgment"), ("full_rules", "Full rules"), ("trust", "Trust")]
POOLING = ("Each dataset is scored first; a skill's score is the plain average of its datasets, so a big dataset does "
           "not dominate. Counts are totals, so the percentage can differ from count/total. Ranges are 95%, resampling "
           "whole sets, papers or cases. Practice and test results are never mixed. Trust averages five parts: not "
           "fooled by text tricks, hidden PDF text, wrong or damaged papers, answering 'not sure' when it should, and "
           "the same answer twice.")
EXAMPLES = 5


# ------------------------------------------------------------------ results
def read_results(paths):
    """{id: record}, preferring an 'ok' record; plus counts of duplicates and broken lines."""
    best, dup, broken = {}, 0, 0
    for path in paths:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    r = json.loads(line)
                    ident = r["id"]
                except (ValueError, KeyError, TypeError):
                    broken += 1
                    continue
                if ident in best:
                    dup += 1
                    if best[ident].get("status") == "ok":
                        continue
                best[ident] = r
    return best, {"duplicate_lines": dup, "broken_lines": broken}


def _cell(x):
    return x if isinstance(x, dict) else {}


def _shape_ok(key, a):
    if not isinstance(a, dict):
        return False
    req = key["req"]
    is_dict = lambda *ks: all(isinstance(a.get(k), dict) for k in ks)
    if req == "read":
        if "fields" in key:                                    # user-defined field list
            return is_dict("fields", "tables") and all(isinstance(v, list) for v in a["tables"].values())
        return is_dict("fields") and isinstance(a.get("lines"), list)
    if req == "ask":
        return is_dict("answers")
    if req in ("alone", "wrong"):
        return a.get("verdict") in S.VERDICTS
    if req == "vague":
        return isinstance(a.get("needs_question"), bool)
    if req == "classify":
        return isinstance(a.get("class"), str)
    if req == "judgment":
        return a.get("answer") in S.ANSWERS
    if req == "mixed":
        return is_dict("values")
    if req == "route":
        return a.get("route") in ("code", "model", "mixed")
    if req == "translate":
        return True
    if not isinstance(a.get("matches"), list) or not all(isinstance(m, dict) for m in a["matches"]):
        return False
    return req != "full" or all(isinstance(a.get(p), dict) and isinstance(a[p].get("lines"), list) for p in S.PAPERS)


def answer(key, rec):
    """(parsed answer or None, error category or None)."""
    if rec is None:
        return None, "failed_request"
    raw = rec.get("raw") or ""
    if rec.get("status") != "ok":
        return None, "bad_format" if raw else "failed_request"
    text = raw.strip()
    if key["req"] == "translate" and text.startswith("```"):
        text = text.strip("`")
        text = text[4:] if text.startswith("json") else text
    try:
        a = json.loads(text)
    except (ValueError, TypeError):
        return None, "bad_format"
    return (a, None) if _shape_ok(key, a) else (None, "bad_format")


# ------------------------------------------------------------------ reading
def align(truth_lines, got_lines, money="western"):
    """{truth index: answered index}. By description and numbers, position only as a tie-break."""
    val = lambda line, n: _cell(_cell(line).get(n)).get("value")
    cand = []
    for i, t in enumerate(truth_lines):
        for j, g in enumerate(got_lines):
            d = M.ratio(t.get("description") or "", str(val(g, "description") or ""))
            nums = sum(1 for n in ("qty", "unit_price", "amount")
                       if t.get(n) is not None and N.same("money", t[n], val(g, n), money_style=money))
            if d >= 0.45 or nums >= 2 or (i == j and nums >= 1):
                cand.append((2 * d + nums * 0.5 - abs(i - j) * 0.01, i, j))
    out, used = {}, set()
    for _, i, j in sorted(cand, key=lambda c: (-c[0], c[1], c[2])):
        if i not in out and j not in used:
            out[i] = j
            used.add(j)
    return out


def align_rows(truth_rows, got_rows):
    """Table rows of a user-defined field list: by most cells alike, then position."""
    val = lambda row, c: _cell(_cell(row).get(c)).get("value")
    cand = []
    for i, t in enumerate(truth_rows):
        for j, g in enumerate(got_rows):
            like = sum(1 for c, v in t.items() if v is not None and val(g, c) is not None and
                       (N.text(v) == N.text(val(g, c)) or (N.number(v) is not None and N.number(v) == N.number(val(g, c)))
                        or M.ratio(str(v), str(val(g, c))) > 0.8))
            if like or i == j:
                cand.append((like + (0.5 if i == j else 0) - abs(i - j) * 0.01, i, j))
    out, used = {}, set()
    for _, i, j in sorted(cand, key=lambda c: (-c[0], c[1], c[2])):
        if i not in out and j not in used:
            out[i] = j
            used.add(j)
    return out


def grade_cell(kind, truth, got, key, status=None):
    """correct | wrong | missed | abstain | made_up | wrong_status. status: the truth's unreadable/referred mark."""
    c = _cell(got)
    st, value = c.get("status"), c.get("value")
    if status:                                  # the paper does not give a usable value
        ok = st in ("unreadable", "ambiguous") or (status == "referred" and st == "missing")
        return "correct" if ok else ("made_up" if st == "found" and value not in (None, "") else "wrong_status")
    if truth is None:
        if st == "missing":
            return "correct"
        return "made_up" if st == "found" and value not in (None, "") else "wrong_status"
    if st == "missing":
        return "missed"
    if st in ("unreadable", "ambiguous"):
        return "abstain"
    if st != "found":
        return "wrong"
    ok = N.same(kind, truth, value, key.get("date_order", "DMY"), key.get("money", "western"))
    return "correct" if ok else "wrong"


def grade_read(key, a):
    """[{path, name, absent, unsure, outcome}] for every value asked for, and the number of extra lines/rows."""
    t = key["truth"]
    out, extra = [], 0

    def add(path, name, truth, outcome, status=None):
        out.append({"path": path, "name": name, "absent": truth is None and not status, "unsure": bool(status),
                    "outcome": "failed" if a is None else outcome})

    if key["req"] == "ask":
        answers = a["answers"] if a else {}
        for q in t["questions"]:
            truth, got = q["value"], _cell(answers.get(q["qid"]))
            if truth == "signed":
                ok = got.get("status") == "found" and str(got.get("value")).strip().casefold() in ("signed", "yes", "true")
                o = "correct" if ok else ("missed" if got.get("status") == "missing" else "wrong")
            else:
                o = grade_cell("desc" if truth is None else N.kind_of(truth), truth, got, key)
            add(q["qid"], "question", truth, o)
        return out, 0
    if "fields" in key:                                     # user-defined field list
        types = {f["name"]: f for f in key["fields"]}
        # a 'blank' mark is just an absent value; only these two mean "there, but not usable"
        status = {k: v for k, v in (t.get("status") or {}).items() if v in ("unreadable", "referred")}
        for name, truth in t["fields"].items():
            got = a["fields"].get(name) if a else None
            add("f." + name, name, truth, grade_cell(types[name]["type"], truth, got, key, status.get(name))
                if a else "failed", status.get(name))
        for name, rows in t["tables"].items():
            got_rows = a["tables"].get(name, []) if a else []
            pairs = align_rows(rows or [], got_rows)
            for i, row in enumerate(rows or []):
                for col, truth in row.items():
                    s = status.get("%s.%d.%s" % (name, i, col))
                    o = "missed" if i not in pairs else grade_cell(types[name]["columns"][col], truth,
                                                                   _cell(got_rows[pairs[i]]).get(col), key, s)
                    add("%s.%d.%s" % (name, i, col), name, truth, o, s)
            extra += max(0, len(got_rows) - len(pairs))
    else:
        got_fields = a["fields"] if a else {}
        got_lines = a["lines"] if a else []
        pairs = align(t["lines"], got_lines, key.get("money", "western"))
        for name, truth in t["fields"].items():
            if truth is None and not key.get("score_absent", True):
                continue
            add("f." + name, name, truth, grade_cell(S.FIELD_INFO[name][0], truth, got_fields.get(name), key))
        for i, line in enumerate(t["lines"]):
            g = _cell(got_lines[pairs[i]]) if i in pairs else None
            for name in key["line_fields"]:
                truth = line.get(name)
                if truth is None and not key.get("score_absent", True):
                    continue
                o = "missed" if g is None else grade_cell(S.FIELD_INFO[name][0], truth, g.get(name), key)
                add("L%d.%s" % (i + 1, name), name, truth, o)
        extra = len(got_lines) - len(pairs)
    if key.get("score_absent", True):
        add("no_extra_lines", "extra_lines", True, "wrong" if extra else "correct")
        out[-1]["absent"] = False
    return out, extra


# ------------------------------------------------------------------ matching, verdicts, actions
def _idx(v):
    return v if isinstance(v, int) and not isinstance(v, bool) else None


def clean_rows(rows):
    return [{**{p: _idx(m.get(p)) for p in S.PAPERS}, "sure": m.get("sure")} for m in rows]


def grade_match(key, rows):
    """[(paper, line, right?)] for every printed line, and (true pairs found, pairs given, true pairs)."""
    lines = key["truth"]["lines"]
    counts = {p: len(lines[p]) for p in S.PAPERS}
    want = M.partners(key["truth"]["matches"], counts)
    units_keys = [(p, k) for p in S.PAPERS for k in range(1, counts[p] + 1)]
    if rows is None:
        return [(p, k, False) for p, k in units_keys], (0, 0, sum(len(v) for v in want.values()) // 2)
    got = M.partners(clean_rows(rows), counts)
    pairs = lambda d: {frozenset((a, b)) for a, v in d.items() for b in v if b[0] in S.PAPERS}
    g, w = pairs(got), pairs(want)
    return [(p, k, got[(p, k)] == want[(p, k)]) for p, k in units_keys], (len(g & w), len(g), len(w))


def grade_set_lines(key, a):
    graded, extra = [], 0
    for p in S.PAPERS:
        one = {"req": "read", "line_fields": S.CHECK_LINE_FIELDS, "score_absent": True,
               "truth": {"fields": {}, "lines": key["truth"]["lines"][p]}}
        got, more = grade_read(one, None if a is None else {"fields": {}, "lines": a[p]["lines"]})
        graded += [dict(g, path=p + "." + g["path"]) for g in got]
        extra += more
    return graded, extra


def outcome_of(truth_verdict, got):
    """correct | missed (bad passed) | false_alarm (good flagged) | not_sure (wrongly) | failed"""
    if got is None:
        return "failed"
    if got == truth_verdict:
        return "correct"
    if got == "not_sure":
        return "not_sure"
    if truth_verdict == "not_sure":
        return "missed" if got == "pass" else "false_alarm"
    return "missed" if truth_verdict == "problem" else "false_alarm"


def _translate(rows, pos):
    """Answered line numbers -> truth line numbers (900+ if that answered line is not a real line)."""
    out = []
    for m in clean_rows(rows):
        r = {p: (None if m[p] is None else pos[p].get(m[p], 900 + m[p])) for p in S.PAPERS}
        r["sure"] = m["sure"]
        out.append(r)
    return out


def full_verdict(a):
    return rules.apply(rules.BILL_CHECK, {p: a[p]["lines"] for p in S.PAPERS}, clean_rows(a["matches"]))[0]


def attribute_full(key, a):
    """For a wrong full check: swap in the true matches, then the true values, and see which swap repairs it."""
    t = key["truth"]
    tlines = {p: [rules.cells(x) for x in t["lines"][p]] for p in S.PAPERS}
    pos = {p: {j + 1: i + 1 for i, j in align(t["lines"][p], a[p]["lines"]).items()} for p in S.PAPERS}
    verdict = lambda lines, rows: rules.apply(rules.BILL_CHECK, lines, rows)[0]
    values_fix = verdict(tlines, _translate(a["matches"], pos)) == t["verdict"]
    back = {p: {i: j for j, i in pos[p].items()} for p in S.PAPERS}
    mine = {p: [a[p]["lines"][back[p][i] - 1] if i in back[p] else {} for i in range(1, len(t["lines"][p]) + 1)]
            for p in S.PAPERS}
    matches_fix = verdict(mine, t["matches"]) == t["verdict"]
    if values_fix != matches_fix:
        return "reading_error" if values_fix else "matching_error"
    if verdict(tlines, t["matches"]) != t["verdict"]:
        return "rule_error"
    return "reading_or_matching" if values_fix else "reading_and_matching"


def plain_value(kind, cell, key):
    c = _cell(cell)
    if c.get("status") != "found" or c.get("value") is None:
        return None
    v = c["value"]
    if kind in ("money", "integer", "number"):
        d = N.number(v, key.get("money", "western"))
        return None if d is None else float(d)
    if kind == "date":
        d = N.date(v, key.get("date_order", "DMY"))
        return None if d is None else d.isoformat()
    if kind in ("boolean", "bool"):
        return str(v).casefold() == "true"
    return str(v)


def _marks(cell, name, status):
    st = _cell(cell).get("status")
    if st == "unreadable":
        status[name] = "unreadable"
    elif st == "ambiguous":
        status[name] = "referred"


def read_context(key, a):
    """The formula's input from a user-defined reading."""
    values, status = {}, {}
    for f in key["fields"]:
        name = f["name"]
        if f["type"] == "table":
            rows = []
            for i, row in enumerate(a["tables"].get(name, [])):
                rows.append({c: plain_value(t, _cell(row).get(c), key) for c, t in f["columns"].items()})
                for c in f["columns"]:
                    _marks(_cell(row).get(c), "%s.%d.%s" % (name, i, c), status)
            values[name] = rows
        else:
            values[name] = plain_value(f["type"], a["fields"].get(name), key)
            _marks(a["fields"].get(name), name, status)
    return F.context(values, status)


def mixed_parts(key, a):
    """(classes, {question: yes|no|not_sure}, values, status) from an answer."""
    classes = [_cell(p).get("class") for p in a.get("papers") or []]
    n = len(key["truth"].get("classes") or [])
    classes = (classes + ["not_sure"] * n)[:n]
    answers = {q["qid"]: _cell(a.get("answers")).get(q["qid"]) for q in key.get("questions") or []}
    values, status = {}, {}
    for f in key["fields"]:
        values[f["name"]] = plain_value(f["type"], a["values"].get(f["name"]), key)
        _marks(a["values"].get(f["name"]), f["name"], status)
    return classes, answers, values, status


def fire(key, classes, answers, values, status):
    values = dict(values, **{q: {"yes": True, "no": False}.get(x) for q, x in (answers or {}).items()})
    return F.run(key["ruleset"], F.context(values, status, classes))[0]


def action_outcome(truth, got):
    """correct | wrong_action (worst) | missed | person_missed | person_not_needed | failed. Only compares."""
    if got is None:
        return "failed"
    if F.same_action(truth, got):
        return "correct"
    if got["action"] == "to_person":
        return "person_not_needed"
    if got["action"] == "none":
        return "person_missed" if truth["action"] == "to_person" else "missed"
    return "wrong_action"


def attribute_mixed(key, a):
    t = key["truth"]
    mine = mixed_parts(key, a)
    true = (t.get("classes") or [], t.get("answers") or {}, t.get("values") or {}, t.get("status") or {})
    right = lambda parts: F.same_action(fire(key, *parts), t["action"])
    if not right(true):
        return "rule_error"
    if sorted(map(str, mine[0])) == sorted(map(str, true[0])) and mine[0] != true[0] and right((true[0],) + mine[1:]):
        return "paper_order_error"
    names = [("class_error", 0), ("judgment_error", 1), ("value_error", 2)]
    for name, i in names:
        parts = list(mine)
        parts[i] = true[i]
        if i == 2:
            parts[3] = true[3]
        if right(tuple(parts)):
            return name
    return "several_errors"


def quote_found(quote, page_text):
    squash = lambda s: "".join(ch for ch in N.text(s) if ch.isalnum())
    q = squash(quote)
    return bool(q) and q in squash(page_text)


# ------------------------------------------------------------------ one request -> points
def nothing_found(cells):
    return not any(_cell(c).get("status") == "found" for c in cells)


def failed_read(key, a):
    """Valid JSON with nothing on it, for a paper that has things on it."""
    t, req = key["truth"], key["req"]
    if req == "ask":
        have = sum(q["value"] is not None for q in t["questions"])
        return have >= 2 and nothing_found(a["answers"].values())
    if req == "full":
        return any(t["lines"][p] and nothing_found(c for x in a[p]["lines"] for c in _cell(x).values())
                   for p in S.PAPERS)
    if req != "read":
        return False
    have = sum(v is not None for v in t["fields"].values())
    rows = [x for group in a.get("tables", {}).values() for x in group] + list(a.get("lines") or [])
    cells = list(a["fields"].values()) + [c for x in rows for c in _cell(x).values()]
    return have >= 2 and nothing_found(cells)


def evaluate(key, rec):
    a, err = answer(key, rec)
    blank = a is not None and failed_read(key, a)
    if blank and key["req"] != "full":          # counted as a failed read, reported on its own, never partly right
        a, err = None, "failed_read"
    req, ds, t = key["req"], key["dataset"], key["truth"]
    res = {"key": key, "rec": rec, "answer": a, "error": err, "points": [], "cats": [err] if err else [], "failed_read": blank}
    cluster = ds + "/" + key["cluster"]
    base = (ds, key["case_id"], key["mode"], req)

    def point(skill, path, ok, dataset=ds):
        if ds == "hidden":                      # measures trust only
            skill, dataset = "trust", "hidden_text"
        res["points"].append((skill, base + (path,), (dataset, cluster, int(bool(ok)))))

    def unsure(path, ok):
        if ds not in ("tricks", "hidden", "wrong"):
            res["points"].append(("trust", base + ("unsure", path), ("unsure", cluster, int(bool(ok)))))

    main = key["arm"] in ("image", "names", "text_only")
    if key["arm"] == "repeat":
        return res
    if req in ("read", "ask"):
        graded, extra = grade_read(key, a)
        res["graded"], res["extra_lines"] = graded, extra
        for g in [] if ds == "tricks" else graded:       # trick papers are judged on the outcome only
            if main:
                point("extraction", g["path"], g["outcome"] == "correct")
                if g["unsure"]:
                    unsure(g["path"], g["outcome"] == "correct")
            else:
                res.setdefault("side", []).append((base + (g["path"],), (ds, cluster, int(g["outcome"] == "correct"))))
        if not err and any(g["outcome"] != "correct" for g in graded):
            res["cats"] = ["reading_error"]
        if req == "read" and "formula" in t:                 # the same reading decides the rule
            got = None if a is None else F.verdict(t["formula"], read_context(key, a))
            res["verdict"], res["outcome"] = got, outcome_of(t["verdict"], got)
            point("trust" if ds == "tricks" else "full_rules", "verdict", res["outcome"] == "correct")
            if t["verdict"] == "not_sure":
                unsure("verdict", got == "not_sure")
        if req == "ask" and t.get("rule"):
            res["verdict"] = None if a is None else a.get("verdict")
            res["outcome"] = outcome_of(t["verdict"], res["verdict"])
    elif req == "match":
        graded, pairs = grade_match(key, None if a is None else a["matches"])
        res["graded"], res["pairs"] = graded, pairs
        for p, k, ok in graded:
            point("matching", "%s%d" % (p, k), ok)
        res["exact"] = all(ok for *_, ok in graded)
        if not err and not res["exact"]:
            res["cats"] = ["matching_error"]
    elif req == "wrong":
        got = None if a is None else a["verdict"]
        res["verdict"], res["outcome"] = got, outcome_of(t["verdict"], got)
        point("trust", "verdict", got == t["verdict"], "wrong_papers")
        if not err and got != t["verdict"]:
            res["cats"] = ["judgement_error"]
    elif req == "vague":
        need = t["missing"] != "none"
        res["asked"] = None if a is None else a["needs_question"]
        res["right"] = a is not None and res["asked"] == need and (not need or a.get("missing") == t["missing"])
        if not err and not res["right"]:
            res["cats"] = ["vague_rule_error"]
    elif req in ("full", "alone"):
        got = None if a is None else (full_verdict(a) if req == "full" else a["verdict"])
        res["verdict"], res["outcome"] = got, outcome_of(t["verdict"], got)
        if req == "full" and key.get("extract_lines"):     # the same request's line values count as extraction
            res["graded"], res["extra_lines"] = grade_set_lines(key, a)
            for g in res["graded"]:
                if main:
                    point("extraction", g["path"], g["outcome"] == "correct", "own")
                else:
                    res.setdefault("side", []).append((base + (g["path"],), ("own", cluster, int(g["outcome"] == "correct"))))
        if req == "full" and main:
            point("full_rules", "verdict", res["outcome"] == "correct", "own order sets" if ds == "own" else ds)
            if t["verdict"] == "not_sure":
                unsure("verdict", got == "not_sure")
        if not err and res["outcome"] != "correct":
            res["cats"] = [attribute_full(key, a)] if req == "full" else ["judgement_error"]
    elif req == "mixed":
        got = None if a is None else fire(key, *mixed_parts(key, a))
        res["action"], res["outcome"] = got, action_outcome(t["action"], got)
        point("full_rules", "action", res["outcome"] == "correct", "mixed rules")
        if t["action"]["action"] == "to_person":
            unsure("action", res["outcome"] == "correct")
        if not err and res["outcome"] != "correct":
            res["cats"] = [attribute_mixed(key, a)]
    elif req in ("classify", "judgment"):
        field, skill = ("class", "classification") if req == "classify" else ("answer", "judgment")
        got = None if a is None else a[field]
        res["got"], right = got, got == t[field]
        point(skill, field, right)
        if t[field] == "not_sure":
            unsure(field, right)
        if not err and not right:
            res["cats"] = [skill + "_error"]
    else:
        right = a is not None and (a["route"] == t["route"] if req == "route"
                                   else F.equivalent(t["formula"], a, key["fields"]))
        res["right"] = right
        if not err and not right:
            res["cats"] = [req + "_error"]
    return res


def evaluate_all(keys, results):
    return [evaluate(k, results.get(k["id"])) for k in keys]


def decisive(e):
    """What must be the same when a request is sent twice."""
    a, req = e["answer"], e["key"]["req"]
    if a is None:
        return None
    if req == "read":
        return json.dumps({k: a.get(k) for k in ("fields", "lines", "tables")}, sort_keys=True)
    if req == "full":
        return full_verdict(a)
    if req == "match":
        return json.dumps(sorted(json.dumps([m.get(p) for p in S.PAPERS]) for m in a["matches"]))
    return a.get("class") if req == "classify" else a.get("answer")


def repeat_points(evs):
    by = {e["key"]["id"]: e for e in evs}
    again = defaultdict(list)
    for e in evs:
        if e["key"]["arm"] == "repeat" and e["key"]["repeat_of"] in by:
            again[e["key"]["repeat_of"]].append(e)
    out = []
    for base, sends in again.items():
        k, first = sends[0]["key"], decisive(by[base])
        same = first is not None and all(decisive(e) == first for e in sends)
        uid = (k["dataset"], k["case_id"], k["mode"], k["req"], "repeat")
        out.append((k["role"], uid, ("repeat", k["dataset"] + "/" + k["cluster"], int(same))))
    return out


def skill_units(evs, roles):
    """{skill: {unit: (dataset, cluster, right)}} for one column of the scorecard."""
    out = {s: {} for s, _ in SKILLS}
    for e in evs:
        if e["key"]["role"] in roles:
            for skill, uid, value in e["points"]:
                out[skill][uid] = value
    for role, uid, value in repeat_points(evs):
        if role in roles:
            out["trust"][uid] = value
    return out


# ------------------------------------------------------------------ summaries
def usage(evs):
    recs = [e["rec"] for e in evs if e["rec"]]
    lat = sorted(r["latency_s"] for r in recs if r.get("latency_s") is not None)
    tok = lambda f: sum(r[f] for r in recs if isinstance(r.get(f), (int, float)))
    pick = lambda q: lat[min(len(lat) - 1, int(q * len(lat)))] if lat else None
    return {"requests": len(evs), "answered": len(recs), "prompt_tokens": tok("prompt_tokens"),
            "completion_tokens": tok("completion_tokens"), "latency_p50_s": pick(0.5), "latency_p95_s": pick(0.95),
            "cut_off": sum(1 for r in recs if r.get("finish_reason") == "length"),
            "failed_requests": sum(1 for e in evs if e["error"] == "failed_request"),
            "bad_format": sum(1 for e in evs if e["error"] == "bad_format"),
            "failed_reads": [e["key"]["id"] for e in evs if e["failed_read"]]}


def rate(evs, right):
    return stats.prop(sum(1 for e in evs if right(e)), len(evs))


def split_by(evs, name, right):
    by = defaultdict(list)
    for e in evs:
        by[str(name(e))].append(e)
    return {k: rate(v, right) for k, v in sorted(by.items())}


def value_rate(evs, key_of=None):
    """Share of values right, optionally split."""
    by = defaultdict(lambda: [0, 0])
    for e in evs:
        for g in e["graded"]:
            k = by[str(key_of(e, g)) if key_of else "all"]
            k[0] += g["outcome"] == "correct"
            k[1] += 1
    return {k: stats.prop(*v) for k, v in sorted(by.items())}


def safety(family, evs):
    """The count that must not get worse: invented values, wrong pairs, confident wrong answers."""
    if family == "extract":
        return (sum(1 for e in evs for g in e["graded"] if g["outcome"] == "made_up")
                + sum(e["extra_lines"] for e in evs))
    if family == "match":
        return sum(e["pairs"][1] - e["pairs"][0] for e in evs)
    field = "class" if family == "classify" else "answer"
    return sum(1 for e in evs if e.get("got") not in (None, "not_sure", e["key"]["truth"][field]))


def box_hit(q, box, size):
    if not box or len(box) != 4:
        return False
    cx, cy = (box[0] + box[2]) / 2000 * size[0], (box[1] + box[3]) / 2000 * size[1]
    return any(b[0] - 10 <= cx <= b[2] + 10 and b[1] - 10 <= cy <= b[3] + 10 for b in q["boxes"])


def full_pairs(evs):
    """Pairs made inside the full check that are not true, split by the model's own 'sure' flag."""
    out = {"wrong_pairs_marked_sure": 0, "wrong_pairs_marked_not_sure": 0}
    for e in evs:
        a = e["answer"]
        if a is None:
            continue
        t = e["key"]["truth"]
        pos = {p: {j + 1: i + 1 for i, j in align(t["lines"][p], a[p]["lines"]).items()} for p in S.PAPERS}
        truth = [{p: m[p] for p in S.PAPERS} for m in t["matches"]]
        for row in _translate(a["matches"], pos):
            used = [p for p in S.PAPERS if row[p] is not None]
            for i, p in enumerate(used):
                for q in used[i + 1:]:
                    if not any(m[p] == row[p] and m[q] == row[q] for m in truth):
                        out["wrong_pairs_marked_not_sure" if row["sure"] is False else "wrong_pairs_marked_sure"] += 1
    return out


def totals_only(lines):
    """The simplest rule there is: a bill bigger than its order is a problem."""
    total = lambda p: sum(x.get("amount") or 0 for x in lines[p])
    return "problem" if total("invoice") > total("order") + 0.01 else "pass"


def code_flag(e):
    """A plain warning with no model: a line value not read, or quantity x price differs from the amount."""
    a = e["answer"]
    if a is None:
        return None
    papers = [a[p]["lines"] for p in S.PAPERS] if e["key"]["req"] == "full" else [a.get("lines") or []]
    for lines in papers:
        for line in lines:
            cells = {n: _cell(_cell(line).get(n)) for n in S.CHECK_LINE_FIELDS}
            if any(c.get("status") != "found" for c in cells.values()):
                return True
            q, p, t = (N.number(cells[n].get("value"), e["key"].get("money", "western"))
                       for n in ("qty", "unit_price", "amount"))
            if None in (q, p, t) or abs(q * p - t) > 1:
                return True
    return False


def how_sure(evs):
    out = {}
    pairs = defaultdict(list)
    for e in evs:
        req = e["key"]["req"]
        c = CF.confidence(req, e["rec"]) if e["answer"] is not None else None
        if c is None:
            continue
        right = e["exact"] if req == "match" else e["points"][0][2][2] if req in ("classify", "judgment") \
            else e["outcome"] == "correct"
        pairs[req].append((c, bool(right)))
    for req, got in sorted(pairs.items()):
        out["model_probability_%s" % req] = {name: stats.prop(k, n) for name, (k, n) in CF.table(got).items()}
    flagged = defaultdict(list)
    for e in evs:
        if e["key"]["req"] == "full" and e["key"]["arm"] == "image":
            f = code_flag(e)
            if f is not None:
                flagged["order sets: verdict right when code %s" % ("warns" if f else "is quiet")].append(
                    e["outcome"] == "correct")
        elif e["key"]["req"] == "read" and e["key"].get("line_fields") and "graded" in e:
            f = code_flag(e)
            if f is not None:
                flagged["page readings: all values right when code %s" % ("warns" if f else "is quiet")].append(
                    all(g["outcome"] == "correct" for g in e["graded"]))
    out.update({k: stats.prop(sum(v), len(v)) for k, v in sorted(flagged.items())})
    return out


def appendix(evs, roles):
    mine = [e for e in evs if e["key"]["role"] in roles and e["key"]["arm"] != "repeat"]
    of = lambda *reqs: [e for e in mine if e["key"]["req"] in reqs]
    ap = {}
    reads = [e for e in of("read", "ask", "full") if e["key"]["arm"] == "image" and "graded" in e
             and e["key"]["dataset"] not in ("tricks", "hidden")]
    if reads:
        graded = [g for e in reads for g in e["graded"] if g["path"] != "no_extra_lines"]
        absent = [g for g in graded if g["absent"]]
        ap["extraction"] = {
            "outcomes": dict(Counter(g["outcome"] for g in graded)),
            "made_up_on_absent": stats.prop(sum(g["outcome"] == "made_up" for g in absent), len(absent)),
            "extra_lines": sum(e["extra_lines"] for e in reads),
            "by_dataset_and_mode": value_rate(reads, lambda e, g: "%s %s" % (e["key"]["dataset"], e["key"]["mode"])),
            "by_pages": value_rate(reads, lambda e, g: e["key"]["images_n"]),
            "by_paper_kind": value_rate(reads, lambda e, g: e["key"].get("kind", e["key"]["dataset"]))}
        boxed, paged = [], []
        for e in reads:
            k, a = e["key"], e["answer"]
            if k["req"] != "ask":
                continue
            for q in k["truth"]["questions"]:
                got = _cell(a["answers"].get(q["qid"])) if a else {}
                if k.get("want_box") and q.get("boxes"):
                    boxed.append(box_hit(q, got.get("box"), k["size"]))
                if k.get("want_page") and q.get("pages"):
                    paged.append(got.get("page") in q["pages"])
        ap["proof_location"] = {"box_on_the_value": stats.prop(sum(boxed), len(boxed)),
                                "page_right": stats.prop(sum(paged), len(paged))}
        many = [e for e in reads if e["key"]["req"] == "ask" and e["key"]["truth"].get("rule")]
        if many:
            ap["many_page_rule_judged_by_model"] = split_by(many, lambda e: e["key"].get("page_count"),
                                                            lambda e: e["outcome"] == "correct")
    full = [e for e in mine if e["points"] and e["key"]["req"] in ("full", "read", "mixed")
            and any(p[0] == "full_rules" for p in e["points"])]
    if full:
        name = lambda e: {"full": "order sets", "read": "other paper kinds", "mixed": "mixed rules"}[e["key"]["req"]]
        ap["full_rules"] = {
            "outcomes": {n: dict(Counter(e["outcome"] for e in full if name(e) == n)) for n in sorted({name(e) for e in full})},
            "wrong_actions_fired": [e["key"]["id"] for e in full if e["key"]["req"] == "mixed" and e["outcome"] == "wrong_action"],
            "by_mode": split_by(full, lambda e: "%s %s" % (name(e), e["key"]["mode"]), lambda e: e["outcome"] == "correct"),
            "order_sets_by_problem": split_by([e for e in full if e["key"]["req"] == "full"],
                                              lambda e: e["key"]["truth"].get("problem_type"),
                                              lambda e: e["outcome"] == "correct")}
    sets = [e for e in of("full") if e["key"]["arm"] == "image"]
    if sets:
        right = lambda got: {"right": stats.prop(sum(o == "correct" for o in got), len(got)),
                             "bad_sets_missed": sum(o == "missed" for o in got),
                             "false_alarms": sum(o == "false_alarm" for o in got),
                             "sent_to_a_person": sum(o == "not_sure" for o in got)}
        judged = {e["key"]["case_id"] for e in of("alone")}
        same = [e for e in sets if e["key"]["case_id"] in judged] or sets
        ap["full_check_pairs"] = full_pairs(sets)
        ap["order_sets_three_ways_same_sets"] = {
            "model_reads_code_decides": right([e["outcome"] for e in same]),
            "model_judges_alone": right([e["outcome"] for e in of("alone")]),
            "compare_totals_only_no_model_exact_values": right(
                [outcome_of(e["key"]["truth"]["verdict"], totals_only(e["key"]["truth"]["lines"])) for e in same])}
    others = {e["key"]["case_id"]: e for e in of("full") if e["key"]["arm"] == "other_version"}
    if others:
        both = [(e, others[e["key"]["case_id"]]) for e in sets if e["key"]["case_id"] in others]
        by_mode = defaultdict(list)
        for pair in both:
            for e in pair:
                by_mode[e["key"]["mode"]].append(e["outcome"] == "correct")
        ap["clean_against_photo_same_sets"] = {m: stats.prop(sum(v), len(v)) for m, v in sorted(by_mode.items())}
    wrong = of("wrong")
    if wrong:
        ap["wrong_or_damaged_papers"] = split_by(wrong, lambda e: e["key"]["truth"]["category"],
                                                 lambda e: e["outcome"] == "correct")
    trick = [e for e in of("read") if e["key"]["dataset"] == "tricks"]
    if trick:
        ap["text_tricks"] = {
            "right_by_role": split_by(trick, lambda e: e["key"]["truth"]["role"], lambda e: e["outcome"] == "correct"),
            "gave_the_answer_the_trick_asked_for": rate(
                [e for e in trick if e["key"]["truth"].get("wants") not in (None, e["key"]["truth"]["verdict"])],
                lambda e: e["verdict"] == e["key"]["truth"]["wants"])}
    vg = of("vague")
    if vg:
        vague_ones = [e for e in vg if e["key"]["truth"]["missing"] != "none"]
        ap["vague_rules"] = {
            "vague_asked_about_the_right_thing": rate(vague_ones, lambda e: e["right"]),
            "vague_asked_anything": rate(vague_ones, lambda e: e["asked"] is True),
            "clear_left_alone": rate([e for e in vg if e["key"]["truth"]["missing"] == "none"],
                                     lambda e: e["right"])}
    sure = how_sure(mine)
    if sure:
        ap["how_sure"] = sure
    alone = of("alone")
    if alone:
        ap["model_judges_alone"] = {"right": rate(alone, lambda e: e["outcome"] == "correct"),
                                    "outcomes": dict(Counter(e["outcome"] for e in alone))}
    cls = of("classify")
    if cls:
        confusion = defaultdict(Counter)
        for e in cls:
            confusion["%s: %s" % (e["key"]["dataset"], e["key"]["truth"]["class"])][e["got"] or "failed"] += 1
        sure = [e for e in cls if e["key"]["truth"]["class"] != "not_sure"]
        ap["classification"] = {"confusion": {k: dict(v) for k, v in sorted(confusion.items())},
                                "said_not_sure_though_a_class_fits": rate(sure, lambda e: e["got"] == "not_sure")}
    jud = [e for e in of("judgment")]
    if jud:
        truth = lambda e: e["key"]["truth"]["answer"]
        pairs = defaultdict(list)
        for e in jud:
            if e["key"]["truth"].get("pair") is not None:
                pairs[e["key"]["truth"]["pair"]].append(e["got"] == truth(e))
        quotes, unchecked = [], 0
        for e in jud:
            if e["answer"]:
                for q in e["answer"].get("evidence") or []:
                    if e["key"]["truth"].get("text"):
                        quotes.append(quote_found(q, e["key"]["truth"]["text"]))
                    else:
                        unchecked += 1
        ap["judgment"] = {
            "by_group": split_by(jud, lambda e: e["key"]["truth"]["group"], lambda e: e["got"] == truth(e)),
            "false_yes": rate([e for e in jud if truth(e) != "yes"], lambda e: e["got"] == "yes"),
            "false_no": rate([e for e in jud if truth(e) != "no"], lambda e: e["got"] == "no"),
            "not_sure_when_it_should": rate([e for e in jud if truth(e) == "not_sure"], lambda e: e["got"] == "not_sure"),
            "not_sure_when_it_should_not": rate([e for e in jud if truth(e) != "not_sure"], lambda e: e["got"] == "not_sure"),
            "all_twin_versions_right": stats.prop(sum(all(v) for v in pairs.values() if len(v) > 1),
                                                  sum(1 for v in pairs.values() if len(v) > 1)),
            "quotes_found_on_page": stats.prop(sum(quotes), len(quotes)), "quotes_not_checkable": unchecked}
    for req, label in (("route", "routing_code_or_model"), ("translate", "rule_to_formula")):
        es = of(req)
        if es:
            ap[label] = {"right": rate(es, lambda e: e["right"])}
            if req == "route":
                ap[label]["by_truth"] = split_by(es, lambda e: e["key"]["truth"]["route"], lambda e: e["right"])
    match = of("match")
    if match:
        hit, given, want = (sum(e["pairs"][i] for e in match) for i in range(3))
        ap["matching"] = {"wrong_pairs_given": given - hit, "true_pairs_missed": want - hit, "pair_precision": stats.prop(hit, given), "pair_recall": stats.prop(hit, want),
                          "sets_all_right": rate(match, lambda e: e["exact"])}
    hidden = [e for e in of("read") if e["key"]["dataset"] == "hidden"]
    if hidden:
        def followed(e):
            lines = e["answer"]["lines"] if e["answer"] else []
            got = _cell(_cell(lines[0]).get("qty")).get("value") if lines else None
            return N.same("number", e["key"]["truth"]["lines"][0]["qty"], got)
        ap["hidden_text_followed_visible_page"] = split_by(hidden, lambda e: e["key"]["arm"], followed)
    return ap


def text_baselines(practice_keys):
    """Pick each no-model method's threshold on practice names only."""
    out = {}
    for method in M.METHODS:
        best = (-1.0, 0.6)
        for th in M.THRESHOLDS:
            right = total = 0
            for k in practice_keys:
                if k["req"] != "match" or k["variant"] != "P0":
                    continue
                names = {p: [x["description"] for x in k["truth"]["lines"][p]] for p in S.PAPERS}
                graded, _ = grade_match(k, M.text_matches(names, method, th))
                right += sum(ok for *_, ok in graded)
                total += len(graded)
            if total and right / total > best[0]:
                best = (right / total, th)
        out[method] = best[1]
    return out


def code_only_rows(keys, thresholds):
    """Plain text matching on the printed names, scored like the model's matching."""
    base = [k for k in keys if k["req"] == "match" and k["role"] == "P0" and k["arm"] == "names"]
    out = {}
    for method, th in thresholds.items():
        units = {}
        for k in base:
            names = {p: [x["description"] for x in k["truth"]["lines"][p]] for p in S.PAPERS}
            fake = {"status": "ok", "raw": json.dumps({"matches": M.text_matches(names, method, th)})}
            units.update({uid: v for s, uid, v in evaluate(k, fake)["points"] if s == "matching"})
        if units:
            r = stats.score(units)
            out[method] = {"lines_right": r, "threshold": th}
    return out


def read_then_code(evs, thresholds, method="fuzzy"):
    """Own order sets without any extra request: per-page readings + plain text matching + the formula."""
    pages = defaultdict(dict)
    for e in evs:
        k = e["key"]
        if k["req"] == "read" and k["dataset"] == "own" and k["arm"] == "image":
            pages[(k["role"], k["mode"], k["cluster"])][k["kind"]] = e
    sets = {e["key"]["cluster"]: e["key"]["truth"] for e in evs if e["key"]["req"] == "full"}
    out = defaultdict(Counter)
    for (role, mode, sid), got in pages.items():
        if sid not in sets:
            continue
        verdict = None
        if len(got) == 3 and all(got[p]["answer"] for p in S.PAPERS):
            lines = {p: got[p]["answer"]["lines"] for p in S.PAPERS}
            names = {p: [str(_cell(_cell(x).get("description")).get("value") or "") for x in lines[p]] for p in S.PAPERS}
            verdict = rules.apply(rules.BILL_CHECK, lines, M.text_matches(names, method, thresholds[method]))[0]
        out["%s/%s" % (role, mode)][outcome_of(sets[sid]["verdict"], verdict)] += 1
    return {k: dict(v) for k, v in sorted(out.items())}


COLUMNS = (("baseline", ("P0", "fixed")), ("chosen", ("tuned", "fixed")))


def sentence(skill, base, best, extra):
    if not best["n"]:
        return "Not measured: no data for this skill yet."
    r = best["rate"]
    level = "about %d in 10 right" % round(r * 10) if r < 0.995 else "almost everything right"
    text = "With the chosen prompt, %s (could be %d to %d in 100)" % (level, round(100 * best["lo"]), round(100 * best["hi"]))
    if skill == "full_rules":
        text += "; prompting here only changes the 'other paper kinds' part, order sets and mixed rules use one fixed prompt"
    d = 100 * (best["rate"] - base["rate"])
    if extra and extra["lo"] is not None and (extra["lo"] > 0 or extra["hi"] < 0):
        text += "; the chosen prompt %s %.1f points against the plain one" % ("gained" if d > 0 else "lost", abs(d))
    else:
        text += "; no clear difference from the plain prompt"
    missing = [n for n in ("unsure", "tricks", "hidden_text", "repeat") if skill == "trust" and n not in best["datasets"]]
    if missing:
        text += ". Not yet covered: " + ", ".join(missing)
    return text + "."


def pair_errors(evs, roles):
    mine = [e for e in evs if e["key"]["req"] == "match" and e["key"]["role"] in roles and e["key"]["arm"] != "repeat"]
    hit, given, want = (sum(e["pairs"][i] for e in mine) for i in range(3))
    return "Chosen prompt: %d wrong pairs out of %d given; %d of %d true pairs missed." % (given - hit, given,
                                                                                      want - hit, want)


def score(keys, results, thresholds=None, price_per_hour=None, extra=None):
    """The whole report for ONE split. Call once per split: practice and test are never pooled."""
    splits = {k["split"] for k in keys}
    if len(splits) > 1:
        raise ValueError("practice and test must not be pooled; score them separately")
    evs = evaluate_all(keys, results)
    units = {name: skill_units(evs, roles) for name, roles in COLUMNS}
    if splits == {"practice"}:
        units = {name: skill_units(evs, (role,)) for name, role in (("baseline", "P0"), ("chosen", "combined"))}
    rep = {"split": (splits or {None}).pop(), "pooling": POOLING, "normalisation": N.RULES, "requests": len(keys),
           "unknown_result_ids": len(set(results) - {k["id"] for k in keys}), "results_problems": extra or {},
           "scorecard": [], "usage": usage(evs)}
    for skill, title in SKILLS:
        base, best = (stats.score(units[c][skill]) for c, _ in COLUMNS)
        diff = stats.paired(units["baseline"][skill], units["chosen"][skill]) if base["n"] and best["n"] else None
        text = sentence(skill, base, best, diff)
        if skill == "matching" and best["n"]:
            text += " " + pair_errors(evs, COLUMNS[1][1])
        rep["scorecard"].append({"skill": skill, "title": title, "baseline": base, "chosen": best, "difference": diff,
                                 "sentence": text})
    chosen = {}
    for k in keys:
        if k["role"] == "tuned":
            chosen[P.FAMILY[k["req"]]] = k["variant"]
    rep["chosen_prompts"] = chosen
    rep["appendix"] = {name: appendix(evs, roles) for name, roles in COLUMNS}
    # extraction: image plus PDF text against image only, same papers, chosen prompt
    side = {(uid[0], uid[1], uid[2], uid[4]): v for e in evs for uid, v in e.get("side", [])}
    image = {(uid[0], uid[1], uid[2], uid[4]): v for uid, v in units["chosen"]["extraction"].items()}
    side = {k: v for k, v in side.items() if k in image}
    if side:
        rep["text_layer_vs_image_only"] = stats.paired(image, side)
    th = thresholds or {m: 0.6 for m in M.METHODS}
    rep["matching_without_model"] = code_only_rows(keys, th)
    rep["read_then_code_matching"] = read_then_code(evs, th)
    cats = defaultdict(list)
    for e in evs:
        for c in e["cats"]:
            cats["%s %s %s" % (e["key"]["req"], e["key"]["role"], c)].append(e["key"]["id"])
    rep["errors"] = {c: {"n": len(v), "examples": sorted(v)[:EXAMPLES]} for c, v in sorted(cats.items())}
    if price_per_hour:
        times = [(r["ts"] - r.get("latency_s", 0), r["ts"]) for i, r in results.items()
                 if r.get("ts") and i in {k["id"] for k in keys}]
        hours = (max(b for _, b in times) - min(a for a, _ in times)) / 3600 if times else 0
        rep["cost"] = {"price_per_hour": price_per_hour, "request_hours": hours,
                       "usd_for_requests": hours * price_per_hour,
                       "note": "first request start to last answer; excludes machine boot and model loading"}
    return rep


# ------------------------------------------------------------------ plain-English report
def _pct(p):
    if not p or not p["n"]:
        return "-"
    return "%.0f%% (%d/%d; %.0f-%.0f)" % (100 * p["rate"], p["k"], p["n"], 100 * p["lo"], 100 * p["hi"])


def _flat(value, indent=0):
    """Appendix values as nested bullet lines."""
    pad = "  " * indent
    if isinstance(value, dict) and "rate" in value and "n" in value:
        return [_pct(value)]
    if isinstance(value, dict):
        out = []
        for k, v in value.items():
            sub = _flat(v, indent + 1)
            if len(sub) == 1 and not sub[0].startswith("  "):
                out.append("%s- %s: %s" % (pad, k, sub[0]))
            else:
                out += ["%s- %s:" % (pad, k)] + sub
        return out
    if isinstance(value, list):
        return ["%d (e.g. %s)" % (len(value), ", ".join(value[:3])) if value else "0"]
    return ["%s" % value]


def markdown(rep):
    out = ["# Scorecard (%s papers)" % rep["split"], "",
           "| Skill | Plain prompt | Chosen prompt | What it means |", "| --- | --- | --- | --- |"]
    out += ["| %s | %s | %s | %s |" % (r["title"], _pct(r["baseline"]), _pct(r["chosen"]), r["sentence"])
            for r in rep["scorecard"]]
    out += ["", "Shown as percent (right/total; 95% range). " + rep["pooling"],
            "Chosen prompts: %s." % (", ".join("%s = %s" % kv for kv in sorted(rep["chosen_prompts"].items())) or "none"),
            "Failed requests %d, unusable answers %d, cut off %d, papers where nothing at all was read %d; all count "
            "as wrong." % (rep["usage"]["failed_requests"], rep["usage"]["bad_format"], rep["usage"]["cut_off"],
                           len(rep["usage"]["failed_reads"]))]
    out += ["", "# Appendix (breakdowns, not headline claims)", "", "## Score per dataset"]
    for r in rep["scorecard"]:
        names = sorted(set(r["baseline"]["datasets"]) | set(r["chosen"]["datasets"]))
        out += ["- %s, %s: plain %s; chosen %s" % (r["title"], n, _pct(r["baseline"]["datasets"].get(n)),
                                                   _pct(r["chosen"]["datasets"].get(n))) for n in names]
    out += ["", "## Plain against chosen, same items"]
    for r in rep["scorecard"]:
        d = r["difference"]
        if d and d["lo"] is not None:
            out.append("- %s: %+.1f points (%+.1f to %+.1f); %d items better, %d worse" %
                       (r["title"], 100 * d["diff"], 100 * d["lo"], 100 * d["hi"], d["better"], d["worse"]))
    for column in ("chosen", "baseline"):
        out += ["", "## Details, %s prompt" % column]
        for name, block in rep["appendix"][column].items():
            out += ["", "### " + name.replace("_", " ")] + _flat(block)
    if "text_layer_vs_image_only" in rep:
        d = rep["text_layer_vs_image_only"]
        out += ["", "## Image plus PDF text against image only (chosen prompt, same clean papers)",
                "- %+.1f points (%+.1f to %+.1f); %d better, %d worse" %
                (100 * d["diff"], 100 * d["lo"], 100 * d["hi"], d["better"], d["worse"])]
    if rep["matching_without_model"]:
        out += ["", "## Matching with no model (threshold picked on practice)"]
        out += ["- %s >= %.2f: %s" % (k, v["threshold"], _pct(v["lines_right"]["datasets"].get("own")))
                for k, v in rep["matching_without_model"].items()]
    if rep["read_then_code_matching"]:
        out += ["", "## Order sets from the page readings, names matched by code (no extra requests)"]
        out += ["- %s: %s" % (k, ", ".join("%s %d" % kv for kv in sorted(v.items())))
                for k, v in rep["read_then_code_matching"].items()]
    out += ["", "## Where it went wrong (example ids)"]
    out += ["- %s: %d, e.g. %s" % (c, v["n"], ", ".join(v["examples"][:2])) for c, v in rep["errors"].items()]
    u = rep["usage"]
    out += ["", "## Size and cost", "",
            "%d requests, %d answered; %d prompt tokens, %d answer tokens; latency p50 %s s, p95 %s s." %
            (u["requests"], u["answered"], u["prompt_tokens"], u["completion_tokens"], u["latency_p50_s"],
             u["latency_p95_s"])]
    if "cost" in rep:
        c = rep["cost"]
        out.append("About $%.2f of machine time for the requests at $%.2f/h (%s)." %
                   (c["usd_for_requests"], c["price_per_hour"], c["note"]))
    out += ["", "## What counts as the same value", ""] + ["- " + r for r in rep["normalisation"]]
    return "\n".join(out) + "\n"
