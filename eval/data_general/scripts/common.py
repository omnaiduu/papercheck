"""Shared by the two generators (NOT by check.py): values, formulas, page designs."""
import datetime as dt, html, pathlib, random, sys
from decimal import Decimal
ROOT = pathlib.Path(__file__).resolve().parents[2]          # papercheck-eval
sys.dont_write_bytecode = True                              # never write into ../data
sys.path.insert(0, str(ROOT / "data" / "scripts"))
import layouts as bill_layouts                              # font + bill page layouts (read only)
FONT = bill_layouts.FONT
e = html.escape

# ---------------------------------------------------------------- invented worlds (disjoint per split)
WORLD = {
 "practice": dict(
   first="Ambel Brisa Corvin Delka Eryk Fenna Galen Hesper Ivo Junia Kaspen Liorah".split(),
   last="Abrelle Bostwyn Cadmar Dunvale Elsworth Farrowby Gildane Hask Iverly Jorvik".split(),
   orgs=["Quillbrook Joinery", "Marrowfen Studios", "Teasel Court Logistics", "Orvane Clinic Services", "Pebblecombe Foods", "Larkspur Field Works"],
   towns=["Eastmere Vale", "Corrie Hollow", "Saltby Reach"], streets=["Kiln Walk", "Mallow Street", "Ferrier Yard"],
   garages=["Cobbler Lane Motors", "Windle Auto Bay"], insurers=["Harrowgate Mutual Cover", "Plover Assurance Co-op"],
   lessors=["Stonechat Plant Hire", "Wrenfield Lettings"], trainers=["Ashcombe Skills Centre", "Northbrook Learning Loft"],
   merchants={"Meals": ["The Copper Kettle", "Sorrel Cafe"], "Travel": ["Midway Cabs"], "Lodging": ["Harbour Rest Lodge"], "Parking": ["Elm Park Garage"], "Other": ["Pennywhistle Trading Post"]}),
 "test": dict(
   first="Maelis Nerin Ottavo Perrin Quilla Rhoswen Sabin Tamsin Ulric Vesna Wystan Xanthe Yorrick Zelie Anouk Bram Cyrah Dovan Elowen Fitch".split(),
   last="Kettering Lowmarsh Merrivane Norcott Oakhurst Penhallow Quenby Ravensmoor Sallow Thackeray Umber Varrow Wexcombe Yardley Zellaby Brackwater Crane Dewhirst Ellerby Fosswick".split(),
   orgs=["Vantor Engineering", "Bluefinch Retail Group", "Copperline Builders", "Sedge & Rowan Partners", "Mistral Ridge Hospital Supplies", "Juniper Gate School Trust",
         "Halyard Marine Services", "Thornapple Packaging", "Greyholt Data Works", "Cinder Path Catering", "Amberlode Textiles", "Fernhythe Water Services"],
   towns=["Port Ilvane", "Brackenford", "Lumen Cross", "Osier Bay", "Highcairn", "Morrowgate"], streets=["Lantern Road", "Tanner's Row", "Juniper Close", "Weir Street", "Old Granary Lane", "Beacon Parade"],
   garages=["Ironbridge Body Works", "Foxglove Motor Repairs", "Quayside Coachcraft", "Redstart Vehicle Care"], insurers=["Kestrel Shield Insurance", "Orchard Line Underwriting", "Tidewater Cover Society"],
   lessors=["Bramblegate Equipment Rentals", "Silverweir Property Leasing", "Hawthorn Fleet Hire", "Cloverfield Tool Hire"], trainers=["Meridian Trade Academy", "Saffron Hill Training", "Keystone Safety Institute"],
   merchants={"Meals": ["Lamplighter Diner", "Juniper Bistro"], "Travel": ["Two Rivers Taxi", "Ferry Road Fuel"], "Lodging": ["The Gables Inn"], "Parking": ["Northpoint Parking"], "Other": ["Bellwether Emporium"]}),
}

DATE_FMTS = ["%d %B %Y", "%d-%b-%Y", "%B %d, %Y", "%Y-%m-%d", "%a %d %b %Y", "%d %b %Y"]
def D(x): return Decimal(str(x))
def money(x, style):
    x = D(x)
    if style == 0: return f"{x:,.2f}"
    if style == 1: return f"{x:.2f}"
    return f"{int(x):,}" if x == int(x) else f"{x:,.2f}"

# ---------------------------------------------------------------- formula (three valued: True / False / None)
def val(n, C, row=None):
    (op, a), = n.items()
    if op == "const": return a
    if op == "field": return C["values"].get(a)
    if op == "col": return C["values"].get(f"{row}.{a}")
    if op == "days":
        x, y = val(a[0], C, row), val(a[1], C, row)
        return None if x is None or y is None else (dt.date.fromisoformat(y) - dt.date.fromisoformat(x)).days
    if op in ("add", "sub", "mul"):
        xs = [val(q, C, row) for q in a]
        if any(q is None for q in xs): return None
        xs = [D(q) for q in xs]
        if op == "add": return float(sum(xs))
        if op == "sub": return float(xs[0] - xs[1])
        return float(xs[0] * xs[1])
    if op == "sum":
        xs = [C["values"].get(f"{a['table']}.{i}.{a['col']}") for i in range(C["rows"][a["table"]])]
        return None if any(q is None for q in xs) else float(sum(D(q) for q in xs))
    if op == "count":
        out = 0
        for i in range(C["rows"][a["table"]]):
            v = ev(a["where"], C, f"{a['table']}.{i}") if "where" in a else True
            if v is None: return None
            out += v
        return out
    raise ValueError(op)

def ev(n, C, row=None):
    (op, a), = ((k, v) for k, v in n.items() if k != "allow")
    if op == "and":
        xs = [ev(q, C, row) for q in a]
        return False if False in xs else None if None in xs else True
    if op == "or":
        xs = [ev(q, C, row) for q in a]
        return True if True in xs else None if None in xs else False
    if op == "not":
        x = ev(a, C, row); return None if x is None else not x
    if op == "if":
        return ev({"or": [{"not": a[0]}, a[1]]}, C, row)
    if op in ("present", "missing"):
        key = a["field"] if "field" in a else f"{row}.{a['col']}"
        st = C["status"].get(key)
        if st == "referred": return None
        has = st == "unreadable" or C["values"].get(key) not in (None, "")
        return has if op == "present" else not has
    if op == "is_true":
        v = val(a, C, row); return None if v is None else bool(v)
    if op == "in":
        x = val(a[0], C, row); lst = val(a[1], C, row)
        return None if x is None or lst is None else x in (lst if isinstance(lst, list) else [s.strip() for s in lst.split(",")])
    x, y = val(a[0], C, row), val(a[1], C, row)
    if x is None or y is None: return None
    al = n.get("allow", {})
    if isinstance(x, str) and len(x) == 10 and x[4] == "-":
        x, y = dt.date.fromisoformat(x).toordinal(), dt.date.fromisoformat(y).toordinal()
    if isinstance(x, str): assert op == "eq"; return x == y
    x, y = D(x), D(y)
    tol = D(al.get("abs", 0)) + abs(y) * D(al.get("pct", 0)) / 100
    return {"eq": abs(x - y) <= tol, "le": x <= y + tol, "lt": x < y + tol, "ge": x >= y - tol, "gt": x > y - tol}[op]

VERDICT = {True: "pass", False: "problem", None: "not_sure"}

def refs(n, out):
    if isinstance(n, dict):
        if "field" in n: out.append(n["field"])
        if "table" in n: out.append(n["table"])
        for v in n.values(): refs(v, out)
    elif isinstance(n, list):
        for v in n: refs(v, out)
    return out

# ---------------------------------------------------------------- page designs
CB = '<svg class="cb" data-f="{k}" width="14" height="14" viewBox="0 0 14 14"><rect x="1" y="1" width="12" height="12" fill="none" stroke="#222" stroke-width="1.2"/>{t}</svg>'
def box(key, ticked, r):
    t = ""
    if ticked:
        j = lambda: r.uniform(-.8, .8)
        t = (f'<path d="M{3+j():.1f} {7+j():.1f} L{6+j():.1f} {10+j():.1f} L{11.5+j():.1f} {2.5+j():.1f}" fill="none" stroke="#1b2f8a" stroke-width="2.4"/>' if r.random() < .7 else
             f'<path d="M3 3 L11 11 M11 3 L3 11" fill="none" stroke="#141414" stroke-width="2.2"/>')
    return CB.format(k=key, t=t)

def signature(key, signed, r):
    s = ""
    if signed:
        x, pts = 8.0, []
        for _ in range(r.randint(7, 11)):
            pts.append(f"C{x+r.uniform(0,14):.0f} {r.uniform(2,30):.0f} {x+r.uniform(-6,16):.0f} {r.uniform(2,30):.0f} {x+12:.0f} {r.uniform(8,26):.0f}"); x += 12
        s = f'<path d="M8 {r.uniform(12,22):.0f} {" ".join(pts)}" fill="none" stroke="#1b2f8a" stroke-width="1.7"/>'
    return f'<svg class="sg" data-f="{key}" width="150" height="32" viewBox="0 0 150 32">{s}</svg>'

def blot(key, r, w=92):
    """An ink blot that covers where the value should be. No text underneath."""
    out = [f'<ellipse cx="{r.uniform(w*.2,w*.8):.0f}" cy="{r.uniform(6,10):.0f}" rx="{r.uniform(w*.22,w*.34):.0f}" ry="{r.uniform(5.5,7.5):.1f}" fill="#20242e"/>' for _ in range(3)]
    out += [f'<circle cx="{r.uniform(2,w-2):.0f}" cy="{r.uniform(2,14):.0f}" r="{r.uniform(.8,2.4):.1f}" fill="#20242e"/>' for _ in range(7)]
    out.append(f'<ellipse cx="{w/2:.0f}" cy="8" rx="{w*.46:.0f}" ry="6.5" fill="#20242e" opacity=".93"/>')
    return f'<svg class="bl" data-f="{key}" width="{w}" height="16" viewBox="0 0 {w} 16">{"".join(out)}</svg>'

BASE = """<!doctype html><html><head><meta charset="utf-8"><title>Document</title><style>
@font-face{font-family:Hand;src:url(data:font/woff2;base64,%s) format('woff2')}
@page{size:794px 1123px;margin:0}
*{box-sizing:border-box;margin:0;padding:0;font-variant-ligatures:none}
body{width:794px;height:1122px;overflow:hidden;position:relative;color:#151515;background:#fff;font-size:12px;line-height:1.4}
table{border-collapse:collapse;width:100%%}th,td{padding:4px 6px;text-align:left;vertical-align:middle}
.hand{font-family:Hand;color:#1b2f8a;font-size:18.5px;line-height:1}
.cb,.sg,.bl{vertical-align:middle}.opt{display:inline-block;margin-right:16px;white-space:nowrap}
.v{white-space:nowrap}p{margin:0 0 5px}
%s</style></head><body>%s</body></html>"""

CSS = {
"d1": """body{font-family:'Liberation Sans'}.hd{background:#1f3d4c;color:#fff;padding:26px 36px 16px;display:flex;justify-content:space-between;align-items:flex-end}
.hd h1{font-size:20px}.hd h2{font-size:15px;color:#cde4ee}.wrap{padding:14px 36px}h3{background:#dce8ee;font-size:12px;padding:3px 8px;margin:11px 0 6px}
.g{display:flex;flex-wrap:wrap;gap:6px}.c{border:1px solid #b8c6ce;padding:3px 8px;min-height:38px}.c .lab{display:block;font-size:9.5px;color:#4a5a63}
.items th{background:#eef3f6;font-size:11px;border-bottom:1.5px solid #1f3d4c}.items td{border-bottom:1px solid #c4ced3}""",
"d2": """body{font-family:'Liberation Serif';font-size:13px}.hd{text-align:center;padding:26px 36px 0}.hd h1{font-size:22px}.hd h2{font-size:15px;border-top:3px double #000;border-bottom:1px solid #000;margin-top:6px;padding:3px}
.wrap{padding:6px 36px}h3{font-size:13px;text-transform:uppercase;margin:10px 0 3px}.g{display:flex;flex-wrap:wrap;border-top:1px solid #000;border-left:1px solid #000}
.c{border-right:1px solid #000;border-bottom:1px solid #000;padding:2px 7px;min-height:38px}.c .lab{display:block;font-size:10px;font-style:italic}
.items th,.items td{border:1px solid #000}""",
"d3": """body{font-family:'DejaVu Sans';font-size:11px}.hd{position:absolute;left:0;top:0;width:172px;height:1122px;background:#f1ede4;padding:34px 14px}
.hd h1{font-size:14px;line-height:1.3;margin-bottom:8px}.hd h2{font-size:13px;margin-top:26px;border-top:2px solid #7a5c2e;padding-top:8px;color:#5a401a}
.wrap{margin-left:172px;padding:28px 20px}h3{font-size:11.5px;color:#5a401a;border-bottom:1px solid #7a5c2e;margin:11px 0 5px;padding-bottom:2px}
.g{display:flex;flex-wrap:wrap;column-gap:10px}.c{padding:2px 0;border-bottom:1px solid #ddd5c4;min-height:36px}.c .lab{display:block;font-size:9px;color:#6d6658}
.items th{font-size:10px;border-bottom:1.5px solid #7a5c2e;padding:3px 4px}.items td{border-bottom:1px solid #ddd5c4;padding:3px 4px}""",
"d4": """body{font-family:'DejaVu Serif';font-size:11.5px}.hd{padding:32px 44px 0;border-bottom:2px solid #000;margin:0 0 4px}.hd h1{font-size:17px}.hd h2{font-size:14px;font-weight:normal;margin:4px 0 8px;letter-spacing:2px;text-transform:uppercase}
.wrap{padding:8px 44px}h3{font-size:12px;margin:11px 0 4px;text-decoration:underline}.g{display:block}.c{width:100%!important;display:flex;align-items:baseline;gap:6px;min-height:23px}
.c .lab{white-space:nowrap}.c .lead{flex:1;border-bottom:1.5px dotted #666}
.items th,.items td{border:1px dashed #555}""",
"d5": """body{font-family:'Liberation Sans';font-size:12.5px;counter-reset:s;padding-top:24px}.hd{margin:0 30px;border:2px solid #35543a;border-radius:12px;padding:10px 18px;display:flex;justify-content:space-between;align-items:center}
.hd h1{font-size:18px;color:#35543a}.hd h2{font-size:16px}.wrap{padding:6px 30px}.sec{border:1px solid #9db3a0;border-radius:10px;padding:6px 12px 8px;margin-top:9px}
h3{font-size:12px;color:#35543a;margin:0 0 4px}h3::before{counter-increment:s;content:counter(s) ". "}
.g{display:flex;flex-wrap:wrap;column-gap:14px}.c{min-height:25px;padding-top:3px}.c .lab{font-weight:bold;margin-right:6px}
.items th{background:#e7efe8}.items td{border-bottom:1px solid #cbd8cd}""",
}
SPLIT_DESIGNS = {"practice": ["d4", "d5"], "test": ["d1", "d2", "d3"]}

def render(design, paper, C, r, hand):
    """paper = dict(title, org, addr, blocks=[...]). Every value element carries data-f=<key>."""
    def shown(key, small=False, printed=False):
        st = C["status"].get(key)
        if st == "unreadable": return blot(key, r, 60 if small else 92)
        if st == "referred": return f'<span class="v" data-f="{key}">{e(C["referral"])}</span>'
        cls = "v hand" if (hand and paper.get("fill") and not printed) else "v"
        txt = C["text"].get(key, "")
        wide_ = "" if printed else ";min-width:30px"
        return f'<span class="{cls}" data-f="{key}" style="display:inline-block{wide_}">{e(txt)}&#8203;</span>'
    body = []
    wide = {"d1": 3, "d2": 3, "d3": 2, "d4": 1, "d5": 2}[design]
    for b in paper["blocks"]:
        kind, head = b[0], b[1]
        inner = ""
        if kind == "fields":
            cells = []
            for lab, key, *span in b[2]:
                n = min(span[0] if span else 1, wide)
                style = f"width:calc({100*n/wide:.2f}% - {0 if design=='d2' else 10 if design in ('d3','d5') else 5}px)"
                lead = '<span class="lead"></span>' if design == "d4" else ""
                cells.append(f'<div class="c" style="{style}"><span class="lab">{e(lab)}</span>{lead}{shown(key)}</div>')
            inner = f'<div class="g">{"".join(cells)}</div>'
        elif kind == "choice":          # ("choice", head, [(lab, key, options)])
            for lab, key, opts in b[2]:
                st = C["status"].get(key)
                o = "".join(f'<span class="opt">{box(f"{key}::{x}", st is None and C["values"].get(key) == x, r)} {e(x)}</span>' for x in opts)
                if st == "unreadable": o = blot(key, r, 190)          # the blot covers the boxes themselves
                inner += f'<p><b>{e(lab)}:</b> {o}</p>'
        elif kind == "checks":          # ("checks", head, [(lab, key)])
            for lab, key in b[2]:
                mark = blot(key, r, 34) if C["status"].get(key) == "unreadable" else box(key, C["values"].get(key), r)
                inner += f'<p>{mark} &nbsp;{e(lab)}</p>'
        elif kind == "table":           # ("table", head, tkey, [(col, title, coltype, options)], nrows)
            _, _, tkey, cols, n = b
            th = "".join(f"<th>{e(t)}</th>" if ty != "ticks" else "".join(f"<th>{e(o)}</th>" for o in op) for _, t, ty, op in cols)
            rows = ""
            for i in range(n):
                tds = ""
                for col, _, ty, op in cols:
                    key = f"{tkey}.{i}.{col}"
                    if ty == "ticks":
                        if C["status"].get(key) == "unreadable":
                            tds += f'<td colspan="{len(op)}">{blot(key, r, 70)}</td>'
                        else:
                            tds += "".join(f"<td>{box(f'{key}::{o}', C['values'].get(key) == o, r)}</td>" for o in op)
                    else:
                        tds += f"<td>{shown(key, True, col == 'item')}</td>"
                rows += f"<tr>{tds}</tr>"
            inner = f'<table class="items"><thead><tr>{th}</tr></thead><tbody>{rows}</tbody></table>'
        elif kind == "text":
            inner = "".join(f"<p>{p if p.startswith('<!>') is False else p[3:]}</p>" for p in b[2])
            for k in b[3] if len(b) > 3 else []: inner = inner.replace("{%s}" % k, shown(k, True, True))
        elif kind == "sign":            # ("sign", head, [(lab, key)])
            inner = '<div style="display:flex;gap:24px;margin-top:6px">' + "".join(
                f'<div style="flex:1;border-top:1px solid #555;padding-top:3px">{e(lab)}<br>{blot(key, r, 140) if C["status"].get(key) == "unreadable" else signature(key, C["values"].get(key), r)}</div>' for lab, key in b[2]) + "</div>"
        h = f"<h3>{e(head)}</h3>" if head else ""
        body.append(f'<div class="sec">{h}{inner}</div>')
    hd = f'<div class="hd"><div><h1>{e(paper["org"])}</h1><div>{e(paper["addr"])}</div></div><h2>{e(paper["title"])}</h2></div>'
    return BASE % (FONT, CSS[design], hd + '<div class="wrap" id="wrap">' + "".join(body) + "</div>")
