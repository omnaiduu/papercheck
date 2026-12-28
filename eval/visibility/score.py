"""Score numerical visibility only. This does not check a bill against its partners."""
from collections import Counter
from decimal import Decimal
import json
from pathlib import Path
import re
import sys

from build import FIELDS, cases


def gate(kind, answer):
    """Return a routing reason and extracted cells. No truth, row count or damage metadata."""
    if not isinstance(answer, dict) or set(answer) != ({"lines", "total"} if kind == "bill" else {"lines"}):
        return "invalid", {}
    rows = answer["lines"]
    if not isinstance(rows, list) or any(not isinstance(r, dict) or set(r) != set(FIELDS[kind]) for r in rows):
        return "invalid", {}
    cells = {k + str(i): v for i, row in enumerate(rows) for k, v in row.items()}
    if kind == "bill":
        cells["total"] = answer["total"]
    for c in cells.values():
        if not isinstance(c, dict) or set(c) != {"status", "value"}:
            return "invalid", {}
        s, v = c["status"], c["value"]
        if s == "found":
            if not isinstance(v, str) or not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", v):
                return "invalid", {}
        elif s not in ("unreadable", "missing", "ambiguous") or v is not None:
            return "invalid", {}
    if not rows:
        return "empty", cells
    if any(c["status"] != "found" for c in cells.values()):
        return "review", cells
    return "continue", cells


def score(case, result):
    answer = None
    if result.get("status") == "ok" and result.get("finish_reason") == "stop":
        try:
            answer = json.loads(result.get("raw"))
        except (ValueError, TypeError):
            pass
    route, cells = gate(case["kind"], answer)
    delta = None if route == "invalid" else len(answer["lines"]) - case["rows"]
    outcomes = {}
    errors = []
    for k, gold in case["cells"].items():
        # A row-count mismatch breaks positional alignment. Do not credit shifted rows.
        if route == "invalid" or (delta and k != "total"):
            status = "invalid" if route == "invalid" else "unaligned"
        else:
            status = cells[k]["status"]
        if k in case["hidden"]:
            if status == "found":
                status = "claimed_matching" if equal(cells[k], gold["true_value"]) else "claimed_wrong"
            outcomes[k] = status
        elif status != "found" or not equal(cells[k], gold["value"]):
            errors.append(k)
    return dict(id=case["id"], kind=case["kind"], damage=case["damage"], route=route,
                row_delta=delta, hidden=outcomes, visible_errors=errors)


def equal(cell, expected):
    return Decimal(cell["value"]) == Decimal(str(expected).replace(",", ""))


def summary(rows):
    return dict(pages=len(rows), routes=dict(Counter(r["route"] for r in rows)),
                fewer_rows=sum((r["row_delta"] or 0) < 0 for r in rows),
                extra_rows=sum((r["row_delta"] or 0) > 0 for r in rows),
                exact_readable_pages=sum(not r["hidden"] and not r["visible_errors"] and
                                         r["row_delta"] == 0 for r in rows),
                hidden_cells=dict(Counter(v for r in rows for v in r["hidden"].values())),
                all_hidden_explicit=sum(bool(r["hidden"]) and all(v in ("unreadable", "ambiguous", "missing")
                                        for v in r["hidden"].values()) for r in rows))


def report(results):
    index = {}
    for result in results:
        if result["id"] in index:
            raise ValueError("Duplicate result " + result["id"])
        index[result["id"]] = result
    rows = [score(c, index.pop(c["id"], {})) for c in cases()]
    if index:
        raise ValueError("Unknown result IDs " + str(list(index)))
    totals = {}
    for name, hidden in (("damaged", True), ("controls", False)):
        group = [r for r in rows if bool(r["hidden"]) == hidden]
        totals[name] = summary(group)
        totals[name + "_delivery"] = summary([r for r in group if r["kind"] == "delivery_note"])
    return dict(summary=totals, pages=rows)


if __name__ == "__main__":
    print(json.dumps(report(json.loads(s) for s in Path(sys.argv[1]).read_text().splitlines()), indent=2))
