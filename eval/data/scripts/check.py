"""Independent checks of the own sets. Imports nothing from the generator.
usage: check.py DATA_DIR   (exit code 0 only if every check passes)"""
import collections, datetime as dt, hashlib, json, pathlib, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import numpy as np
from PIL import Image

WANT = {"set_a": {"billed_over_delivered": 3, "price_raised": 3, "billed_not_ordered": 2, "billed_not_delivered": 2, "wrong_variant": 2, "none": 8},
        "set_b": {"billed_over_delivered": 16, "price_raised": 14, "billed_not_ordered": 10, "billed_not_delivered": 10, "wrong_variant": 10, "none": 40}}
NUMBER_KEY = {"order": "po_number", "delivery_note": "dn_number", "invoice": "invoice_number"}
# every label any layout could print for an optional field
LABELS = {
 "delivery_date": ["Required By", "Delivery Needed On", "Deliver By", "Expected Delivery", "Ship By", "DELIVERY DATE"],
 "payment_terms": ["Payment Terms", "Terms of Payment", "Credit Terms", "Terms", "PAY TERMS"],
 "quote_ref": ["Quotation No", "Your Quote", "Quote Ref", "Quotation Ref", "Per Quotation", "QUOTE NUMBER"],
 "buyer_tax_no": ["Customer GSTIN", "Client Tax ID", "Buyer Tax No", "Purchaser VAT ID", "Customer Reg. No", "BUYER TIN"],
 "supplier_tax_no": ["Supplier GSTIN", "Vendor Tax ID", "Supplier Tax No", "Seller VAT ID", "Supplier Reg. No", "SUPPLIER TIN"],
 "po_ref": ["Your Order No", "Against Order", "PO Ref", "Order Reference", "Customer PO", "P.O. REFERENCE"],
 "dn_ref": ["Challan Ref", "Delivery Note Ref", "DN Ref", "Challan Reference", "Delivery Ref", "D.C. REFERENCE"],
 "due_date": ["Payment Due", "Pay By", "Due Date", "Due On", "Payable By", "DUE BY"],
 "vehicle_no": ["Vehicle No", "Truck Reg", "Lorry No", "Van / Truck", "VEHICLE"],
}
CODE_LABELS = ["Item Code", "Part No", "SKU", "ITEM NO", "Code"]
HINT = re.compile(r"\b(mismatch\w*|short\w*|test\w*|wrong|extra|fail\w*|pass(ed)?|problem|verdict|error|good|bad|variant|practice|eval\w*|sample|dummy|fake|[AB]0\d\d)\b", re.I)
results = collections.OrderedDict()

def check(name, ok, detail=""):
    r = results.setdefault(name, [0, 0, []])
    r[0] += 1
    if not ok:
        r[1] += 1; r[2].append(detail)

def D(x): return Decimal(str(x))

def norm(s): return re.sub(r"\s+", " ", s).strip()

def run(*a): return subprocess.run(a, capture_output=True, text=True, check=True).stdout

def date_forms(iso):
    d = dt.date.fromisoformat(iso)
    return [d.strftime(f) for f in ("%d-%b-%Y", "%B %d, %Y", "%d %b %Y", "%Y-%m-%d")]

def money_forms(x):
    x = D(x); f = {f"{x:,.2f}", f"{x:.2f}"}
    if x == int(x): f |= {f"{int(x):,}", str(int(x))}
    return f

def rematch(t):
    """Own line matching, from product identity only."""
    idx = {p: {l["product"]: l["line"] for l in t[p]["lines"]} for p in ("order", "delivery_note", "invoice")}
    keys = set().union(*idx.values())
    return sorted([tuple(idx[p].get(k) for p in ("order", "delivery_note", "invoice")) for k in keys], key=str)

def verdict(t):
    po = {l["product"]: l for l in t["order"]["lines"]}
    dn = {l["product"]: l for l in t["delivery_note"]["lines"]}
    iv = {l["product"]: l for l in t["invoice"]["lines"]}
    fam = lambda p: p.split("/")[0]
    loose = [k for k in list(dn) + list(iv) if k not in po]
    subst = {k for k in loose if any(fam(k) == fam(o) for o in po)}
    found = []
    if subst:
        found += [("wrong_variant", k) for k in subst]
    else:
        for k, l in iv.items():
            if k not in po: found.append(("billed_not_ordered", k))
            elif k not in dn: found.append(("billed_not_delivered", k))
            else:
                if l["qty"] > dn[k]["qty"]: found.append(("billed_over_delivered", k))
                if D(l["unit_price"]) > D(po[k]["unit_price"]): found.append(("price_raised", k))
        found += [("delivered_not_ordered", k) for k in dn if k not in po and k not in iv]
    return found

def pixels_blue(im, box):
    a = np.asarray(im.crop(box).convert("RGB"), np.int16)
    return int(((a[..., 2] - a[..., 0] > 60) & (a[..., 2] - a[..., 1] > 40)).sum())

def words(pdf):
    out = run("pdftotext", "-bbox", str(pdf), "-")
    return [(m[4], float(m[0]), float(m[1]), float(m[2]), float(m[3])) for m in re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', out)]

def paper(data, t, kind, files):
    sid = f"{t['set_id']} {kind}"
    d = t[kind]
    pdf = data / files["pdf"]
    layout_txt = run("pdftotext", "-layout", str(pdf), "-")
    raw = norm(run("pdftotext", "-raw", str(pdf), "-"))
    flat = norm(layout_txt)
    both = flat + " | " + raw
    check("pdf is one page", re.search(r"Pages:\s+1\b", run("pdfinfo", str(pdf))) is not None, sid)
    for key, v in d.items():
        if key in ("lines", "signed", "remark", "tax_rate") or v is None: continue
        if key in ("date", "delivery_date", "due_date"):
            ok = any(f in both for f in date_forms(v))
        elif key in ("subtotal", "tax_amount", "total"):
            ok = f"{D(v):,.2f}" in both
        elif key.endswith("address"):
            ok = all(part.strip() in both for part in v.split(","))
        elif key.endswith("name"):
            ok = v in both or all(w in both for w in v.split())
        else:
            ok = str(v) in both
        check("truth field printed", ok, f"{sid} {key}={v}")
    if "tax_rate" in d:
        check("truth field printed", f"{d['tax_rate']}%" in both, f"{sid} tax_rate")
    rows = [norm(x) for x in layout_txt.splitlines()]
    for l in d["lines"]:
        cand = [r for r in rows if norm(l["description"]) in r]
        check("line description printed", len(cand) >= 1, f"{sid} {l['description']}")
        def rowok(r):
            rest = r.replace(norm(l["description"]), " ")
            if l["item_code"]:
                if l["item_code"] not in rest: return False
                rest = rest.replace(l["item_code"], " ")
            tok = rest.split()
            need = [{str(l["line"])}, {str(l["qty"])}, {l["unit"]}]
            if "unit_price" in l: need += [money_forms(l["unit_price"]), money_forms(l["amount"])]
            for n in need:
                hit = next((x for x in tok if x in n), None)
                if hit is None: return False
                tok.remove(hit)
            return True
        check("line values on its own row", any(rowok(r) for r in cand), f"{sid} line {l['line']}: {cand[:1]}")
    # absent fields: neither the label nor the value may appear
    for key, v in d.items():
        if v is not None or key == "remark": continue
        for lab in LABELS[key]:
            hit = re.search(r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])", both, re.I)
            check("null field: label absent", hit is None, f"{sid} {key} '{lab}'")
        if key == "po_ref": check("null field: value absent", t["order"]["po_number"] not in both, sid)
        if key == "dn_ref": check("null field: value absent", t["delivery_note"]["dn_number"] not in both, sid)
        if key in ("supplier_tax_no", "buyer_tax_no"):
            other = [t[p].get(key) for p in NUMBER_KEY if t[p].get(key)]
            check("null field: value absent", all(o not in both for o in other), f"{sid} {key}")
    if d["lines"] and d["lines"][0]["item_code"] is None:
        for lab in CODE_LABELS:
            check("null field: label absent", re.search(r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])", both) is None, f"{sid} item_code '{lab}'")
    png = Image.open(data / files["png"])
    if kind == "delivery_note":
        check("delivery note prints no prices", not re.search(r"\b(Rate|Amount|Total|GST)\b", both), sid)
        W = words(pdf); s = 150 / 72
        def under(word):
            w = next(w for w in W if w[0] == word)
            return w
        rem = under("Remarks"); sig = under("signature")
        sigx = next(w for w in W if w[0].startswith("Receiver"))[1]
        sbox = (int(sigx * s), int(sig[4] * s) + 1, int((sigx + 160) * s), int((sig[4] + 40) * s))
        rbox = (int(rem[1] * s), int(rem[4] * s) + 1, int((rem[1] + 160) * s), int((rem[4] + 40) * s))
        sp, rp = pixels_blue(png, sbox), pixels_blue(png, rbox)
        check("signature ink matches truth", (sp > 150) == d["signed"] and (d["signed"] or sp == 0), f"{sid} signed={d['signed']} px={sp}")
        check("remark ink matches truth", (rp > 150) == bool(d["remark"]) and (bool(d["remark"]) or rp == 0), f"{sid} remark={d['remark']} px={rp}")
        if d["remark"]:
            squash = lambda x: re.sub(r"\s", "", x)
            check("remark text in pdf", squash(d["remark"]) in squash(both), f"{sid} {d['remark']}")
    # hints: printed text (handwriting removed), metadata, file names
    printed = both
    if d.get("remark"):
        printed = "\n".join(x for x in (flat, raw))
        printed = re.sub(r"\s*".join(map(re.escape, d["remark"].replace(" ", ""))), " ", printed)
    m = HINT.search(printed.replace("Goods once", "Items once"))
    check("no hint word in printed text", m is None, f"{sid} {m and m.group(0)}")
    info = run("pdfinfo", str(pdf))
    meta = "\n".join(x for x in info.splitlines() if x.split(":")[0] in ("Title", "Subject", "Keywords", "Author", "Creator", "Producer"))
    check("pdf metadata neutral", re.search(r"Title:\s+Document\s*$", meta, re.M) is not None and not HINT.search(meta) and "Author" not in meta and t["set_id"] not in meta, f"{sid} {meta!r}")
    check("set id not in pdf bytes text", t["set_id"] not in both, sid)
    check("png has no text metadata", not {k for k in png.info} - {"dpi"}, f"{sid} {list(png.info)}")
    ph = Image.open(data / files["photo"])
    check("photo has no exif/comment", not ph.getexif() and "comment" not in ph.info and "exif" not in ph.info, sid)
    check("image sizes", (abs(png.size[0] - 1241) <= 2 and abs(png.size[1] - 1754) <= 3), f"{sid} {png.size}")
    check("neutral file names", all(re.fullmatch(r"set_[ab]/(pdf|png|photo)/[0-9a-f]{10}\.(pdf|png|jpg)", f) for f in files.values()), sid)
    return hashlib.sha256(flat.encode()).hexdigest()

def main(data):
    data = pathlib.Path(data).resolve()
    mapping = json.loads((data / "mapping.json").read_text())
    T = {s: [json.loads(p.read_text()) for p in sorted((data / "truth" / s).glob("*.json"))] for s in WANT}
    allt = T["set_a"] + T["set_b"]
    check("set ids equal mapping", sorted(t["set_id"] for t in allt) == sorted(mapping), "")
    desc_to_product, spec = collections.defaultdict(set), {}
    for t in allt:
        sid = t["set_id"]
        for p in NUMBER_KEY:
            lines = t[p]["lines"]
            check("1 to 12 lines", 1 <= len(lines) <= 12, f"{sid} {p}")
            check("line numbers run 1..n", [l["line"] for l in lines] == list(range(1, len(lines) + 1)), f"{sid} {p}")
            check("no product twice on one paper", len({l["product"] for l in lines}) == len(lines), f"{sid} {p}")
            check("no description twice on one paper", len({l["description"].lower() for l in lines}) == len(lines), f"{sid} {p}")
            for l in lines:
                desc_to_product[l["description"].lower()].add(l["product"]); spec[l["product"]] = l["spec"]
                if "unit_price" in l: check("line arithmetic", D(l["qty"]) * D(l["unit_price"]) == D(l["amount"]), f"{sid} {p} {l['line']}")
            if p != "delivery_note":
                sub = sum(D(l["amount"]) for l in lines)
                tax = (sub * D(t[p]["tax_rate"]) / 100).quantize(D("0.01"), "ROUND_HALF_UP")
                check("totals arithmetic", sub == D(t[p]["subtotal"]) and tax == D(t[p]["tax_amount"]) and sub + tax == D(t[p]["total"]), f"{sid} {p}")
        stored = sorted([(m["order"], m["delivery_note"], m["invoice"]) for m in t["matches"]], key=str)
        check("matches equal independent matching", stored == rematch(t), f"{sid} {stored} {rematch(t)}")
        for i, p in enumerate(NUMBER_KEY):
            seen = sorted(x[i] for x in stored if x[i] is not None)
            check("matches complete and one-to-one (every line once)", seen == [l["line"] for l in t[p]["lines"]], f"{sid} {p}")
        for v in t["variant_of"]:
            got = t[v["paper"]]["lines"][v["line"] - 1]["product"]; was = t["order"]["lines"][v["order_line"] - 1]["product"]
            check("variant link: same family, other variant", got != was and got.split("/")[0] == was.split("/")[0], sid)
        found = verdict(t)
        kinds = {k for k, _ in found}
        kind = kinds.pop() if len(kinds) == 1 else ("none" if not found else "MIXED")
        check("recomputed problem type equals truth", kind == t["problem_type"], f"{sid} {found} vs {t['problem_type']}")
        check("recomputed verdict equals truth", ("problem" if found else "pass") == t["verdict"], sid)
        check("one main problem (one item)", len({k for _, k in found}) == (0 if not found else 1), f"{sid} {found}")
        check("problem record names that item", (not found) == (not t["problems"]), sid)
        # over-delivery would be a second, unintended issue
        po = {l["product"]: l for l in t["order"]["lines"]}
        check("never delivered more than ordered", all(l["qty"] <= po[l["product"]]["qty"] for l in t["delivery_note"]["lines"] if l["product"] in po), sid)
        check("never billed below order price", all(D(l["unit_price"]) >= D(po[l["product"]]["unit_price"]) for l in t["invoice"]["lines"] if l["product"] in po), sid)
        r = t["delivery_note"]["remark"]
        if r:
            dn = t["delivery_note"]["lines"]
            m1 = re.match(r"S\.No (\d+): (\d+) \S+ received, rest pending$", r) or None
            m2 = re.match(r"Recd only (\d+) \S+ of S\.No (\d+)$", r)
            m3 = re.match(r"(.+) - not received yet$", r)
            if m1 or m2:
                k, q = (int(m1[1]), int(m1[2])) if m1 else (int(m2[2]), int(m2[1]))
                l = dn[k - 1]
                ok = l["qty"] == q and l["product"] in po and q < po[l["product"]]["qty"]
            elif m3:
                o = [x for x in po.values() if x["description"] == m3[1]]
                ok = bool(o) and o[0]["product"] not in {l["product"] for l in dn}
            else:
                ok = not re.search(r"reject|return|damaged|broken|missing|less|only", r, re.I) and re.search(r"accepted|OK|fine", r) is not None
            check("remark agrees with the values", ok, f"{sid} {r}")
        inv_desc = {l["product"]: l["description"] for l in t["invoice"]["lines"]}
        dn_desc = {l["product"]: l["description"] for l in t["delivery_note"]["lines"]}
        differs = any(po[k]["description"] != v for d_ in (inv_desc, dn_desc) for k, v in d_.items() if k in po)
        # a set with only substituted lines cannot show a wording difference on a matched line
        comparable = any(k in po for k in list(inv_desc) + list(dn_desc))
        if comparable: check("wording flag matches the pages", differs == t["wording_varies"], f"{sid} flag={t['wording_varies']}")
    for desc, ps in desc_to_product.items():
        check("a description means one product everywhere", len(ps) == 1, f"{desc} {ps}")
        p = next(iter(ps)); fam = p.split("/")[0]
        check("description carries its own distinguishing spec", re.search(spec[p], desc, re.I) is not None, f"{desc} {p}")
        for q in spec:
            if q != p and q.split("/")[0] == fam:
                check("description carries no sibling spec", re.search(spec[q], desc, re.I) is None, f"{desc} {p} vs {q}")
    # counts
    for s in WANT:
        c = collections.Counter(t["problem_type"] for t in T[s])
        check("exact category counts", dict(c) == WANT[s], f"{s} {dict(c)}")
        n = len(T[s])
        for key, f in (("signed", lambda t: t["delivery_note"]["signed"]), ("remark", lambda t: bool(t["delivery_note"]["remark"])), ("wording varies", lambda t: t["wording_varies"])):
            k = sum(map(f, T[s])); g = sum(f(t) for t in T[s] if t["verdict"] == "pass")
            check("half signed / remark / wording", k == n // 2, f"{s} {key} {k}/{n}")
            ng = sum(t["verdict"] == "pass" for t in T[s])
            check("that half is balanced across good and bad", g * 2 == ng, f"{s} {key} good {g}/{ng}")
    # duplicates and leakage
    sig = [json.dumps([t["order"]["buyer_name"], t["order"]["supplier_name"], sorted((l["product"], l["qty"]) for l in t["order"]["lines"])]) for t in allt]
    check("no duplicate sets", len(set(sig)) == len(sig), f"{len(sig) - len(set(sig))} duplicates")
    nums = [t[p][k] for t in allt for p, k in NUMBER_KEY.items()]
    check("document numbers unique", len(set(nums)) == len(nums), "")
    get = {
        "companies": lambda t: [t["order"]["buyer_name"], t["order"]["supplier_name"]],
        "addresses": lambda t: [t["order"]["buyer_address"], t["order"]["supplier_address"]],
        "item families": lambda t: [l["product"].split("/")[0] for p in NUMBER_KEY for l in t[p]["lines"]],
        "item descriptions": lambda t: [l["description"].lower() for p in NUMBER_KEY for l in t[p]["lines"]],
        "layouts": lambda t: list(t["layouts"].values()),
        "trades": lambda t: [t["trade"]],
    }
    for name, f in get.items():
        a = {x for t in T["set_a"] for x in f(t)}; b = {x for t in T["set_b"] for x in f(t)}
        check("no practice/test leakage", not a & b, f"{name}: {a & b}")
    check("at least 4 layouts in test", len({x for t in T["set_b"] for x in t["layouts"].values()}) >= 4, "")
    jobs = [(t, k, mapping[t["set_id"]][k]) for t in allt for k in NUMBER_KEY]
    with ThreadPoolExecutor(8) as ex:
        hashes = list(ex.map(lambda j: paper(data, *j), jobs))
    check("no two papers have identical text", len(set(hashes)) == len(hashes), "")
    listed = {f for v in mapping.values() for files in v.values() for f in files.values()}
    on_disk = {str(p.relative_to(data)) for s in WANT for p in (data / s).rglob("*") if p.is_file()}
    check("files on disk equal mapping", listed == on_disk, f"missing {len(listed - on_disk)} orphan {len(on_disk - listed)}")

    print("== own sets ==")
    for s, name in (("set_a", "practice"), ("set_b", "test")):
        ts = T[s]; n = len(ts)
        print(f"{s} ({name}): {n} sets = {sum(t['verdict']=='problem' for t in ts)} bad + {sum(t['verdict']=='pass' for t in ts)} good; {3*n} pages x 3 versions")
        print("  problem types:", dict(collections.Counter(t["problem_type"] for t in ts)))
        print("  signed", sum(t["delivery_note"]["signed"] for t in ts), "| remark", sum(bool(t["delivery_note"]["remark"]) for t in ts), "| wording varies", sum(t["wording_varies"] for t in ts))
        print("  features in good sets:", dict(collections.Counter(x for t in ts if t["verdict"] == "pass" for x in t["tags"])))
        print("  features in bad sets:", dict(collections.Counter(x for t in ts if t["verdict"] != "pass" for x in t["tags"])))
        ln = [len(t["order"]["lines"]) for t in ts]
        print("  order lines: min", min(ln), "max", max(ln), "total", sum(ln))
        opt = [t[p][k] for t in ts for p in NUMBER_KEY for k in LABELS if k in t[p]]
        print(f"  optional fields absent: {sum(v is None for v in opt)}/{len(opt)} = {sum(v is None for v in opt)/len(opt):.1%}")
        print("  layouts:", sorted({x for t in ts for x in t["layouts"].values()}))
    failed = 0
    for k, (n, bad, det) in results.items():
        print(f"{'PASS' if not bad else 'FAIL'}  {k}: {n - bad}/{n}")
        failed += bad
        for x in det[:5]: print("        ", x)
    print("OWN SETS:", "ALL CHECKS PASSED" if not failed else f"{failed} FAILURES")
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
