"""Plans the sets, writes truth JSON and page HTML. Deterministic for a given SEED.
usage: gen.py DATA_DIR"""
import datetime as dt, json, pathlib, random, re, shutil, sys
from decimal import Decimal, ROUND_HALF_UP
import catalog, layouts

SEED = 20261228
FIELDS = {"order": ["delivery_date", "payment_terms", "quote_ref", "buyer_tax_no", "supplier_tax_no"],
          "delivery_note": ["po_ref", "vehicle_no", "supplier_tax_no"],
          "invoice": ["po_ref", "dn_ref", "due_date", "supplier_tax_no", "buyer_tax_no"]}
TAX = {"building": 18, "electrical": 18, "food": 5, "office": 12, "plumbing": 18, "paint": 18, "cleaning": 12}
QTY = {"bag": (20, 300, 5), "Nos": (6, 200, 2), "ton": (3, 24, 1), "box": (5, 60, 1), "coil": (2, 20, 1), "m": (50, 500, 10),
       "tin": (2, 30, 1), "kg": (10, 120, 5), "pkt": (10, 100, 5), "roll": (10, 100, 5), "ream": (10, 90, 5), "pail": (2, 20, 1),
       "can": (2, 30, 1), "pair": (10, 80, 2)}
UNIT_ALT = {"bag": ["bag", "bags", "Bag"], "Nos": ["Nos", "pcs", "No.", "EA"], "ton": ["ton", "MT", "tonne"], "box": ["box", "bx", "Box"],
            "coil": ["coil", "coils", "Coil"], "m": ["m", "mtr", "Mtr"], "tin": ["tin", "tins", "Tin"], "kg": ["kg", "Kg", "kgs"],
            "pkt": ["pkt", "packet", "Pkt"], "roll": ["roll", "rolls", "Roll"], "ream": ["ream", "reams", "Ream"],
            "pail": ["pail", "pails", "Pail"], "can": ["can", "cans", "Can"], "pair": ["pair", "pairs", "Pair"]}
COUNTS = {"set_a": {"billed_over_delivered": 3, "price_raised": 3, "billed_not_ordered": 2, "billed_not_delivered": 2, "wrong_variant": 2, "none": 8},
          "set_b": {"billed_over_delivered": 16, "price_raised": 14, "billed_not_ordered": 10, "billed_not_delivered": 10, "wrong_variant": 10, "none": 40}}
GOOD_TAGS = ["short_delivery_billed_correctly", "similar_items", "reordered", "price_format"]
N_LINES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
N_WEIGHT = [6, 12, 16, 15, 12, 10, 8, 6, 5, 4, 3, 3]
PAY = ["Net 15 days", "Net 30 days", "30 days from bill date", "Cash on delivery", "50% advance"]
REMARK_DAMAGE = ["1 carton dented, goods OK", "Outer wrap torn - contents accepted", "2 packs damp outside, accepted",
                 "Packing loose on arrival, accepted", "One box corner crushed, contents fine", "Label smudged on 1 pack, accepted",
                 "Small scratches on packing, accepted"]

def D(x): return Decimal(str(x)).quantize(Decimal("0.01"), ROUND_HALF_UP)
def num(x):
    x = D(x); return int(x) if x == int(x) else float(x)
def half(x): return num(Decimal(round(float(x) * 2)) / 2)

def fmt_money(x, style):
    x = D(x); whole = x == int(x)
    if style == "comma2": return f"{x:,.2f}"
    if style == "plain2": return f"{x:.2f}"
    if style == "plain": return f"{int(x)}" if whole else f"{x:.2f}"
    return f"{int(x):,}" if whole else f"{x:,.2f}"          # comma0
STYLES = ["comma2", "plain", "plain2", "comma0"]

def balanced(r, n, frac=0.5):
    k = round(n * frac); a = [True] * k + [False] * (n - k); r.shuffle(a); return a

def plan(split, r):
    types = [t for t, c in COUNTS[split].items() for _ in range(c)]
    n = len(types)
    plans = [dict(type=t) for t in types]
    bad = [p for p in plans if p["type"] != "none"]; good = [p for p in plans if p["type"] == "none"]
    # wording: exactly half, spread evenly over each problem type
    by = {}
    for p in plans: by.setdefault(p["type"], []).append(p)
    odd = 0
    for t, g in by.items():
        k = len(g) // 2
        if len(g) % 2: k += odd; odd ^= 1
        for p, v in zip(g, balanced(r, len(g), k / len(g))): p["vary"] = v
    for g in (bad, good):
        for key in ("signed", "remark"):
            for p, v in zip(g, balanced(r, len(g))): p[key] = v
    for p, v in zip(bad, balanced(r, len(bad))): p["reorder"] = v
    for p, v in zip(bad, balanced(r, len(bad), 0.4)): p["similar"] = v
    for p, v in zip(bad, balanced(r, len(bad), 0.25)): p["short_ok"] = v
    for p in bad: p["tags"] = []
    # every good set gets one to three tempting-but-fine features; each feature is used equally often
    for p in good: p["tags"] = set()
    order = list(range(len(good))); r.shuffle(order)
    for j, i in enumerate(order): good[i]["tags"].add(GOOD_TAGS[j % 4])
    for tag in GOOD_TAGS:
        for p in r.sample(good, max(1, len(good) // 5)): p["tags"].add(tag)
    for p in good:
        p["short_ok"] = "short_delivery_billed_correctly" in p["tags"]
        p["similar"] = "similar_items" in p["tags"]; p["reorder"] = "reordered" in p["tags"]
    sub = {"billed_over_delivered": ["short"] * 3 + ["full"], "wrong_variant": ["both", "invoice_only", "both", "dn_only", "both", "invoice_only", "both", "dn_only", "both", "invoice_only"]}
    for t, cyc in sub.items():
        for i, p in enumerate(by.get(t, [])): p["mode"] = cyc[i % len(cyc)]
    r.shuffle(plans)
    # make sure the long end of the 1..12 range is there, in good and bad sets alike
    pool = [p for p in plans if p["type"] in ("none", "billed_over_delivered", "price_raised")]
    good_p = [p for p in pool if p["type"] == "none"]; bad_p = [p for p in pool if p["type"] != "none"]
    k = 1 if split == "set_a" else 4
    for j, p in enumerate(r.sample(good_p, k) + r.sample(bad_p, k)): p["n"] = (12, 11)[j % 2]
    return plans

def make_set(split, idx, p, r, world, ctx):
    cat = world["cat"]; trades = list(cat)
    trade = trades[idx % len(trades)]
    fams = cat[trade]
    buyer = r.choice(world["buyers"]); supplier = r.choice(world["suppliers"][trade])
    lays = world["layouts"]
    lay_o = lays[idx % len(lays)]; lay_s = lays[(idx // len(lays) + idx + 1) % len(lays)]
    t = p["type"]
    n = r.choices(N_LINES, N_WEIGHT)[0]
    n = p.get("n", n)
    if t == "billed_not_delivered": n = max(n, 2)
    if t == "billed_not_ordered": n = min(n, 11)
    if p["similar"] or p["short_ok"] and t != "none": n = max(n, 2)
    if t == "none" and ("reordered" in p["tags"] or "similar_items" in p["tags"]): n = max(n, 3)
    if t != "none" and p["reorder"]: n = max(n, 2)
    # ---- pick ordered items
    fam_names = list(fams); r.shuffle(fam_names)
    keys = []
    if "price_format" in p["tags"]:
        big = [(f, v) for f in fams for v, x in fams[f]["variants"].items() if x["price"] >= 1100]
        if big: keys.append(r.choice(big))
    if p["similar"]:
        f = keys[0][0] if keys else fam_names[0]
        have = [v for _, v in keys]
        others = [v for v in fams[f]["variants"] if v not in have]; r.shuffle(others)
        for v in others[:2 - len(keys)]: keys.append((f, v))
    if t == "billed_not_ordered": n = min(n, len(fams) - 1)      # keep one family unused for the extra item
    n = max(n, len(keys))
    for f in fam_names:
        if len(keys) >= n: break
        if f not in [k[0] for k in keys]: keys.append((f, r.choice(list(fams[f]["variants"]))))
    # more lines than families: add further variants (these become similar-item pairs)
    rest = [(f, v) for f in fams for v in fams[f]["variants"] if (f, v) not in keys]; r.shuffle(rest)
    while len(keys) < n and rest: keys.append(rest.pop())
    r.shuffle(keys); n = len(keys)
    po = []
    for f, v in keys:
        u = fams[f]["unit"]; lo, hi, step = QTY[u]; x = fams[f]["variants"][v]
        price = x["price"] * r.uniform(0.93, 1.07)
        price = num(round(price)) if x["price"] >= 100 else half(price)
        po.append(dict(f=f, v=v, unit=u, qty=r.randrange(lo, hi + 1, step), price=price))
    # ---- what arrives and what is billed
    dn = [dict(l, src=i) for i, l in enumerate(po)]
    inv = [dict(l, src=i) for i, l in enumerate(po)]
    order_of = list(range(n)); r.shuffle(order_of)
    target = order_of[0]; spare = order_of[1:]
    mode = p.get("mode")
    short_lines = []
    def shorten(i):
        q = po[i]["qty"]; q2 = max(1, int(q * r.uniform(0.4, 0.92)))
        q2 = min(q2, q - 1)
        for coll in (dn, inv):
            for l in coll:
                if l["src"] == i: l["qty"] = q2
        short_lines.append(i)
    if p["short_ok"]:
        pool = spare if t != "none" else order_of
        pool = [i for i in pool if po[i]["qty"] > 1]
        for i in pool[:r.choice([1, 1, 2])]: shorten(i)
    detail = None
    drop_dn, drop_inv = set(), set()
    if t == "none" and n >= 3 and r.random() < 0.2:
        cand = [i for i in order_of if i not in short_lines]
        if cand: drop_dn.add(cand[-1]); drop_inv.add(cand[-1])
    dnl = {l["src"]: l for l in dn}; invl = {l["src"]: l for l in inv}
    if t == "billed_over_delivered":
        q = po[target]["qty"]
        if mode == "short":
            got = min(q - 1, max(1, int(q * r.uniform(0.6, 0.95)))); dnl[target]["qty"] = got; invl[target]["qty"] = q
        else:
            dnl[target]["qty"] = q; invl[target]["qty"] = q + max(1, int(q * r.uniform(0.02, 0.15)))
    elif t == "price_raised":
        old = po[target]["price"]
        new = half(old * r.uniform(1.025, 1.15))
        if new - old < 0.5: new = num(old + 0.5)
        invl[target]["price"] = new
    elif t == "billed_not_delivered":
        drop_dn.add(target)
    elif t == "billed_not_ordered":
        used = {l["f"] for l in po}
        f = r.choice([f for f in fams if f not in used]); v = r.choice(list(fams[f]["variants"]))
        u = fams[f]["unit"]; lo, hi, step = QTY[u]
        extra = dict(f=f, v=v, unit=u, qty=r.randrange(lo, hi + 1, step), price=num(fams[f]["variants"][v]["price"]), src=None)
        dn.insert(r.randint(0, len(dn)), dict(extra)); inv.insert(r.randint(0, len(inv)), dict(extra))
    elif t == "wrong_variant":
        ordered = {(l["f"], l["v"]) for l in po}
        ok = [i for i in order_of if any((po[i]["f"], w) not in ordered for w in fams[po[i]["f"]]["variants"])]
        if not ok:
            # every variant of every family here is ordered: drop one sibling line to free a variant
            raise ValueError("retry")
        target = ok[0]; f = po[target]["f"]
        w = r.choice([w for w in fams[f]["variants"] if (f, w) not in ordered])
        if mode in ("both", "dn_only"): dnl[target]["v"] = w; dnl[target]["variant_of"] = target
        if mode in ("both", "invoice_only"): invl[target]["v"] = w; invl[target]["variant_of"] = target
    dn = [l for l in dn if l["src"] not in drop_dn]
    inv = [l for l in inv if l["src"] not in drop_inv]
    if p["reorder"]:
        for coll in (dn, inv):
            before = [l["src"] for l in coll]
            for _ in range(20):
                r.shuffle(coll)
                if [l["src"] for l in coll] != before or len(coll) < 2: break
    # ---- wording and units
    vary = p["vary"]
    names = {}
    for l in po + dn + inv:
        k = (l["f"], l["v"])
        if k not in names:
            alts = fams[l["f"]]["variants"][l["v"]]["names"]
            a = r.randrange(1, len(alts)) if vary else 0
            b = a if (not vary or r.random() < 0.5) else r.randrange(1, len(alts))
            names[k] = (alts[0], alts[a], alts[b])
    units = {}
    for kind in ("delivery_note", "invoice"):
        for u in QTY:
            units[kind, u] = r.choice(UNIT_ALT[u][1:]) if vary and r.random() < 0.6 else u
    # ---- numbers, dates, header fields
    ctx["serial"] += r.randint(3, 40); s = ctx["serial"]
    base = dt.date(2026, 1, 5) + dt.timedelta(days=r.randrange(0, 320))
    d_dn = base + dt.timedelta(days=r.randint(3, 14)); d_inv = d_dn + dt.timedelta(days=r.randint(0, 4))
    taxno = lambda name: "%02d-%s-%06d-%d" % (random.Random(name).randint(10, 89), "".join(random.Random(name + "x").sample("BCDFGHJKLMNPQRSTVWXZ", 2)), random.Random(name + "n").randint(100000, 999999), random.Random(name + "c").randint(1, 9))
    initials = lambda name: "".join(w[0] for w in re.findall(r"[A-Za-z]+", name))[:3].upper()
    po_no = f"{initials(buyer[0])}/PO/{s:05d}" if ctx["bi"][buyer[0]] % 2 else f"PO-{initials(buyer[0])}{s:05d}"
    dn_no = f"{initials(supplier[0])}-DC-{s + 4100}"
    inv_no = f"{initials(supplier[0])}/26/{s + 7300}"
    vals = dict(delivery_date=str(base + dt.timedelta(days=r.randint(5, 15))), payment_terms=r.choice(PAY),
                quote_ref=f"QT-{r.randint(1000, 9999)}", buyer_tax_no=taxno(buyer[0]), supplier_tax_no=taxno(supplier[0]),
                po_ref=po_no, dn_ref=dn_no, due_date=str(d_inv + dt.timedelta(days=r.choice([15, 30, 45]))),
                vehicle_no=f"ZT {r.randint(1, 40):02d} {''.join(r.sample('ABCDEFGHJKLMNPRSTUV', 2))} {r.randint(1000, 9999)}")
    absent = ctx["absent"]
    opt = lambda kind, k: None if absent[kind, k][idx] else vals[k]
    pf = {k: r.choice(STYLES) for k in ("order", "invoice")}
    if "price_format" in p["tags"]:
        pf["order"], pf["invoice"] = r.choice([("plain", "comma2"), ("comma2", "plain")])
    scode = lambda owner, l, pref: f"{pref}-{random.Random(f'{owner}|{l['f']}|{l['v']}').randint(10000, 99999)}"
    def line_out(kind, i, l):
        lay = lay_o if kind == "order" else lay_s
        k = (l["f"], l["v"])
        d = dict(line=i + 1, product=f"{l['f']}/{l['v']}", spec=fams[l["f"]]["variants"][l["v"]]["spec"],
                 item_code=(scode(buyer[0] if kind == "order" else supplier[0], l, initials(buyer[0] if kind == "order" else supplier[0])) if layouts.HAS_CODE[lay] else None),
                 description=names[k][{"order": 0, "delivery_note": 1, "invoice": 2}[kind]],
                 qty=l["qty"], unit=l["unit"] if kind == "order" else units[kind, l["unit"]])
        if kind != "delivery_note":
            d["unit_price"] = num(l["price"]); d["amount"] = num(D(l["price"]) * l["qty"])
        return d
    head = dict(buyer_name=buyer[0], buyer_address=buyer[1], supplier_name=supplier[0], supplier_address=supplier[1])
    rate = TAX[trade]
    def totals(lines):
        sub = sum(D(l["amount"]) for l in lines); tax = D(sub * rate / 100)
        return dict(subtotal=num(sub), tax_rate=rate, tax_amount=num(tax), total=num(sub + tax))
    docs = {}
    ol = [line_out("order", i, l) for i, l in enumerate(po)]
    docs["order"] = dict(po_number=po_no, date=str(base), **head, **{k: opt("order", k) for k in FIELDS["order"]}, lines=ol, **totals(ol))
    dl = [line_out("delivery_note", i, l) for i, l in enumerate(dn)]
    docs["delivery_note"] = dict(dn_number=dn_no, date=str(d_dn), **head, **{k: opt("delivery_note", k) for k in FIELDS["delivery_note"]}, lines=dl)
    il = [line_out("invoice", i, l) for i, l in enumerate(inv)]
    docs["invoice"] = dict(invoice_number=inv_no, date=str(d_inv), **head, **{k: opt("invoice", k) for k in FIELDS["invoice"]}, lines=il, **totals(il))
    # ---- remark
    remark = None
    if p["remark"]:
        cands = []
        for j, l in enumerate(dn):
            if l["src"] is not None and l["qty"] < po[l["src"]]["qty"]:
                u = units["delivery_note", l["unit"]]
                cands.append(r.choice([f"S.No {j+1}: {l['qty']} {u} received, rest pending", f"Recd only {l['qty']} {u} of S.No {j+1}"]))
        here = {l["src"] for l in dn}
        for i, l in enumerate(po):
            if i not in here:
                cands.append(f"{names[(l['f'], l['v'])][0]} - not received yet")
        remark = r.choice(cands) if cands and r.random() < 0.75 else r.choice(REMARK_DAMAGE)
    docs["delivery_note"]["signed"] = p["signed"]
    docs["delivery_note"]["remark"] = remark
    # ---- truth links
    dmap = {l["src"]: j + 1 for j, l in enumerate(dn) if l["src"] is not None and "variant_of" not in l}
    imap = {l["src"]: j + 1 for j, l in enumerate(inv) if l["src"] is not None and "variant_of" not in l}
    matches = [dict(order=i + 1, delivery_note=dmap.get(i), invoice=imap.get(i)) for i in range(n)]
    # products on delivery/invoice with no order line, paired with each other
    loose = {}
    for kind, coll in (("delivery_note", dn), ("invoice", inv)):
        for j, l in enumerate(coll):
            if l["src"] is None or "variant_of" in l:
                loose.setdefault((l["f"], l["v"]), dict(order=None, delivery_note=None, invoice=None))[kind] = j + 1
    matches += list(loose.values())
    variant_of = [dict(paper=kind, line=j + 1, order_line=l["variant_of"] + 1)
                  for kind, coll in (("delivery_note", dn), ("invoice", inv)) for j, l in enumerate(coll) if "variant_of" in l]
    truth = dict(set_id=f"{'A' if split == 'set_a' else 'B'}{idx+1:03d}", split=split, trade=trade, layouts=dict(order=lay_o, delivery_note=lay_s, invoice=lay_s),
                 wording_varies=vary, **docs, matches=matches, variant_of=variant_of)
    truth.update(judge(truth))
    assert truth["problem_type"] == t, (truth["set_id"], t, truth["problem_type"], truth["problems"])
    assert len(truth["problems"]) >= 1 if t != "none" else not truth["problems"]
    truth["tags"] = tags(truth, pf)
    truth["price_styles"] = pf
    return truth, pf

def judge(t):
    """Verdict from the printed values and the line links only."""
    po, dn, inv = t["order"]["lines"], t["delivery_note"]["lines"], t["invoice"]["lines"]
    probs = []
    if t["variant_of"]:
        for v in t["variant_of"]:
            line = t[v["paper"]]["lines"][v["line"] - 1]; o = po[v["order_line"] - 1]
            probs.append(dict(type="wrong_variant", paper=v["paper"], line=v["line"], description=line["description"],
                              ordered=o["description"], ordered_product=o["product"], got_product=line["product"]))
    else:
        for m in t["matches"]:
            o, d, i = m["order"], m["delivery_note"], m["invoice"]
            if i is None: continue
            x = inv[i - 1]
            base = dict(line=i, description=x["description"], billed_qty=x["qty"], billed_price=x["unit_price"],
                        ordered_qty=po[o - 1]["qty"] if o else None, ordered_price=po[o - 1]["unit_price"] if o else None,
                        delivered_qty=dn[d - 1]["qty"] if d else None)
            if o is None: probs.append(dict(type="billed_not_ordered", **base))
            elif d is None: probs.append(dict(type="billed_not_delivered", **base))
            else:
                if x["qty"] > dn[d - 1]["qty"]: probs.append(dict(type="billed_over_delivered", **base))
                if x["unit_price"] > po[o - 1]["unit_price"]: probs.append(dict(type="price_raised", **base))
    kinds = sorted({p["type"] for p in probs})
    assert len(kinds) <= 1, (kinds, probs)
    return dict(problem_type=kinds[0] if kinds else "none", problems=probs, verdict="problem" if probs else "pass")

def tags(t, pf):
    out = []
    po, inv, dn = t["order"]["lines"], t["invoice"]["lines"], t["delivery_note"]["lines"]
    if any(m["order"] and m["delivery_note"] and m["invoice"] and dn[m["delivery_note"]-1]["qty"] < po[m["order"]-1]["qty"]
           and inv[m["invoice"]-1]["qty"] == dn[m["delivery_note"]-1]["qty"] for m in t["matches"]):
        out.append("short_delivery_billed_correctly")
    fam = [l["product"].split("/")[0] for l in po]
    if len(set(fam)) < len(fam): out.append("similar_items")
    pairs = [m for m in t["matches"] if m["order"]]
    for k in ("delivery_note", "invoice"):
        seq = [m[k] for m in sorted(pairs, key=lambda m: m["order"]) if m[k]]
        if seq != sorted(seq):
            out.append("reordered"); break
    for m in pairs:
        if m["invoice"]:
            a, b = po[m["order"]-1]["unit_price"], inv[m["invoice"]-1]["unit_price"]
            if a == b and fmt_money(a, pf["order"]) != fmt_money(b, pf["invoice"]):
                out.append("price_format"); break
    if any(m["order"] and not m["delivery_note"] and not m["invoice"] for m in t["matches"]) and not t["variant_of"]:
        out.append("undelivered_line_not_billed")
    return out

def pages(truth, pf, r):
    """One (kind, layout, html) per paper."""
    out = []
    fmt_date = lambda s, lay: dt.date.fromisoformat(s).strftime(layouts.DATE_FMT[lay]) if s else None
    seed = r.randrange(10**9)
    for kind in ("order", "delivery_note", "invoice"):
        d = truth[kind]; lay = truth["layouts"][kind]
        buyer = (d["buyer_name"], d["buyer_address"]); sup = (d["supplier_name"], d["supplier_address"])
        style = pf.get(kind, "plain")
        rows = [dict(sno=l["line"], code=l["item_code"], desc=l["description"], qty=l["qty"], unit=l["unit"],
                     rate=fmt_money(l["unit_price"], style) if "unit_price" in l else "",
                     amount=fmt_money(l["amount"], style) if "amount" in l else "") for l in d["lines"]]
        tot = []
        if kind != "delivery_note":
            lab = layouts.L[lay]
            tot = [(lab["sub"], fmt_money(d["subtotal"], "comma2")), (f"GST @ {d['tax_rate']}%", fmt_money(d["tax_amount"], "comma2")),
                   (lab["total"], fmt_money(d["total"], "comma2"))]
        if kind == "order":
            head, other = buyer, sup
            meta = [("po", d["po_number"]), ("date", fmt_date(d["date"], lay)), ("delivery_date", fmt_date(d["delivery_date"], lay)),
                    ("payment_terms", d["payment_terms"]), ("quote_ref", d["quote_ref"])]
            head_tax, other_tax = [("buyer_tax_no", d["buyer_tax_no"])], [("supplier_tax_no", d["supplier_tax_no"])]
        elif kind == "delivery_note":
            head, other = sup, buyer
            meta = [("dn", d["dn_number"]), ("date", fmt_date(d["date"], lay)), ("po_ref", d["po_ref"]), ("vehicle_no", d["vehicle_no"])]
            head_tax, other_tax = [("supplier_tax_no", d["supplier_tax_no"])], []
        else:
            head, other = sup, buyer
            meta = [("inv", d["invoice_number"]), ("date", fmt_date(d["date"], lay)), ("po_ref", d["po_ref"]), ("dn_ref", d["dn_ref"]),
                    ("due_date", fmt_date(d["due_date"], lay))]
            head_tax, other_tax = [("supplier_tax_no", d["supplier_tax_no"])], [("buyer_tax_no", d["buyer_tax_no"])]
        p = dict(kind=kind, head=head, other=other, meta=meta, head_tax=head_tax, other_tax=other_tax, rows=rows, tot=tot,
                 remark=d.get("remark"), signed=d.get("signed"), seed=seed + len(out))
        out.append((kind, lay, layouts.render(lay, p)))
    return out

def main(data):
    data = pathlib.Path(data)
    for d in ("set_a", "set_b", "truth", "build"):
        shutil.rmtree(data / d, ignore_errors=True)
    mapping, names_used, jobs = {}, set(), []
    worlds = {"set_a": dict(cat=catalog.PRACTICE, buyers=catalog.PRACTICE_BUYERS, suppliers=catalog.PRACTICE_SUPPLIERS, layouts=["A1", "A2"]),
              "set_b": dict(cat=catalog.TEST, buyers=catalog.TEST_BUYERS, suppliers=catalog.TEST_SUPPLIERS, layouts=["B1", "B2", "B3", "B4"])}
    for split, world in worlds.items():
        r = random.Random(f"{SEED}-{split}")
        plans = plan(split, r); n = len(plans)
        absent = {(k, f): balanced(r, n, 0.25) for k, fs in FIELDS.items() for f in fs}
        ctx = dict(serial=100 if split == "set_a" else 2000, absent=absent, bi={b[0]: i for i, b in enumerate(world["buyers"])})
        (data / "truth" / split).mkdir(parents=True)
        (data / "build" / "html").mkdir(parents=True, exist_ok=True)
        for idx, p in enumerate(plans):
            for attempt in range(200):
                rr = random.Random(f"{SEED}-{split}-{idx}-{attempt}")
                serial = ctx["serial"]
                try:
                    truth, pf = make_set(split, idx, p, rr, world, ctx)
                    want = set(p["tags"]) if p["type"] == "none" else set()
                    if not want <= set(truth["tags"]): raise ValueError("tag missing")
                    break
                except ValueError:
                    ctx["serial"] = serial
            else:
                raise SystemExit(f"cannot build {split} {idx} {p}")
            (data / "truth" / split / f"{truth['set_id']}.json").write_text(json.dumps(truth, indent=1))
            files = {}
            for kind, lay, page in pages(truth, pf, rr):
                while True:
                    name = "%010x" % rr.getrandbits(40)
                    if name not in names_used: break
                names_used.add(name)
                (data / "build" / "html" / f"{name}.html").write_text(page)
                files[kind] = dict(pdf=f"{split}/pdf/{name}.pdf", png=f"{split}/png/{name}.png", photo=f"{split}/photo/{name}.jpg")
                jobs.append(dict(name=name, split=split, set=truth["set_id"], kind=kind))
            mapping[truth["set_id"]] = files
    (data / "mapping.json").write_text(json.dumps(mapping, indent=1))
    (data / "build" / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print("sets", len(mapping), "pages", len(jobs))

if __name__ == "__main__":
    main(sys.argv[1])
