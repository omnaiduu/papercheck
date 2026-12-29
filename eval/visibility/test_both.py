import json
import unittest

from build import HERE, cases
from build_check import SUFFIX, requests
from score_both import compare
from test_visibility import fixture


def check(c, answer=None):
    answer = answer or ("no" if c["hidden"] else "yes")
    return dict(id=c["id"] + SUFFIX, status="ok", finish_reason="stop",
                raw=json.dumps(dict(observation="x", readable=answer)))


class BothTest(unittest.TestCase):
    def methods(self, results):
        return compare(results)["methods"]

    def test_manifest(self):
        saved = [json.loads(s) for s in (HERE / "manifest_both.jsonl").read_text().splitlines()]
        self.assertEqual(requests(), saved)
        self.assertEqual(len({r["id"] for r in saved}), 90)
        first = [json.loads(s) for s in (HERE / "manifest.jsonl").read_text().splitlines()]
        self.assertEqual(saved[:45], first)
        for r in saved[45:]:
            self.assertFalse({"value", "hidden", "damage"} & set(r["schema"]["properties"]))

    def test_perfect(self):
        for m in self.methods([f(c) for c in cases() for f in (fixture, check)]).values():
            self.assertEqual((m["damaged_let_through"], m["readable_let_through_all_numbers_right"]), ([], 25))

    def test_question_catches_a_guessing_reader(self):
        m = self.methods([r for c in cases() for r in (fixture(c, guess=True), check(c))])
        self.assertEqual(len(m["reader_flags"]["damaged_let_through"]), 20)
        self.assertEqual(m["both"]["damaged_let_through"], [])

    def test_always_no_is_useless_not_good(self):
        m = self.methods([r for c in cases() for r in (fixture(c), check(c, "no"))])
        self.assertEqual(m["readability_question"]["readable_let_through"], 0)

    def test_fail_closed(self):
        for m in self.methods([]).values():
            self.assertEqual((m["damaged_let_through"], m["readable_let_through"]), ([], 0))
        cut = [dict(check(c, "yes"), finish_reason="length") for c in cases()]
        self.assertEqual(self.methods(cut)["readability_question"]["damaged_let_through"], [])


if __name__ == "__main__":
    unittest.main()
