"""The saved formula and the code that applies it. The model never decides the verdict here.

A formula is JSON: the paper being checked, the partner papers each of its lines must have, comparisons with those
partners, and self-checks whose failure means 'not sure' (the reading is doubtful).
Values arrive as cells {status, value}. Result: ("pass"|"problem"|"not_sure", [reasons])."""
from decimal import Decimal

from . import normalize as N

BILL_CHECK = {
    "name": "bill agrees with order and delivery",
    "check": "invoice",
    "partners": {"order": "billed_not_ordered", "delivery_note": "billed_not_delivered"},
    "compare": [
        {"id": "billed_over_delivered", "left": "invoice.qty", "op": "<=", "right": "delivery_note.qty"},
        {"id": "price_raised", "left": "invoice.unit_price", "op": "<=", "right": "order.unit_price"},
    ],
    "self_checks": [{"multiply": ["qty", "unit_price"], "equals": "amount", "tolerance": "0.01"}],
}
OPS = {"<=": lambda a, b: a <= b, ">=": lambda a, b: a >= b, "==": lambda a, b: a == b}


def value(line, name):
    c = (line or {}).get(name)
    if not isinstance(c, dict) or c.get("status") != "found":
        return None
    return N.number(c.get("value"))


def apply(formula, papers, matches):
    """papers: {paper: [line, ...]}; matches: [{paper: line number or None, sure?}]."""
    target = formula["check"]
    lines = papers.get(target) or []
    if not lines:
        return "not_sure", ["no lines read on " + target]
    for row in matches:          # line numbers start at 1; a row pointing outside a paper voids the whole matching
        for paper, k in row.items():
            if paper != "sure" and k is not None and not 1 <= k <= len(papers.get(paper) or []):
                return "not_sure", ["a match row points at a line that does not exist"]
    problems, doubts = [], []
    used = {}
    for n, line in enumerate(lines, 1):
        rows = [m for m in matches if m.get(target) == n]
        if len(rows) > 1:
            doubts.append("line %d matched twice" % n)
            continue
        row = rows[0] if rows else {}
        if row.get("sure") is False:
            doubts.append("line %d match not certain" % n)
            continue
        partner = {}
        for paper, problem in formula["partners"].items():
            k = row.get(paper)
            if k is None:
                problems.append("%s: line %d" % (problem, n))
            elif not 1 <= k <= len(papers.get(paper) or []):
                doubts.append("line %d points at a line that does not exist" % n)
            elif (paper, k) in used:
                doubts.append("%s line %d used twice" % (paper, k))
            else:
                used[(paper, k)] = n
                partner[paper] = papers[paper][k - 1]
        for check in formula["compare"]:
            (lp, lf), (rp, rf) = check["left"].split("."), check["right"].split(".")
            if rp not in partner:
                continue
            a, b = value(line, lf), value(partner[rp], rf)
            if a is None or b is None:
                doubts.append("line %d: value needed for %s not read" % (n, check["id"]))
            elif not OPS[check["op"]](a, b):
                problems.append("%s: line %d" % (check["id"], n))
        for sc in formula.get("self_checks", []):
            vals = [value(line, f) for f in sc["multiply"]]
            total = value(line, sc["equals"])
            if total is not None and None not in vals and abs(vals[0] * vals[1] - total) > Decimal(sc["tolerance"]):
                problems_here = any(p.endswith("line %d" % n) for p in problems)
                if not problems_here:
                    doubts.append("line %d: qty x price does not equal amount" % n)
    if problems:
        return "problem", problems + doubts
    if doubts:
        return "not_sure", doubts
    return "pass", []


def cells(line):
    """Truth line (plain values) -> the cell form answers use."""
    return {k: {"status": "missing" if v is None else "found", "value": v} for k, v in line.items()}
