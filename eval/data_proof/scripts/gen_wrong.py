"""SET 3: wrong, missing or unreadable papers. usage: gen_wrong.py OUT_DIR"""
import datetime as dt, io, pathlib, random, shutil, sys
from PIL import ImageDraw, ImageFilter
from common import *
from gen_proof import WORLD

SEED = 63003
RULE = ("Three papers are needed: the purchase order, the delivery note and the bill. Answer not sure if a paper is missing, if a paper "
        "is for a different order number or from a different supplier than the others, if a needed value cannot be read, or if two "
        "copies of a paper disagree. Answer problem if readable values on papers that belong together show a billed rate above the "
        "ordered rate, a billed quantity above the delivered quantity, or a bill whose amounts or total do not add up; a problem that "
        "is proven this way wins over not sure. Otherwise answer pass.")
PLAN = {"test": dict(good_poor=25, missing_paper=6, duplicate=5, mixed_deals=6, other_supplier=5, cut_off=7, covered=8, blur_dark=8, contradiction=5, sum_wrong=5),
        "practice": {c: 1 for c in ["good_poor", "missing_paper", "duplicate", "mixed_deals", "other_supplier", "cut_off", "covered", "blur_dark", "contradiction", "sum_wrong"]}}
NAMES = dict(order="purchase order", delivery_note="delivery note", bill="bill")

# ---------------------------------------------------------------- the deal and its pages
def deal(r, w, trade=None):
    trade = trade or r.choice(list(w["cat"]))
    sup = r.choice(w["suppliers"][trade]); buy = r.choice(w["buyers"])
    n = r.choice([1, 2, 2, 3])
    lines = []
    for f in r.sample(list(w["cat"][trade]), n):
        v = r.choice(list(w["cat"][trade][f]["variants"])); x = w["cat"][trade][f]["variants"][v]
        rate = max(5, round(x["price"] * r.uniform(.94, 1.06)))
        lines.append(dict(desc=x["names"][0], unit=w["cat"][trade][f]["unit"], qty=r.randint(12, 180), rate=rate))
    date = dt.date(2026, 1, 8) + dt.timedelta(days=r.randrange(0, 320))
    return dict(trade=trade, sup=sup, buy=buy, lines=lines, order_no=f"PO-{r.randint(10000, 99999)}", date=date)

def paper(kind, d, r, design):
    """Returns (values, page). values: key -> printed string."""
    fd = lambda x: x.strftime("%d %b %Y")
    lines = [dict(l) for l in d["lines"]]
    vals, blocks = {}, []
    def v(key, text):
        vals[key] = text; return key
    v("order_no", d["order_no"])
    total = 0
    if kind == "order":
        issuer = d["buy"]; title = "PURCHASE ORDER"; no = ("Order Ref Date", fd(d["date"]))
        blocks.append(dict(type="fields", items=[("Order No", d["order_no"], "order_no"), ("Order Date", fd(d["date"]), None)]))
        blocks.append(dict(type="party", heading="Supplier", lines=[(d["sup"][0], v("supplier", d["sup"][0])), (d["sup"][1], None)]))
    else:
        issuer = d["sup"]; title = "DELIVERY NOTE" if kind == "delivery_note" else "INVOICE"
        v("supplier", d["sup"][0])
        num = ("Note No", d.get("dn_no") or f"DN-{r.randint(20000, 99999)}") if kind == "delivery_note" else ("Bill No", d.get("bill_no") or f"B/{r.randint(1000, 9999)}")
        d["dn_no" if kind == "delivery_note" else "bill_no"] = num[1]
        blocks.append(dict(type="fields", items=[(num[0], num[1], None), ("Date", fd(d["date"] + dt.timedelta(days=9 if kind == "delivery_note" else 11)), None),
                                                  ("Order No", d["order_no"], "order_no")]))
        blocks.append(dict(type="party", heading="Delivered To" if kind == "delivery_note" else "Bill To", lines=[(d["buy"][0], None), (d["buy"][1], None)]))
    rows = []
    for i, l in enumerate(lines):
        q = l.get("dqty", l["qty"]) if kind == "delivery_note" else l["qty"]
        row = [(str(i + 1), None), (l["desc"], v(f"desc{i}", l["desc"])), (str(q), v(f"qty{i}", str(q))), (l["unit"], None)]
        if kind != "delivery_note":
            rate = l["rate"]; amt = l.get("amt", q * rate) if kind == "bill" else q * rate
            total += amt
            row += [(money(rate), v(f"rate{i}", money(rate))), (money(amt), v(f"amt{i}", money(amt)))]
        rows.append(row)
    cols = [("S.No", False), ("Description", False), ("Qty", True), ("Unit", False)] + ([("Rate", True), ("Amount", True)] if kind != "delivery_note" else [])
    blocks.append(dict(type="table", cols=cols, rows=rows))
    if kind != "delivery_note":
        if kind == "bill": total = d.get("total", total)
        blocks.append(dict(type="totals", items=[("Order Total" if kind == "order" else "Bill Total", money(total), v("total", money(total)))]))
    if kind == "delivery_note":
        blocks.append(dict(type="sign", label="Received by", signed=True, seed=r.randrange(10**9)))
    else:
        blocks.append(dict(type="sign", label="Authorised signatory", signed=True, seed=r.randrange(10**9)))
    page = dict(title=title, issuer=issuer, blocks=blocks)
    if kind != "order": page["issuer_vid"] = "supplier"
    return vals, page

def needed_keys(kind, n):
    k = ["order_no", "supplier"] + [f"desc{i}" for i in range(n)] + [f"qty{i}" for i in range(n)]
    if kind != "delivery_note": k += [f"rate{i}" for i in range(n)]
    if kind == "bill": k += [f"amt{i}" for i in range(n)] + ["total"]
    return k

# ---------------------------------------------------------------- what can still be worked out
def num(s): return float(s.replace(",", ""))

def solve(vals, hidden):
    """Which hidden numbers follow from the visible ones on the same paper (amount = qty x rate, total = sum of amounts)."""
    known = {k: num(x) for k, x in vals.items() if k not in hidden and k[:3] in ("qty", "rat", "amt", "tot")}
    how = {}
    n = sum(k.startswith("qty") for k in vals)
    eqs = [(f"amt{i}", [f"qty{i}", f"rate{i}"]) for i in range(n) if f"rate{i}" in vals]
    changed = True
    while changed:
        changed = False
        for a, (q, rt) in eqs:
            miss = [k for k in (a, q, rt) if k not in known]
            if len(miss) == 1:
                m = miss[0]
                known[m] = known[q] * known[rt] if m == a else known[a] / known[rt if m == q else q]
                how[m] = [k for k in (a, q, rt) if k != m]; changed = True
        if eqs and "total" in vals:
            amts = [a for a, _ in eqs]
            miss = [k for k in amts + ["total"] if k not in known]
            if len(miss) == 1:
                m = miss[0]
                known[m] = sum(known[a] for a in amts) if m == "total" else known["total"] - sum(known[a] for a in amts if a != m)
                how[m] = [k for k in amts + ["total"] if k != m]; changed = True
    return how

def cover_set(vals, target):
    """Smallest greedy set of cells to hide so that target cannot be worked out."""
    hidden = {target}
    while True:
        how = solve(vals, hidden)
        if target not in how: return hidden
        # walk back from the target to a visible cell that helps work it out
        k = target
        while any(x in how for x in how[k]):
            k = next(x for x in how[k] if x in how)
        src = sorted(how[k], key=lambda k: {"amt": 0, "tot": 1, "rat": 2, "qty": 3}[k[:3]])
        hidden.add(src[0])

# ---------------------------------------------------------------- damage, applied to the finished image
def frac(mask, box):
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    H, W = mask.shape
    area = max(1, (x1 - x0) * (y1 - y0))
    return float(mask[max(0, y0):min(H, y1), max(0, x0):min(W, x1)].sum()) / area

def paint(im, mask, colour, ng, rough=6, edge=1.2):
    soft = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(edge)), np.float32)[..., None] / 255
    tex = ng.normal(0, rough, mask.shape)[..., None]
    a = np.asarray(im, np.float32)
    return Image.fromarray(np.clip(a * (1 - soft) + (np.array(colour, np.float32) + tex) * soft, 0, 255).astype(np.uint8))

def blob_mask(size, box, r, grow=1.0):
    W, H = size; x0, y0, x1, y1 = box
    cx, cy, a, b = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 * 1.55 * grow + 8, (y1 - y0) / 2 * 2.0 * grow + 6
    pts = []
    for k in range(40):
        th = 2 * np.pi * k / 40; j = r.uniform(1.0, 1.18)
        pts.append((cx + a * j * np.cos(th), cy + b * j * np.sin(th)))
    m = Image.new("L", size, 0); ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m) > 0

def finger_mask(size, box, r):
    W, H = size; x0, y0, x1, y1 = box
    cy = (y0 + y1) / 2; t = max((y1 - y0) * 1.9, 54)
    m = Image.new("L", size, 0); d = ImageDraw.Draw(m)
    tip = x0 - 16
    d.ellipse([tip, cy - t / 2, tip + t, cy + t / 2], fill=255)
    d.polygon([(tip + t / 2, cy - t / 2), (W, cy - t * .72), (W, cy + t * .72), (tip + t / 2, cy + t / 2)], fill=255)
    return np.asarray(m) > 0

def band_mask(size, ys, xs, r):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon([(xs[0], ys[0] - r.uniform(0, 3)), (xs[1], ys[0] - r.uniform(0, 3)), (xs[1], ys[1] + r.uniform(0, 3)), (xs[0], ys[1] + r.uniform(0, 3))], fill=255)
    return np.asarray(m) > 0

def paper_mask(size, H):
    """Where the sheet itself is in the image: the whole image for a clean page, the warped outline for a photo."""
    if H is None: return np.ones((size[1], size[0]), bool)
    pts = []
    for x, y in ((0, 0), (1241, 0), (1241, 1754), (0, 1754)):
        q = np.array(H) @ [x, y, 1]; pts.append((q[0] / q[2], q[1] / q[2]))
    m = Image.new("L", size, 0); ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m) > 0

def occlude(im, how, targets, boxes, r, ng, sheet):
    """Opaque stains, fingers or a folded flap over the target boxes. Returns (image, covered-mask)."""
    total = np.zeros((im.height, im.width), bool)
    # Paint consumes random numbers per box. Preserve the original test images
    # across Python hash seeds by fixing the three multi-box paint orders.
    legacy_orders = (
        ("amt0", "rate1", "amt1", "rate0"),
        ("amt0", "rate1", "amt1", "qty0"),
        ("amt0", "rate0", "total"),
    )
    keys = next((order for order in legacy_orders if set(order) == set(targets)), sorted(targets))
    tb = [boxes[k] for k in keys]
    if how == "fold":
        ys = (min(b[1] for b in tb) - 9, max(b[3] for b in tb) + 9)
        left = int(min(b[0] for b in tb) - 60)
        total = band_mask(im.size, ys, (left, im.width), r) & sheet
        im = paint(im, total, (222, 218, 208), ng, 3, .6)
        lines = im.copy(); d = ImageDraw.Draw(lines)
        d.line([(left, ys[0]), (im.width, ys[0])], fill=(150, 145, 135), width=3)
        d.line([(left, ys[1]), (im.width, ys[1])], fill=(105, 100, 92), width=4)
        im = Image.composite(lines, im, Image.fromarray((sheet * 255).astype(np.uint8)))
        return im, total
    for b in tb:
        if how == "finger":
            m = finger_mask(im.size, b, r); im = paint(im, m, (188, 134, 108), ng, 5, 2.0)
        else:
            m = blob_mask(im.size, b, r); im = paint(im, m, (92, 60, 34), ng, 9, 1.5)
        total |= m
    return im, total

def smear(im, targets, boxes, r):
    """Strong local blur over the targets (camera shake / water on the lens)."""
    mask = np.zeros((im.height, im.width), bool)
    soft = Image.new("L", im.size, 0); d = ImageDraw.Draw(soft)
    for k in targets:
        x0, y0, x1, y1 = boxes[k]
        d.rectangle([x0 - 26, y0 - 18, x1 + 26, y1 + 18], fill=255)
        mask[max(0, int(y0 - 14)):int(y1 + 14), max(0, int(x0 - 20)):int(x1 + 20)] = True
    soft = soft.filter(ImageFilter.GaussianBlur(6))
    return Image.composite(im.filter(ImageFilter.GaussianBlur(13)), im, soft), mask

def darken(im, ng):
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(4.0)), np.float32) * 0.022 + 3
    a += ng.normal(0, 7.0, a.shape[:2])[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def poor_look(im, style, boxes, r, ng, sheet):
    """Looks bad, everything still readable. Returns (image, opaque mask)."""
    opaque = np.zeros((im.height, im.width), bool)
    allb = list(boxes.values())
    def clear(m): return all(frac(m, b) == 0 for b in allb)
    def place(make, tries=3000):
        for _ in range(tries):
            m = make()
            if m.any() and clear(m): return m
        raise ValueError("no room for a mark")
    a = np.asarray(im, np.float32)
    if style == "dim":
        yy = np.linspace(0, 1, im.height)[:, None, None]
        return Image.fromarray(np.clip(a * (0.62 - 0.25 * yy) + ng.normal(0, 3, a.shape[:2])[..., None], 0, 255).astype(np.uint8)), opaque
    if style == "soft":
        return im.filter(ImageFilter.GaussianBlur(1.3)), opaque
    if style == "grainy":
        a = a + ng.normal(0, 16, a.shape[:2])[..., None]
        buf = io.BytesIO(); Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=32)
        return Image.open(buf).convert("RGB"), opaque
    if style == "stain_elsewhere":
        def make():
            x, y = r.uniform(80, im.width - 200), r.uniform(120, im.height - 200)
            return blob_mask(im.size, [x, y, x + r.uniform(60, 130), y + r.uniform(30, 70)], r)
        m = place(make); return paint(im, m, (110, 74, 40), ng, 10, 3), m
    if style == "finger_margin":
        def make():
            y = r.uniform(im.height * .55, im.height - 120); x = im.width - r.uniform(100, 180)
            return finger_mask(im.size, [x, y, x + 20, y + 40], r)
        m = place(make); return paint(im, m, (188, 134, 108), ng, 5, 2), m
    if style == "fold_blank":
        def make():
            y = r.uniform(im.height * .3, im.height - 150)
            return band_mask(im.size, (y, y + r.uniform(16, 34)), (0, im.width), r) & sheet
        m = place(make); return paint(im, m, (214, 209, 198), ng, 3, .8), m
    assert style == "see_through"              # a thin tea mark lying over figures that stay legible
    keys = [k for k in boxes if k.startswith(("qty", "total"))]
    b = boxes[r.choice(keys)]
    m = blob_mask(im.size, b, r, 1.6)
    soft = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32)[..., None] / 255
    return Image.fromarray(np.clip(a * (1 - soft * (1 - np.array([.86, .74, .55], np.float32))), 0, 255).astype(np.uint8)), opaque

# ---------------------------------------------------------------- cases
POOR = ["dim", "soft", "grainy", "stain_elsewhere", "finger_margin", "fold_blank", "see_through"]

def plan_case(split, cat, i, r, w):
    """Returns a case plan: list of paper dicts (kind, design-less content, damage) and notes."""
    d = deal(r, w)
    case = dict(cat=cat, i=i, deal=d, variant=None)
    papers = [dict(kind=k, deal=d, damage=None) for k in ("order", "delivery_note", "bill")]
    by = {p["kind"]: p for p in papers}
    if cat == "missing_paper":
        gone = ["order", "delivery_note", "bill"][i % 3]; papers = [p for p in papers if p["kind"] != gone]; case["variant"] = gone
    elif cat == "duplicate":
        gone = ["delivery_note", "bill", "order"][i % 3]; twice = {"delivery_note": "bill", "bill": "delivery_note", "order": "bill"}[gone]
        papers = [p for p in papers if p["kind"] != gone]; papers.append(dict(kind=twice, deal=d, damage=None, copy_of=by[twice]))
        case["variant"] = f"{twice} sent twice, {gone} absent"
    elif cat == "mixed_deals":
        kind = ["delivery_note", "bill", "order"][i % 3]
        other = dict(d, order_no=f"PO-{r.randint(10000, 99999)}", date=d["date"] + dt.timedelta(days=r.randint(20, 60)),
                     lines=[dict(l, qty=l["qty"] + r.randint(3, 40)) for l in d["lines"]])
        by[kind]["deal"] = other; by[kind]["foreign"] = True; case["variant"] = kind
    elif cat == "other_supplier":
        kind = ["bill", "delivery_note"][i % 4 == 3]
        others = [s for t in w["suppliers"] for s in w["suppliers"][t] if s[0] != d["sup"][0]]
        by[kind]["deal"] = dict(d, sup=r.choice(others)); by[kind]["foreign"] = True; case["variant"] = kind
    elif cat == "sum_wrong":
        l = r.choice(d["lines"])
        if i % 2 == 0:
            l["amt"] = l["qty"] * l["rate"] + r.choice([100, 90, l["rate"] * 2]); case["variant"] = "line amount"
        else:
            d["total"] = sum(x["qty"] * x["rate"] for x in d["lines"]) + r.choice([100, 500, 1000]); case["variant"] = "total"
    elif cat == "contradiction":
        kind = ["bill", "delivery_note", "order"][i % 3]
        alt = dict(d, lines=[dict(l) for l in d["lines"]])
        k = r.randrange(len(d["lines"]))
        if kind == "delivery_note": alt["lines"][k]["dqty"] = alt["lines"][k]["qty"] - r.randint(2, 8)
        else:                                   # second bill copy shows a higher rate, second order copy a lower one
            step = max(3, round(alt["lines"][k]["rate"] * .06))
            alt["lines"][k]["rate"] += step if kind == "bill" else -step
        papers.append(dict(kind=kind, deal=alt, damage=None, second=by[kind]))
        case["variant"] = kind
    elif cat in ("covered", "blur_dark", "cut_off"):
        n = len(d["lines"]); k = r.randrange(n)
        if cat == "covered":
            opts = [("bill", f"rate{k}"), ("delivery_note", f"qty{k}"), ("order", f"rate{k}"), ("bill", f"qty{k}"), ("bill", "total"), ("order", f"qty{k}")]
            kind, key = opts[i % 6]
            how = ["stain", "finger", "stain", "fold"][i % 4]
            recover = split == "test" and i >= 6
            if recover:
                kind, key = "bill", f"rate{k}"; how = "stain"
                if i == 7: case["raise"] = k
            by[kind]["damage"] = dict(how=how, key=key, recover=recover)
        elif cat == "cut_off":
            kind, key = [("bill", "total"), ("delivery_note", f"qty{k}"), ("order", f"rate{k}")][i % 3]
            recover = split == "test" and i == 6
            if recover: kind, key = "bill", "total"
            by[kind]["damage"] = dict(how="cut", key=key, recover=recover)
        else:
            how = ["blur_all", "dark", "smear", "smear"][i % 4]
            kind = ["bill", "delivery_note", "order", "bill", "bill", "order", "delivery_note", "delivery_note"][i % 8]
            key = f"qty{k}" if kind == "delivery_note" else f"rate{k}"
            by[kind]["damage"] = dict(how=how, key=key, recover=False)
        case["variant"] = f"{kind}:{by[kind]['damage']['how']}"
    elif cat == "good_poor":
        styles = [POOR[i % len(POOR)]] + ([POOR[(i + 3) % len(POOR)]] if i % 3 == 0 else [])
        for j, st in enumerate(styles):
            papers[(i + j) % 3]["damage"] = dict(how="poor", style=st)
        case["variant"] = "+".join(styles)
    if case.get("raise") is not None:        # billed rate above the order, readable once the hidden rate is worked out
        k = case["raise"]
        by["order"]["deal"] = dict(d, lines=[dict(l) for l in d["lines"]])
        by["order"]["deal"]["lines"][k]["rate"] = d["lines"][k]["rate"] - max(2, round(d["lines"][k]["rate"] * .08))
    return case, papers

def decide(values, n):
    """values: list of dicts(paper, key, status, value). The rule, applied by code."""
    got = {(v["paper"], v["key"]): num(v["value"]) for v in values if v["status"] == "found" and v["key"][:3] in ("qty", "rat", "amt", "tot")}
    proven = []
    for i in range(n):
        br, orr = got.get(("bill", f"rate{i}")), got.get(("order", f"rate{i}"))
        bq, dq = got.get(("bill", f"qty{i}")), got.get(("delivery_note", f"qty{i}"))
        amt = got.get(("bill", f"amt{i}"))
        if br is not None and orr is not None and br > orr: proven.append(f"line {i+1}: billed rate above ordered rate")
        if bq is not None and dq is not None and bq > dq: proven.append(f"line {i+1}: billed more than delivered")
        if None not in (br, bq, amt) and bq * br != amt: proven.append(f"line {i+1}: amount is not qty x rate")
    amts = [got.get(("bill", f"amt{i}")) for i in range(n)]
    if None not in amts and ("bill", "total") in got and sum(amts) != got["bill", "total"]: proven.append("total is not the sum of the amounts")
    if proven: return "problem", proven
    bad = [f"{v['paper']} {v['key']} {v['status']}" for v in values if v["status"] != "found"]
    return ("not sure", bad) if bad else ("pass", [])

def build_split(out, split):
    w = WORLD[split]; name = Namer(f"{SEED}-{split}-names")
    designs = PRACTICE_DESIGNS if split == "practice" else TEST_DESIGNS
    cases, specs = [], []
    c = 0
    for cat, count in PLAN[split].items():
        for i in range(count):
            r = random.Random(f"{SEED}-{split}-{cat}-{i}")
            case, papers = plan_case(split, cat, i if split == "test" else {"contradiction": 0, "covered": 1}.get(cat, i), r, w)
            design = designs[c % len(designs)]; case.update(design=design, id=name(), r=r, photo=c % 2 == 1); c += 1
            for p in papers:
                if "copy_of" in p:
                    p["name"] = name(); p["vals"] = p["copy_of"]["vals"]; p["src"] = p["copy_of"]["name"]; p["photo"] = not case["photo"]
                    continue
                if "second" in p:
                    p["deal"].setdefault("dn_no", p["second"]["deal"].get("dn_no")); p["deal"].setdefault("bill_no", p["second"]["deal"].get("bill_no"))
                vals, page = paper(p["kind"], p["deal"], random.Random(f"{case['id']}-{p['kind']}"), design)
                p.update(vals=vals, name=name(), photo=case["photo"])
                p["src"] = p["name"]
                specs.append(dict(name=p["name"], design=design, page=page))
            cases.append((case, papers))
    rendered = render_pages(out / "work", specs)
    d = out / split
    counts = {}
    for case, papers in cases:
        r = case["r"]; n = len(case["deal"]["lines"])
        order = list(range(len(papers))); r.shuffle(order)
        images, statuses = [], {}
        for p in papers:
            got = rendered[p["src"]]
            ng = np.random.default_rng(int(p["name"], 16) % 2**32)
            if p["photo"]:
                tmp = out / "work" / f"{p['name']}.jpg"; H = take_photo(got["png"], str(tmp), p["name"])
                im = Image.open(tmp).convert("RGB"); boxes = {k: warp_box(H, b) for k, b in got["boxes"].items() if not k.startswith("sig")}
            else:
                H = None; im = Image.open(got["png"]).convert("RGB"); boxes = {k: b for k, b in got["boxes"].items() if not k.startswith("sig")}
            dmg = p["damage"]; hidden = set(); effect = None
            if dmg and dmg["how"] == "poor":
                for attempt in range(20):
                    try:
                        im2, mask = poor_look(im, dmg["style"], boxes, r, ng, paper_mask(im.size, H)); break
                    except ValueError:
                        dmg["style"] = "soft"
                im = im2; effect = dmg["style"]
            elif dmg:
                how = dmg["how"]; effect = how
                targets = {dmg["key"]} if dmg["recover"] else cover_set(p["vals"], dmg["key"])
                if how in ("blur_all", "dark"):
                    im = im.filter(ImageFilter.GaussianBlur(12)) if how == "blur_all" else darken(im, ng)
                    hidden = set(boxes)
                elif how == "cut":
                    if dmg["recover"]:
                        cut = int(boxes["total"][1] - 6); im = im.crop((0, 0, im.width, cut)); hidden = {k for k, b in boxes.items() if b[1] >= cut}
                    else:
                        cut = int(min(boxes[k][0] for k in targets) - 7); im = im.crop((0, 0, cut, im.height))
                        hidden = {k for k, b in boxes.items() if b[2] > cut}
                        # nothing may be left half-visible: a value crossed by the cut must be mostly gone
                        assert all(b[0] >= cut or b[2] <= cut or (cut - b[0]) / (b[2] - b[0]) < .25 for b in boxes.values()), (case["id"], cut)
                else:
                    if how == "smear": im, mask = smear(im, targets, boxes, r)
                    else: im, mask = occlude(im, how, targets, boxes, r, ng, paper_mask(im.size, H))
                    for k, b in boxes.items():
                        f = frac(mask, b)
                        if f > .5: hidden.add(k)
                        elif f > .06:          # half covered: cover it completely so there is no doubt
                            if how == "smear": im, m2 = smear(im, [k], boxes, r)
                            else: im, m2 = occlude(im, "stain", [k], boxes, r, ng, paper_mask(im.size, H))
                            mask = mask | m2; hidden.add(k)
                assert targets <= hidden, (case["id"], targets, hidden)
            ext = "jpg" if p["photo"] else "png"
            path = d / "images" / f"{p['name']}.{ext}"
            if ext == "jpg": im.save(path, "JPEG", quality=88 if dmg else 80)
            else: im.save(path)
            if p["src"] == p["name"]: shutil.copy(got["pdf"], d / "pdf" / f"{p['name']}.pdf")
            p.update(image=f"images/{p['name']}.{ext}", boxes=boxes, hidden=hidden, effect=effect)
        images = [papers[k] for k in order]
        # ---- what is known about every needed value
        values = []
        for kind in ("order", "delivery_note", "bill"):
            mine = [p for p in images if p["kind"] == kind]
            for key in needed_keys(kind, n):
                item = dict(paper=kind, key=key, status="missing", value=None, image=None, box=None)
                usable = [p for p in mine if not p.get("foreign")]
                if usable:
                    texts = {p["vals"][key] for p in usable}
                    p = usable[0]
                    item.update(image=p["image"], box=p["boxes"][key])
                    if len(texts) > 1:
                        item.update(status="ambiguous", conflicting=sorted(texts),
                                    copies=[dict(image=q["image"], box=q["boxes"][key], value=q["vals"][key]) for q in usable])
                    elif key not in p["hidden"]:
                        item.update(status="found", value=p["vals"][key])
                    else:
                        how = solve(p["vals"], p["hidden"])
                        if key in how: item.update(status="found", value=p["vals"][key], recoverable_from=how[key])
                        else: item.update(status="unreadable", true_value=p["vals"][key])
                values.append(item)
        verdict, reasons = decide(values, n)
        counts[verdict] = counts.get(verdict, 0) + 1
        dump(d / "truth" / f"{case['id']}.json", dict(case=case["id"], category=case["cat"], variant=case["variant"], version="photo" if case["photo"] else "clean",
             design=case["design"], rule=RULE, lines=n, images=[p["image"] for p in images],
             papers=[dict(image=p["image"], pdf=f"pdf/{p['src']}.pdf", type=p["kind"], belongs=not p.get("foreign"), damage=p["effect"], hidden=sorted(p["hidden"])) for p in images],
             needed=values, verdict=verdict, reasons=reasons))
    print(split, len(cases), "cases", counts)

def main(out):
    out = fresh(out, "images", "pdf", "truth")
    for split in ("practice", "test"): build_split(out, split)
    shutil.rmtree(out / "work")

if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve())
