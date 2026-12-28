"""Three-valued formulas (True / False / None = not sure), compatible with data_general, plus classes, paper
order and prioritised rules with actions. Nothing is ever sent: an action is only returned and recorded.

Expressions: {"and"|"or": [..]}, {"not": x}, {"if": [cond, then]}, {"present"|"missing"|"is_true": ref},
{"eq"|"le"|"lt"|"ge"|"gt": [a, b], "allow"?: {"abs", "pct"}}, {"in": [a, list]}
Values: {"const"}, {"field"}, {"col"}, {"days": [from, to]}, {"add"|"sub"|"mul": [..]},
{"sum": {"table", "col"}}, {"count": {"table", "where"?}}
Classes and order (papers in upload order, numbered from 1):
  {"class_is": "name"}  any paper has this class;  {"class_of": n}  class of paper n;
  {"comes_before": [a, b]}  the first paper of class a comes before the first of class b.
Ruleset: {"rules": [{"id", "priority", "when", "then": {"action", "target"}, "else"?}], "default": {"action": "none"}}
Rules are tried by priority (1 first). True -> its 'then'. False -> its 'else' if it has one, else next rule.
None -> {"action": "to_person"}: a higher rule may or may not apply, so a person decides."""
import datetime as dt
from decimal import Decimal, InvalidOperation

TO_PERSON = {"action": "to_person"}
NONE = {"action": "none"}


class Bad(ValueError):
    """The formula itself is malformed."""


def D(x):
    return Decimal(str(x))


def context(values=None, status=None, classes=None):
    """values: {name: value | [row dicts]}; status: {name or table.i.col: "unreadable"|"referred"}."""
    flat, rows = {}, {}
    for k, v in (values or {}).items():
        if isinstance(v, list):
            rows[k] = len(v)
            for i, row in enumerate(v):
                for c, x in row.items():
                    flat["%s.%d.%s" % (k, i, c)] = x
        else:
            flat[k] = v
    return {"values": flat, "status": dict(status or {}), "rows": rows, "classes": list(classes or [])}


def _known(c):
    return c not in (None, "", "not_sure")


def val(n, C, row=None):
    (op, a), = n.items()
    if op == "const":
        return a
    if op in ("field", "col"):
        return C["values"].get(a if op == "field" else "%s.%s" % (row, a))
    if op == "class_of":
        c = C["classes"][a - 1] if 0 < a <= len(C["classes"]) else None
        return c if _known(c) else None
    if op == "days":
        x, y = val(a[0], C, row), val(a[1], C, row)
        if x is None or y is None:
            return None
        return (dt.date.fromisoformat(y) - dt.date.fromisoformat(x)).days
    if op in ("add", "sub", "mul"):
        xs = [val(q, C, row) for q in a]
        if any(q is None for q in xs):
            return None
        xs = [D(q) for q in xs]
        return float(sum(xs) if op == "add" else xs[0] - xs[1] if op == "sub" else xs[0] * xs[1])
    if op == "sum":
        if a["table"] not in C["rows"]:
            return None
        xs = [C["values"].get("%s.%d.%s" % (a["table"], i, a["col"])) for i in range(C["rows"][a["table"]])]
        return None if any(q is None for q in xs) else float(sum(D(q) for q in xs))
    if op == "count":
        if a["table"] not in C["rows"]:
            return None
        total = 0
        for i in range(C["rows"][a["table"]]):
            v = ev(a["where"], C, "%s.%d" % (a["table"], i)) if "where" in a else True
            if v is None:
                return None
            total += v
        return total
    raise Bad("unknown value operator " + op)


def ev(n, C, row=None):
    (op, a), = ((k, v) for k, v in n.items() if k != "allow")
    if op in ("and", "or"):
        xs = [ev(q, C, row) for q in a]
        stop = op == "or"
        return stop if stop in xs else None if None in xs else not stop
    if op == "not":
        x = ev(a, C, row)
        return None if x is None else not x
    if op == "if":
        return ev({"or": [{"not": a[0]}, a[1]]}, C, row)
    if op == "class_is":
        if a in C["classes"]:
            return True
        return None if not C["classes"] or any(not _known(c) for c in C["classes"]) else False
    if op == "comes_before":
        if not C["classes"] or any(not _known(c) for c in C["classes"]):
            return None
        if a[0] not in C["classes"] or a[1] not in C["classes"]:
            return False
        return C["classes"].index(a[0]) < C["classes"].index(a[1])
    if op in ("present", "missing"):
        key = a["field"] if "field" in a else "%s.%s" % (row, a["col"])
        st = C["status"].get(key)
        if st == "referred":
            return None
        has = st == "unreadable" or C["values"].get(key) not in (None, "")
        return has if op == "present" else not has
    if op == "is_true":
        v = val(a, C, row)
        return None if v is None else bool(v)
    if op == "in":
        x, lst = val(a[0], C, row), val(a[1], C, row)
        if x is None or lst is None:
            return None
        items = lst if isinstance(lst, list) else [s.strip() for s in str(lst).split(",")]
        return str(x).strip().casefold() in [str(i).strip().casefold() for i in items]
    if op not in ("eq", "le", "lt", "ge", "gt"):
        raise Bad("unknown operator " + op)
    x, y = val(a[0], C, row), val(a[1], C, row)
    if x is None or y is None:
        return None
    if isinstance(x, str) and len(x) == 10 and x[4:5] == "-":
        x, y = dt.date.fromisoformat(x).toordinal(), dt.date.fromisoformat(str(y)).toordinal()
    if isinstance(x, str) or isinstance(y, str):
        if op != "eq":
            raise Bad("text can only be compared with eq")
        return str(x).strip().casefold() == str(y).strip().casefold()
    al = n.get("allow") or {}
    x, y = D(x), D(y)
    tol = D(al.get("abs", 0)) + abs(y) * D(al.get("pct", 0)) / 100
    if op == "eq":
        return abs(x - y) <= tol
    return {"le": x <= y + tol, "lt": x < y + tol, "ge": x >= y - tol, "gt": x > y - tol}[op]


def evaluate(expr, C):
    """True / False / None; a value that cannot be used (bad date, text where a number is needed) gives None."""
    try:
        return ev(expr, C)
    except Bad:
        raise
    except (ValueError, TypeError, InvalidOperation):
        return None


def verdict(expr, C):
    return {True: "pass", False: "problem", None: "not_sure"}[evaluate(expr, C)]


def run(ruleset, C):
    """(action dict, id of the deciding rule or None)."""
    for rule in sorted(ruleset["rules"], key=lambda r: (r.get("priority", 0), r.get("id", ""))):
        got = evaluate(rule["when"], C)
        if got is None:
            return dict(TO_PERSON), rule.get("id")
        if got:
            return dict(rule["then"]), rule.get("id")
        if "else" in rule:
            return dict(rule["else"]), rule.get("id")
    return dict(ruleset.get("default") or NONE), None


def same_action(a, b):
    norm = lambda x: (x.get("action"), str(x.get("target") or "").strip().casefold())
    return norm(a) == norm(b)


# ------------------------------------------------------------------ equivalence of two formulas
def _constants(node, out):
    if isinstance(node, dict):
        for k, v in node.items():
            if k == "const":
                out.extend(v if isinstance(v, list) else [v])
            elif k in ("class_is",):
                out.append(v)
            elif k == "comes_before":
                out.extend(v)
            else:
                _constants(v, out)
    elif isinstance(node, list):
        for v in node:
            _constants(v, out)


def _draw(kind, consts, rng):
    nums = [c for c in consts if isinstance(c, (int, float)) and not isinstance(c, bool)]
    texts = [c for c in consts if isinstance(c, str)]
    if kind == "date":
        base = dt.date(2026, 3, 1)
        anchors = [dt.date.fromisoformat(c) for c in texts if len(c) == 10 and c[4:5] == "-"] + [base]
        offsets = [0, 1, -1] + [int(n) + d for n in nums for d in (-1, 0, 1)] + [rng.randint(-60, 60)]
        return str(rng.choice(anchors) + dt.timedelta(days=rng.choice(offsets)))
    if kind == "boolean":
        return rng.random() < 0.5
    if kind in ("money", "integer", "number"):
        base = rng.choice(nums + [0, 1, 2, 5, 10, 100, 1000])
        v = base * rng.choice([1, 1, 1, 0.5, 2, 0.9, 1.1, 1.01]) + rng.choice([0, 0, 0, 1, -1, 0.01, -0.01])
        return int(round(v)) if kind == "integer" else round(v, 2)
    return rng.choice(texts + ["Yes", "No", "alpha", "beta"])


def random_context(fields, formulas, rng):
    consts = []
    for f in formulas:
        _constants(f, consts)
    values, status = {}, {}
    for f in fields:
        if f["type"] == "table":
            values[f["name"]] = [{c: _draw(t, consts, rng) for c, t in f["columns"].items()}
                                 for _ in range(rng.randint(0, 4))]
        elif rng.random() < 0.06:
            values[f["name"]] = None
            if rng.random() < 0.5:
                status[f["name"]] = rng.choice(["unreadable", "referred"])
        else:
            values[f["name"]] = _draw(f["type"], consts, rng)
    classes = [c for c in consts if isinstance(c, str)]
    rng.shuffle(classes)
    return context(values, status, classes[:rng.randint(1, 3)])


def equivalent(truth, got, fields, n=500, seed=3):
    """True if both give the same outcome on every one of n drawn value sets. truth/got: an expression or a ruleset."""
    import random
    rng = random.Random(seed)
    is_rules = "rules" in truth
    if not isinstance(got, dict) or ("rules" in got) != is_rules:
        return False
    exprs = lambda f: [r["when"] for r in f["rules"]] if is_rules else [f]
    try:
        for _ in range(n):
            C = random_context(fields, exprs(truth) + exprs(got), rng)
            if is_rules:
                if not same_action(run(truth, C)[0], run(got, C)[0]):
                    return False
            elif evaluate(truth, C) != evaluate(got, C):
                return False
    except (Bad, KeyError, TypeError, ValueError, AttributeError, IndexError, InvalidOperation):
        return False
    return True
