"""Generate the single-page numerical visibility diagnostic for the eval runner."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIELDS = {"delivery_note": ("qty",), "order": ("qty", "rate"), "bill": ("qty", "rate", "amt")}
LABELS = {"qty": "item quantity", "rate": "price per unit", "amt": "line amount"}
CELL = {"type": "object", "properties": {
    "status": {"type": "string", "enum": ["found", "missing", "unreadable", "ambiguous"]},
    "value": {"type": ["string", "null"]}},
    "required": ["status", "value"], "additionalProperties": False}


def cases():
    for path in sorted((HERE.parent / "data_wrong/test/truth").glob("*.json")):
        t = json.loads(path.read_text())
        # The three excluded, recoverable cases have no unreadable required cells.
        if t["category"] != "good_poor" and not any(c["status"] == "unreadable" for c in t["needed"]):
            continue
        # When two pages have cosmetic damage, prefer the order to balance controls.
        page = min((p for p in t["papers"] if p["damage"]), key=lambda p: p["type"] != "order")
        kind = page["type"]
        cells = {c["key"]: c for c in t["needed"] if c["image"] == page["image"]
                 and c["key"].startswith(("qty", "rate", "amt", "total"))}
        hidden = {k for k, c in cells.items() if c["status"] == "unreadable"}
        assert bool(hidden) == (t["category"] != "good_poor")
        assert len(cells) == t["lines"] * len(FIELDS[kind]) + (kind == "bill")
        yield dict(id=t["case"], kind=kind, image=page["image"], hidden=hidden,
                   cells=cells, rows=t["lines"], damage=page["damage"])


def obj(**props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def request(case):
    kind = case["kind"]
    fields = FIELDS[kind]
    row = obj(**dict.fromkeys(fields, CELL))
    props = {"lines": {"type": "array", "items": row}}
    prompt = ("Read this " + kind.replace("_", " ") + ". Return one entry in lines for each item row "
              "in printed order, even if some values are missing or obscured. Exclude headings and totals "
              "from lines. Fields per row: " + ", ".join(k + " = " + LABELS[k] for k in fields) + ". ")
    if kind == "bill":
        props["total"] = CELL
        prompt += "Also read the printed bill total in total. "
    prompt += ("Use status found only for fully visible numbers (value as a numeric string without commas "
               "or currency symbols). For a value absent from the paper use missing, for one that is cut off, "
               "covered or illegible use unreadable, and for multiple possible readings use ambiguous. "
               "Use null for all three. Never infer, calculate, copy from another field or guess.")
    return dict(id=case["id"], images=[case["image"]], prompt=prompt, schema=obj(**props), max_tokens=1024)


if __name__ == "__main__":
    items = [request(c) for c in cases()]
    if len(items) != 45:
        raise ValueError("Expected 45 requests")
    (HERE / "manifest.jsonl").write_text("".join(json.dumps(i) + "\n" for i in items))
