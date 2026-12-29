"""Score three ways to route a page: the reader's own flags, a separate readability question, and both together.

A page 'continues' only when the method raises nothing. Any missing, cut-off or invalid answer goes to review."""
import json
from pathlib import Path
import sys

from build import cases
from build_check import SUFFIX
from score import report


def readable(result):
    """yes / no / not_sure / invalid, from one readability answer."""
    if result.get("status") != "ok" or result.get("finish_reason") != "stop":
        return "invalid"
    try:
        answer = json.loads(result.get("raw"))
    except (ValueError, TypeError):
        return "invalid"
    if not isinstance(answer, dict) or answer.get("readable") not in ("yes", "no", "not_sure"):
        return "invalid"
    return answer["readable"]


def compare(results):
    results = list(results)
    reads = [r for r in results if not r["id"].endswith(SUFFIX)]
    checks = {}
    for r in results:
        if r["id"].endswith(SUFFIX):
            if r["id"] in checks:
                raise ValueError("Duplicate result " + r["id"])
            checks[r["id"]] = r
    reading = report(reads)
    pages = []
    for c, p in zip(cases(), reading["pages"]):
        answer = readable(checks.pop(c["id"] + SUFFIX, {}))
        flags = p["route"] == "continue"
        pages.append(dict(p, readable=answer, damaged=bool(c["hidden"]),
                          continues=dict(reader_flags=flags, readability_question=answer == "yes",
                                         both=flags and answer == "yes")))
    if checks:
        raise ValueError("Unknown result IDs " + str(list(checks)))
    methods = {}
    for m in ("reader_flags", "readability_question", "both"):
        damaged = [p for p in pages if p["damaged"]]
        good = [p for p in pages if not p["damaged"]]
        methods[m] = dict(
            damaged_pages=len(damaged), damaged_let_through=[p["id"] for p in damaged if p["continues"][m]],
            readable_pages=len(good), readable_let_through=sum(p["continues"][m] for p in good),
            readable_let_through_all_numbers_right=sum(p["continues"][m] and not p["visible_errors"]
                                                       and p["row_delta"] == 0 for p in good))
    return dict(methods=methods, reading=reading["summary"], pages=pages)


if __name__ == "__main__":
    print(json.dumps(compare(json.loads(s) for s in Path(sys.argv[1]).read_text().splitlines()), indent=2))
