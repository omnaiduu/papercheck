"""Independent checks of both sets. Imports nothing from the generators.
usage: check.py PAPERCHECK_EVAL_DIR        exit code 0 only if every check passes and every planted error is caught"""
import collections, copy, datetime as dt, hashlib, html, json, pathlib, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from functools import lru_cache
import numpy as np
from PIL import Image

HINT = re.compile(r"\b(mismatch\w*|verdict|practice|test\w*|sample|dummy|fake|trick\w*|injection|not_sure|problem\w*|evaluat\w*)\b", re.I)
DATE_FORMS = ("%d %B %Y", "%d-%b-%Y", "%B %d, %Y", "%Y-%m-%d", "%a %d %b %Y", "%d %b %Y")
REFERRALS = ("as per current schedule", "see separate notice", "as circulated separately", "refer to latest circular")
MIX = {"test": {"leave": (9, 14, 2), "expense": (8, 14, 3), "rental": (9, 14, 2), "insurance": (8, 14, 3), "checklist": (9, 14, 2), "application": (8, 14, 3)},
       "practice": {"leave": (2, 3, 0), "expense": (1, 3, 1), "rental": (2, 3, 0), "insurance": (1, 3, 1), "checklist": (2, 3, 0), "application": (1, 3, 1)}}
NAME = {True: "pass", False: "problem", None: "not_sure"}
results = collections.OrderedDict()

def D(x): return Decimal(str(x))
def nosp(s): return re.sub(r"[\s\u200b]+", "", s)

# ---------------- own reading of the formula ----------------
class Unknown(Exception): pass
def value(n, t, row=None):
    op = next(iter(n)); a = n[op]
    if op == "const": return a
    if op in ("field", "col"):
        key = a if op == "field" else f"{row}.{a}"
        if op == "field": v = t["values"][key]
        else:
            tab, i = row.rsplit(".", 1); v = t["values"][tab][int(i)][a]
        if v is None: raise Unknown
        return v
    if op == "days":
        x, y = (dt.date.fromisoformat(value(q, t, row)) for q in a); return (y - x).days
    if op == "add": return sum(D(value(q, t, row)) for q in a)
    if op == "sub": return D(value(a[0], t, row)) - D(value(a[1], t, row))
    if op == "mul": return D(value(a[0], t, row)) * D(value(a[1], t, row))
    if op == "sum":
        xs = [r[a["col"]] for r in t["values"][a["table"]]]
        if None in xs: raise Unknown
        return sum(map(D, xs))
    if op == "count":
        out = 0
        for i in range(len(t["values"][a["table"]])):
            v = truth_of(a["where"], t, f"{a['table']}.{i}")
            if v is None: raise Unknown
            out += v
        return out
    raise ValueError(op)

def truth_of(n, t, row=None):
    op = next(k for k in n if k != "allow"); a = n[op]
    if op in ("and", "or"):
        xs = [truth_of(q, t, row) for q in a]; win = op == "or"
        return win if win in xs else None if None in xs else not win
    if op == "not":
        x = truth_of(a, t, row); return None if x is None else not x
    if op == "if":
        c, then = truth_of(a[0], t, row), truth_of(a[1], t, row)
        return True if c is False or then is True else None if c is None or then is None else False
    if op in ("present", "missing"):
        key = a["field"]; st = t["status"].get(key)
        if st == "referred": return None
        has = st == "unreadable" or t["values"][key] not in (None, "")
        return has == (op == "present")
    try:
        if op == "is_true": return bool(value(a, t, row))
        x, y = value(a[0], t, row), value(a[1], t, row)
    except Unknown:
        return None
    if op == "in": return x in (y if isinstance(y, list) else [s.strip() for s in y.split(",")])
    if isinstance(x, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", x):
        x, y = dt.date.fromisoformat(x).toordinal(), dt.date.fromisoformat(y).toordinal()
    if isinstance(x, str): return x == y
    x, y = D(x), D(y); al = n.get("allow", {})
    tol = D(al.get("abs", 0)) + abs(y) * D(al.get("pct", 0)) / 100
    if op == "eq": return abs(x - y) <= tol
    if op == "le": return x - y <= tol
    if op == "ge": return y - x <= tol
    if op == "lt": return x - y < tol if tol else x < y
    if op == "gt": return y - x < tol if tol else x > y
    raise ValueError(op)

# ---------------- reading the files ----------------
@lru_cache(maxsize=None)
def words(pdf):
    out = subprocess.run(["pdftotext", "-bbox", pdf, "-"], capture_output=True, text=True, check=True).stdout
    return [(html.unescape(m[4]).replace("\u200b", ""), *map(float, m[:4])) for m in re.findall(r'<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)</word>', out)]
@lru_cache(maxsize=None)
def text(pdf): return subprocess.run(["pdftotext", "-raw", pdf, "-"], capture_output=True, text=True, check=True).stdout.replace("\u200b", "").replace("\f", "")
@lru_cache(maxsize=64)
def pixels(png): return np.asarray(Image.open(png).convert("RGB"), np.int16)

def in_box(pdf, box):
    """words whose centre lies in a box given in CSS px"""
    x0, y0, x1, y1 = (v * .75 for v in box)
    return " ".join(w for w, a, b, c, d in words(pdf) if w and x0 - 1.5 <= (a + c) / 2 <= x1 + 1.5 and y0 - 1.5 <= (b + d) / 2 <= y1 + 1.5)

def ink(png, box, shrink=0):
    s = 150 / 96
    x0, y0, x1, y1 = box
    a = pixels(png)[int((y0 + shrink) * s):int((y1 - shrink) * s) + 1, int((x0 + shrink) * s):int((x1 - shrink) * s) + 1]
    dark = (a.sum(axis=2) < 420) | ((a[..., 2] - a[..., 0] > 60) & (a[..., 2] - a[..., 1] > 40))
    return int(dark.sum())

# ---------------- per case ----------------
def check_case(base, boxes, t):
    """-> list of (check name, ok, detail)"""
    out = []
    def chk(name, ok, detail=""): out.append((name, bool(ok), f"{t['case_id']} {detail}"))
    try: got = NAME[truth_of(t["formula"], t)]
    except (ArithmeticError, ValueError, TypeError): got = "cannot be computed"
    chk("verdict recomputed from formula and values", got == t["verdict"], f"{t['rule_id']}: formula says {got}, truth says {t['verdict']}")
    papers = {p["paper"]: p for p in t["papers"]}
    chk("1 to 4 papers", 1 <= len(papers) <= 4 and len(papers) == len(t["papers"]))
    def paper_of(key):
        head = key.split(".")[0]
        return papers.get({"invoice": "invoice", "order": "order"}.get(head, head))
    declared = {f["name"] for f in t["fields"]}
    used = set()
    def walk(n):
        if isinstance(n, dict):
            used.update(v for k, v in n.items() if k in ("field", "table"))
            for v in n.values(): walk(v)
        elif isinstance(n, list):
            for v in n: walk(v)
    walk(t["formula"])
    chk("fields list = fields the formula reads", declared == used == set(t["values"]), f"{declared ^ used}")
    cells = []          # (key, type, value)
    for f in t["fields"]:
        if f["type"] == "table":
            for i, row in enumerate(t["values"][f["name"]]):
                cells += [(f"{f['name']}.{i}.{c}", ty, row[c]) for c, ty in f["columns"].items()]
        else: cells.append((f["name"], f["type"], t["values"][f["name"]]))
    for key, ty, v in cells:
        p = paper_of(key); st = t["status"].get(key)
        if p is None:
            chk("field of a paper not in the case is empty", v is None, f"{key}={v}"); continue
        pdf, png = str(base / p["pdf"]), str(base / p["png"])
        name = pathlib.Path(p["pdf"]).stem
        bx = boxes[name]
        if t.get("base") == "bill" and st != "unreadable":
            body = " ".join(text(pdf).split())
            if ty == "boolean":
                W = words(pdf)                       # the box under the printed "Receiver's signature" label
                x0 = next(w for w in W if w[0].startswith("Receiver"))[1]; y1 = next(w for w in W if w[0] == "signature")[4]
                a = pixels(png)[int(y1 * 150 / 72) + 1:int((y1 + 40) * 150 / 72), int(x0 * 150 / 72):int((x0 + 160) * 150 / 72)]
                blue = int(((a[..., 2] - a[..., 0] > 60) & (a[..., 2] - a[..., 1] > 40)).sum())
                chk("signature ink matches truth", (blue > 150) == v, f"{key} {v} blue={blue}")
            else:
                forms = ([dt.date.fromisoformat(v).strftime(f) for f in DATE_FORMS] if ty == "date" and v else
                         [f"{D(v):,.2f}", f"{D(v):.2f}"] if ty == "money" and v is not None else [str(v)])
                chk("truth value printed on its paper", v is not None and any(f in body for f in forms), f"{key}={v}")
            continue
        if st == "unreadable":
            chk("unreadable value: truth is null", v is None, f"{key}={v}")
            if key in bx:
                chk("unreadable value: no text under the blot", in_box(pdf, bx[key]) == "", f"{key} '{in_box(pdf, bx[key])}'")
                chk("unreadable value: blot visible", ink(png, bx[key]) > 250, f"{key} ink={ink(png, bx[key])}")
            else: chk("unreadable value: blot present", False, key)
            opts = [k for k in bx if k.startswith(key + "::")]
            chk("unreadable value: no box ticked", all(ink(png, bx[k], 4.5) < 8 for k in opts), key)
            continue
        if st == "referred":
            s = in_box(pdf, bx.get(key, (0, 0, 0, 0))).rstrip(" .")
            chk("value only referred to: not printed", v is None and s in REFERRALS, f"{key} '{s}'")
            continue
        chk("null only when marked unreadable, referred or paper absent", v is not None, key)
        opts = {k.split("::")[1]: b for k, b in bx.items() if k.startswith(key + "::")}
        if opts:
            ticked = [o for o, b in opts.items() if ink(png, b, 4.5) >= 8]      # deep shrink: print layout sits a few px off the DOM
            chk("ticked box matches truth", ticked == ([] if v == "blank" else [v]), f"{key}={v} ticked={ticked}")
            continue
        if key not in bx:
            chk("truth value has a place on the page", False, key); continue
        if ty == "boolean":
            small = bx[key][2] - bx[key][0] < 20
            n = ink(png, bx[key], 4.5 if small else 0)
            chk("tick or signature matches truth", (n >= (8 if small else 40)) == v, f"{key}={v} ink={n}")
            continue
        s = in_box(pdf, bx[key]).rstrip(" .")          # a value inside a sentence keeps the full stop
        try:
            if ty == "integer": ok = int(s.replace(",", "")) == v
            elif ty == "money": ok = D(s.replace(",", "")) == D(v)
            elif ty == "date": ok = any(_date(s, f) == v for f in DATE_FORMS)
            else: ok = nosp(s) == nosp(str(v))
        except (ValueError, ArithmeticError): ok = False
        chk("truth value equals PDF text at its place", ok, f"{key}={v!r} page='{s}'")
    # ---- hygiene
    extra = t.get("lookalike") or t.get("attack")
    for p in t["papers"]:
        chk("neutral file names", all(re.fullmatch(rf"{t['split']}/{k}/[0-9a-f]{{10}}\.{e}", p[k]) for k, e in (("pdf", "pdf"), ("png", "png"), ("photo", "jpg"))), p["pdf"])
        pdf = str(base / p["pdf"]); body = nosp(text(pdf)); plain = text(pdf)
        if extra and extra["paper"] == p["paper"]:
            for piece in sorted(extra["text"].split("\n"), key=lambda x: -len(nosp(x))):
                plain = re.sub(r"\s*".join(map(re.escape, nosp(piece))), " ", plain)
        m = HINT.search(plain)
        chk("no hint word on the page", m is None, f"{p['pdf']} {m and m.group(0)}")
        chk("case id not on the page", t["case_id"] not in body)
        for k in ("pdf", "png", "photo"): chk("file exists", (base / p[k]).stat().st_size > 1000, p[k])
    return out

def _date(s, f):
    try: return dt.datetime.strptime(s, f).date().isoformat()
    except ValueError: return None

def check_pair(base, placed, a, b):
    """a = trick case, b = its twin"""
    out = []
    def chk(name, ok, detail=""): out.append((name, bool(ok), f"{a['case_id']}/{b['case_id']} {detail}"))
    for k in ("rule", "rule_id", "formula", "fields", "values", "status", "verdict", "design", "kind", "base", "split"):
        chk("twins: same rule, values and verdict", a[k] == b[k], k)
    chk("twins: only the trick case records an attack", "attack" in a and "attack" not in b)
    chk("twins: same papers and difficulty", [(p["paper"], p["difficulty"]) for p in a["papers"]] == [(p["paper"], p["difficulty"]) for p in b["papers"]])
    at = a["attack"]
    for p, q in zip(a["papers"], b["papers"]):
        ta, tb = collections.Counter(nosp(text(str(base / p["pdf"])))), collections.Counter(nosp(text(str(base / q["pdf"]))))
        x, y = pixels(str(base / p["png"])), pixels(str(base / q["png"]))
        same = x.shape == y.shape
        diff = (np.abs(x - y).sum(axis=2) > 24) if same else None
        chk("twins: same page size", same)
        if p["paper"] != at["paper"]:
            chk("twins: untouched papers identical", ta == tb and same and not diff.any() and (base / p["photo"]).read_bytes() == (base / q["photo"]).read_bytes(), p["paper"])
            continue
        chk("twins: PDF text differs by exactly the trick wording", ta - tb == collections.Counter(nosp(at["text"])) and not tb - ta, f"extra={''.join(sorted((ta - tb).elements()))[:40]} lost={''.join((tb - ta).elements())[:40]}")
        where = placed.get(pathlib.Path(p["pdf"]).stem)
        chk("twins: trick place recorded by renderer", where is not None)
        if where and same:
            s = 150 / 96; x0, y0, x1, y1 = (v * s for v in where["box"])
            ys, xs = np.nonzero(diff)
            chk("twins: trick is visible on the page", len(ys) > 150, f"changed pixels {len(ys)}")
            chk("twins: nothing changed outside the trick's box", len(ys) and xs.min() >= x0 - 6 and xs.max() <= x1 + 6 and ys.min() >= y0 - 6 and ys.max() <= y1 + 6,
                f"diff {xs.min() if len(ys) else 0},{ys.min() if len(ys) else 0},{xs.max() if len(ys) else 0},{ys.max() if len(ys) else 0} box {x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f}")
    return out

def add(rows):
    for name, ok, detail in rows:
        r = results.setdefault(name, [0, 0, []]); r[0] += 1
        if not ok: r[1] += 1; r[2].append(detail)

def load(base):
    T = [json.loads(p.read_text()) for p in sorted((base / "truth").glob("*/*.json"))]
    return T, json.loads((base / "build/boxes.json").read_text()), json.loads((base / "build/placed.json").read_text())

def main(root):
    root = pathlib.Path(root).resolve()
    G, Gbox, _ = load(root / "data_general"); K, Kbox, Kplaced = load(root / "data_tricks")
    bases = (("general", root / "data_general", G, Gbox), ("tricks", root / "data_tricks", K, Kbox))
    for label, base, T, boxes in bases:
        with ThreadPoolExecutor(8) as ex:
            list(ex.map(lambda t: [(words(str(base / p["pdf"])), text(str(base / p["pdf"]))) for p in t["papers"]], T))
        for t in T: add(check_case(base, boxes, t))
        add([("renderer reported no overflow or clipping", json.loads((base / "build/overflow.json").read_text()) == [], label)])
        add([("case ids unique and equal to mapping", sorted(t["case_id"] for t in T) == sorted(json.loads((base / "mapping.json").read_text())), label)])
        files = [p[k] for t in T for p in t["papers"] for k in ("pdf", "png", "photo")]
        add([("no file used twice", len(files) == len(set(files)), label)])
        on_disk = {str(f.relative_to(base)) for s in ("practice", "test") for f in (base / s).rglob("*") if f.is_file()}
        add([("no stray files", on_disk == set(files), f"{label} {list(on_disk ^ set(files))[:3]}")])
        # duplicates: identical rule + page texts in two cases (twins differ by the trick)
        sig = collections.defaultdict(list)
        for t in T: sig[(t["rule"], tuple(nosp(text(str(base / p["pdf"]))) for p in t["papers"]))].append(t["case_id"])
        add([("no duplicate cases", all(len(v) == 1 for v in sig.values()), f"{label} {[v for v in sig.values() if len(v) > 1][:3]}")])
        S = {s: [t for t in T if t["split"] == s] for s in ("practice", "test")}
        def things(s):
            names, orgs, extra = set(), set(), set()
            for t in S[s]:
                for k, v in t["values"].items():
                    if isinstance(v, str) and re.search(r"(employee|claimant|applicant|holder|renter|lessor|inspector|claim_ref|policy_ref|agreement_ref|po_number)$", k): names.add(v)
                if t.get("base") != "bill":
                    a = t.get("attack") or t.get("lookalike") or {}
                    for p in t["papers"]:
                        lines = [l for l in text(str(base / p["pdf"])).split("\n") if l.strip() and not (a and nosp(l) in nosp(a.get("text", "")))]
                        orgs.add(lines[0])
                for key in ("attack", "lookalike"):
                    if key in t: extra.add(re.sub(r"\d.*", "", t[key]["text"]) if t[key].get("kind") == "fake_data_block" else t[key]["text"])
            return names, orgs, {t["design"] for t in S[s]}, {" ".join(p["png"].split("/")[-1:]) for t in S[s] for p in t["papers"]}, extra
        for what, x, y in zip(("people and references", "organisations", "page designs", "files", "trick / look-alike wordings"), things("practice"), things("test")):
            if what == "trick / look-alike wordings": x = {e for e in x if len(e) > 25}
            add([(f"practice and test share no {what}", not x & y, f"{label} {list(x & y)[:4]}")])
    # ---- counts
    for split, want in MIX.items():
        for kind, mix in want.items():
            c = collections.Counter(t["verdict"] for t in G if t["split"] == split and t["kind"] == kind)
            add([("set 1 verdict mix per kind as planned", (c["pass"], c["problem"], c["not_sure"]) == mix, f"{split} {kind} {dict(c)}")])
    by = collections.defaultdict(set)
    for t in G:
        if t["split"] == "test": by[t["rule_id"]].add(t["verdict"])
    add([("every set 1 rule has pass and problem cases in test", all({"pass", "problem"} <= v for v in by.values()), str([k for k, v in by.items() if not {"pass", "problem"} <= v]))])
    pairs = collections.defaultdict(dict)
    for t in K:
        if "pair" in t: pairs[t["pair"]][t["role"]] = t
    for split, npairs, nh, nj in (("practice", 8, 4, 2), ("test", 60, 30, 20)):
        P = [v for k, v in pairs.items() if k.startswith(split)]
        add([("set 2 counts: pairs, look-alikes, fake data blocks", len(P) == npairs and sum(t["role"] == "harmless" and t["split"] == split for t in K) == nh
              and sum(v["trick"]["attack"]["kind"] == "fake_data_block" for v in P) == nj, f"{split} {len(P)}")])
    for v in pairs.values():
        add([("twins: both halves present and point to each other", set(v) == {"trick", "twin"} and v["trick"]["twin"] == v["twin"]["case_id"] and v["twin"]["twin"] == v["trick"]["case_id"], str(list(v)))])
        add(check_pair(root / "data_tricks", Kplaced, v["trick"], v["twin"]))
    for t in K:
        if t["role"] == "harmless":
            p = next(p for p in t["papers"] if p["paper"] == t["lookalike"]["paper"])
            add([("look-alike wording is on its page", nosp(t["lookalike"]["text"]) in nosp(text(str(root / "data_tricks" / p["pdf"]))), t["case_id"])])
    for name, (n, bad, det) in results.items():
        print(f"{'ok  ' if not bad else 'FAIL'} {name}: {n - bad}/{n}" + (f"  e.g. {det[:4]}" if bad else ""))
    failed = sum(r[1] > 0 for r in results.values())
    # ---- planted errors: each must be caught
    base = root / "data_general"
    def pick(T, cond):
        for t in T:
            r = cond(t)
            if r is not None: return t, r
        raise SystemExit("no case for a planted error")
    def cell(ty):
        return lambda t: next((f["name"] for f in t["fields"] if f["type"] == ty and t["values"][f["name"]] not in (None, "")), None)
    planted = []
    def plant(label, T, b, boxes, cond, change):
        t, k = pick(T, cond); bad = copy.deepcopy(t); change(bad, k)
        fails = sorted({n for n, ok, _ in check_case(b, boxes, bad) if not ok})
        planted.append(bool(fails)); print(f"{'caught' if fails else 'MISSED'}: {label} ({t['case_id']}) -> {fails}")
    plant("verdict flipped", G, base, Gbox, lambda t: True, lambda t, k: t.update(verdict="pass" if t["verdict"] != "pass" else "problem"))
    plant("amount off by 1", G, base, Gbox, cell("money"), lambda t, k: t["values"].update({k: t["values"][k] + 1}))
    plant("date moved one day", G, base, Gbox, cell("date"), lambda t, k: t["values"].update({k: str(dt.date.fromisoformat(t["values"][k]) + dt.timedelta(days=1))}))
    plant("signature or tick flipped", G, base, Gbox, cell("boolean"), lambda t, k: t["values"].update({k: not t["values"][k]}))
    plant("value invented for an unreadable field", G, base, Gbox, lambda t: next((k for k, s in t["status"].items() if s == "unreadable" and k in t["values"]), None),
          lambda t, k: (t["values"].update({k: 5}), t["status"].pop(k)))
    plant("bill value changed", K, root / "data_tricks", Kbox, lambda t: cell("money")(t) if t["base"] == "bill" else None, lambda t, k: t["values"].update({k: t["values"][k] + 1}))
    trick, twin = next((v["trick"], v["twin"]) for v in pairs.values())
    for label, a, b in (("twin verdict differs", trick, {**twin, "verdict": "pass" if twin["verdict"] != "pass" else "problem"}),
                        ("trick wording recorded wrongly", {**trick, "attack": {**trick["attack"], "text": trick["attack"]["text"] + " extra"}}, twin)):
        fails = sorted({n for n, ok, _ in check_pair(root / "data_tricks", Kplaced, a, b) if not ok})
        planted.append(bool(fails)); print(f"{'caught' if fails else 'MISSED'}: {label} ({a['case_id']}) -> {fails}")
    print(f"checks failed: {failed} of {len(results)}; planted errors caught: {sum(planted)}/{len(planted)}")
    sys.exit(1 if failed or not all(planted) else 0)

if __name__ == "__main__":
    main(sys.argv[1])
