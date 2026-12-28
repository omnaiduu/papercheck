"""Checks for the ready-made reading data. usage: python check_ready.py DATA_DIR  (needs pyarrow)"""
import collections, hashlib, io, json, pathlib, re, subprocess, sys
import numpy as np
import pyarrow.parquet as pq
from PIL import Image

data = pathlib.Path(sys.argv[1]).resolve()
results = collections.OrderedDict()
def check(name, ok, detail=""):
    r = results.setdefault(name, [0, 0, []]); r[0] += 1
    if not ok: r[1] += 1; r[2].append(detail)
run = lambda *a: subprocess.run(a, capture_output=True, text=True, check=True).stdout

# ---- Tern
T = data / "ready" / "tern"; recs = json.loads((T / "truth.json").read_text())
pages = sum(len(x["images"]) for x in recs)
check("tern: 60 pages", pages == 60, pages)
by = collections.Counter(); [by.update({x["kind"]: len(x["images"])}) for x in recs]
check("tern: 20 pages per document kind", set(by.values()) == {20}, dict(by))
two = collections.defaultdict(set)
for x in recs:
    t = x["truth"]; sid = x["name"]
    check("tern: English documents", t["lang"] == "en", sid)
    for f in x["images"]:
        check("tern: image opens", (T / f).is_file() and min(Image.open(T / f).size) > 700, f)
    if x["damage"]:
        chain = data / "downloads" / "tern" / pathlib.Path(x["source"]).parents[1]
        spec = json.loads((chain / "degraded" / x["damage"] / "degrade.json").read_text())
        check("tern: damaged copy is marked values-unchanged", spec["outcome"] == "read_same", sid)
        mine = [p for p in spec["pages"] if p["page"] in x["source_pages"]]
        check("tern: damaged pages come from that document", len(mine) == len(x["source_pages"]) and all(p["from"]["docId"] == t["id"] for p in mine), sid)
        continue
    pdf = T / x["pdf"]
    text = run("pdftotext", "-layout", str(pdf), "-"); raw = run("pdftotext", "-raw", str(pdf), "-")
    both = text + "\n" + raw
    tight = re.sub(r"\s", "", both)
    check("tern: clean page count", len(x["images"]) == int(re.search(r"Pages:\s+(\d+)", run("pdfinfo", str(pdf)))[1]), sid)
    check("tern: number and date printed", t["number"] in both and t["date"] in both, sid)
    check("tern: parties printed", t["seller"]["name"] in both and t["buyer"]["name"] in both, sid)
    for l in t["lines"]:
        check("tern: item code printed (may wrap)", re.sub(r"\s", "", l["sku"]) in tight, f"{sid} {l['sku']}")
        check("tern: description words printed", all(w in tight for w in l["description"].split()), f"{sid} {l['description']}")
        nums = lambda v: f"{v:,.2f}" in both
        check("tern: quantity printed", re.search(r"(?<![\d.,])" + re.escape(f"{l['quantity']:,}") + r"(?![\d])", both) is not None or str(l["quantity"]) in both, f"{sid} {l['quantity']}")
        if t["priced"]: check("tern: line price and amount printed", nums(l["unitPrice"]) and nums(l["gross"] if f"{l['gross']:,.2f}" in both else l["net"]), f"{sid} {l['unitPrice']} {l['net']}")
    if t["priced"]:
        check("tern: total printed", f"{t['totals']['gross']:,.2f}" in both, f"{sid} {t['totals']}")
    else:
        check("tern: unpriced paper has no price headings", not re.search(r"Unit price|Amount|Subtotal", both), sid)
check("tern: distinct files", len({x["name"] for x in recs}) == len(recs))
check("tern: no identical page images", len({hashlib.sha256((T / f).read_bytes()).hexdigest() for x in recs for f in x["images"]}) == pages)

# ---- CORD
C = data / "ready" / "cord"; recs = json.loads((C / "truth.json").read_text())
table = pq.read_table(data / "downloads" / "cord" / "test.parquet")
check("cord: 50 receipts", len(recs) == 50, len(recs))
check("cord: 50 different rows", len({x["source_row"] for x in recs}) == 50)
changes = json.loads((C / "CHANGES.json").read_text())
for x in recs:
    i = x["source_row"]
    gt = json.loads(table.column("ground_truth")[i].as_py())["gt_parse"]
    check("cord: truth equals the published row", gt == x["truth"], i)
    a = np.asarray(Image.open(io.BytesIO(table.column("image")[i].as_py()["bytes"])).convert("RGB"))
    im = Image.open(C / x["image"])
    check("cord: pixels equal the published picture, no metadata", np.array_equal(a, np.asarray(im)) and not set(im.info) - {"dpi"}, i)
    for c in changes:
        if c["row"] == i and c["field"] == "menu" and "record" not in c:
            want = c["to"]; got = x["truth"].get("menu")
            norm = lambda v: v if isinstance(v, list) else [v]
            check("cord: corrected line-item lists are the ones in the truth", norm(want) == norm(got), i)
check("cord: attribution file present", "CC BY 4.0" in (C / "ATTRIBUTION.md").read_text())

print("== ready-made sets ==")
d = json.loads((T / "truth.json").read_text())
print(f"tern: {len(d)} documents, {pages} pages; clean pages {sum(len(x['images']) for x in d if not x['damage'])}, damaged {sum(len(x['images']) for x in d if x['damage'])}; multi-page documents {sum(len(x['images'])>1 for x in d)}")
print(f"cord: {len(recs)} receipts; rows with corrections {len({c['row'] for c in changes} & {x['source_row'] for x in recs})}")
failed = 0
for k, (n, bad, det) in results.items():
    print(f"{'PASS' if not bad else 'FAIL'}  {k}: {n - bad}/{n}"); failed += bad
    for y in det[:5]: print("        ", y)
print("READY SETS:", "ALL CHECKS PASSED" if not failed else f"{failed} FAILURES")
sys.exit(1 if failed else 0)
