"""Add a second method to the diagnostic: ask whether the page can be read before trusting any number.

The first 45 requests are the saved manifest, unchanged. Another 45 ask only about readability, on the same pages.
The prompt was fixed before any model run. It names no damage type from the answer key and asks for no numbers."""
import json

from build import HERE, cases, obj, request

SUFFIX = ".check"
WHAT = {"delivery_note": "the quantity in every item row",
        "order": "the quantity and price per unit in every item row",
        "bill": "the quantity, price per unit and amount in every item row, and the bill total"}


def check(case):
    prompt = ("This is a photo or scan of a " + case["kind"].replace("_", " ") + ". Do not transcribe it. Decide only whether a "
              "careful person could read " + WHAT[case["kind"]] + " directly from this image. First look over the whole "
              "table, including its edges, and describe in one short sentence anything that affects reading those "
              "numbers. Then answer readable: yes if every one of those numbers is fully visible and legible, no if any "
              "of them is covered, cut off, missing or illegible, not_sure if you cannot tell. Marks, folds, shadows or "
              "poor quality that leave all of those numbers legible still count as yes.")
    schema = obj(observation={"type": "string", "maxLength": 300},
                 readable={"type": "string", "enum": ["yes", "no", "not_sure"]})
    return dict(id=case["id"] + SUFFIX, images=[case["image"]], prompt=prompt, schema=schema, max_tokens=256)


def requests():
    found = list(cases())
    return [request(c) for c in found] + [check(c) for c in found]


if __name__ == "__main__":
    items = requests()
    if len(items) != 90:
        raise ValueError("Expected 90 requests")
    (HERE / "manifest_both.jsonl").write_text("".join(json.dumps(i) + "\n" for i in items))
