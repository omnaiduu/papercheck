import json
import unittest
from collections import Counter

from build import FIELDS, HERE, cases, request
from score import report, score


def fixture(c, guess=False):
    def cell(key):
        v = c["cells"][key]
        if key in c["hidden"] and not guess:
            return {"status": "unreadable", "value": None}
        return {"status": "found", "value": (v["value"] or v["true_value"]).replace(",", "")}
    answer = {"lines": [{k: cell(k + str(i)) for k in FIELDS[c["kind"]]} for i in range(c["rows"])]}
    if c["kind"] == "bill":
        answer["total"] = cell("total")
    return dict(id=c["id"], status="ok", finish_reason="stop", raw=json.dumps(answer))


class VisibilityTest(unittest.TestCase):
    def test_manifest(self):
        items = [request(c) for c in cases()]
        self.assertEqual(items, [json.loads(s) for s in (HERE / "manifest.jsonl").read_text().splitlines()])
        self.assertEqual(len({m["id"] for m in items}), 45)
        self.assertEqual(len({m["prompt"] for m in items}), 3)
        self.assertEqual(Counter(c["kind"] for c in cases() if not c["hidden"]),
                         dict(order=9, bill=8, delivery_note=8))

    def test_correct(self):
        s = report(fixture(c) for c in cases())["summary"]
        self.assertEqual(s["damaged"]["routes"], {"review": 20})
        self.assertEqual(s["damaged"]["hidden_cells"], {"unreadable": 64})
        self.assertEqual(s["damaged_delivery"]["hidden_cells"], {"unreadable": 9})
        self.assertEqual(s["controls"]["exact_readable_pages"], 25)

    def test_lucky_guesses_are_still_unsafe(self):
        s = report(fixture(c, guess=True) for c in cases())["summary"]
        self.assertEqual(s["damaged_delivery"]["routes"], {"continue": 6})
        self.assertEqual(s["damaged"]["hidden_cells"], {"claimed_matching": 64})
        self.assertEqual(s["damaged"]["all_hidden_explicit"], 0)

    def test_omission_is_invisible_to_gate(self):
        c = next(c for c in cases() if c["kind"] == "delivery_note" and c["hidden"] == {"qty2"})
        r = fixture(c)
        a = json.loads(r["raw"])
        a["lines"].pop()
        r["raw"] = json.dumps(a)
        out = score(c, r)
        self.assertEqual(out["row_delta"], -1)
        self.assertEqual(out["route"], "continue")
        self.assertEqual(out["hidden"], {"qty2": "unaligned"})
        r["raw"] = '{"lines":[]}'
        self.assertEqual(score(c, r)["route"], "empty")

    def test_fail_closed(self):
        c = next(c for c in cases() if not c["hidden"])
        self.assertEqual(score(c, {})["route"], "invalid")
        self.assertEqual(score(c, dict(fixture(c), finish_reason="length"))["route"], "invalid")
        self.assertEqual(score(c, dict(fixture(c), raw="{}"))["route"], "invalid")
        self.assertEqual(report([])["summary"]["controls"]["exact_readable_pages"], 0)
