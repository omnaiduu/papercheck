"""Fake answers from the key file, for tests and size estimates. Never used in a real run."""
import json

from . import schemas as S


def _fill(schema, value, status=None):
    """A cell in the shape the schema asks for."""
    out = {"status": status or ("missing" if value is None else "found"), "value": value}
    if "printed" in schema["properties"]:
        out = dict(printed=None if value is None else str(value), **out)
    return out


def _lines(schema, truth_lines):
    cells = schema["items"]["properties"]
    return [{n: _fill(s, line.get(n)) for n, s in cells.items()} for line in truth_lines]


def _status_of(truth, key):
    return {"unreadable": "unreadable", "referred": "ambiguous"}.get((truth.get("status") or {}).get(key))


def perfect(key, schema):
    """The answer a flawless model would give."""
    t, req = key["truth"], key["req"]
    if req == "translate":
        return t["formula"]
    props = schema["properties"]
    if req == "read" and "tables" in props:
        fields = {n: _fill(s, t["fields"].get(n), _status_of(t, n)) for n, s in props["fields"]["properties"].items()}
        tables = {}
        for name, s in props["tables"]["properties"].items():
            cells = s["items"]["properties"]
            tables[name] = [{c: _fill(cs, row.get(c), _status_of(t, "%s.%d.%s" % (name, i, c)))
                             for c, cs in cells.items()} for i, row in enumerate(t["tables"][name] or [])]
        return {"fields": fields, "tables": tables}
    if req == "read":
        return {"fields": {n: _fill(s, t["fields"].get(n)) for n, s in props["fields"]["properties"].items()},
                "lines": _lines(props["lines"], t["lines"])}
    if req == "ask":
        out = {}
        for q in t["questions"]:
            cell = props["answers"]["properties"][q["qid"]]
            a = _fill(cell, None if q["value"] is None else str(q["value"]))
            if "page" in cell["properties"]:
                a["page"] = (q.get("pages") or [None])[0]
            if "box" in cell["properties"]:
                a["box"] = None
                if q.get("boxes"):
                    w, ht = key["size"]
                    x1, y1, x2, y2 = q["boxes"][0]
                    a["box"] = [round(x1 * 1000 / w), round(y1 * 1000 / ht), round(x2 * 1000 / w), round(y2 * 1000 / ht)]
            out[q["qid"]] = a
        res = {"answers": out}
        if "verdict" in props:
            res["verdict"] = t["verdict"]
        return res
    if req == "vague":
        need = t["missing"] != "none"
        return {"needs_question": need, "missing": t["missing"], "question": "?" if need else ""}
    if req in ("alone", "wrong"):
        return {"verdict": t["verdict"]}
    if req == "classify":
        out = {"cues": ["x"]} if "cues" in props else {}
        if "reason" in props:
            out["reason"] = "ok"
        out["class"] = t["class"]
        return out
    if req == "judgment":
        out = {}
        for name in props:
            out[name] = {"answer": t["answer"], "reason": "ok", "guidance_restated": "ok",
                         "evidence": [t["text"][:30]] if t.get("text") else []}[name]
        return out
    if req == "mixed":
        out = {}
        if "papers" in props:
            out["papers"] = [{"class": c} for c in t["classes"]]
        if "answers" in props:
            out["answers"] = t["answers"]
        cells = props["values"]["properties"]
        out["values"] = {n: _fill(s, (t.get("values") or {}).get(n), _status_of(t, n)) for n, s in cells.items()}
        return out
    if req == "route":
        return {"route": t["route"], "reason": "ok"}
    row_props = props["matches"]["items"]["properties"]
    rows = []
    for m in t["matches"]:
        r = {"why": "ok"} if "why" in row_props else {}
        r.update({p: m[p] for p in S.PAPERS})
        if "sure" in row_props:
            r["sure"] = True
        rows.append(r)
    out = {p: {"lines": _lines(props[p]["properties"]["lines"], t["lines"][p])} for p in S.PAPERS if req == "full"}
    out["matches"] = rows
    return out


def record(ident, answer, **extra):
    """A results.jsonl line in the runner's format."""
    raw = answer if isinstance(answer, str) else json.dumps(answer)
    rec = {"id": ident, "status": "ok", "error": None, "raw": raw, "finish_reason": "stop", "attempts": 1,
           "prompt_tokens": 1000, "completion_tokens": len(raw) // 4, "latency_s": 2.0, "ts": 1000.0}
    rec.update(extra)
    return rec


def results(manifest, keys, change=None):
    """Perfect results for a manifest; change(key, answer) may return a modified answer, a full record
    (dict with 'status' and no 'fields'), or None to drop the line."""
    by_id = {k["id"]: k for k in keys}
    out = []
    for item in manifest:
        key = by_id[item["id"]]
        answer = perfect(key, item.get("schema"))
        if change:
            answer = change(key, answer)
        if answer is None:
            continue
        if isinstance(answer, dict) and "status" in answer:
            out.append(dict({"id": item["id"]}, **answer))
        else:
            out.append(record(item["id"], answer, ts=1000.0 + len(out) * 0.1))
    return out
