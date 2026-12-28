"""Shared by the three generators: page designs, rendering, boxes from the PDF text layer, photo simulation.
check.py does NOT import this file."""
import base64, html, json, pathlib, random, re, shutil, subprocess, sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent                      # .../papercheck-eval
sys.path.insert(0, str(HERE / "vendor"))
import photo as vphoto                          # copy of data/scripts/photo.py
import catalog                                  # copy of data/scripts/catalog.py
import layouts as vlayouts                      # copy of data/scripts/layouts.py (signature strokes)

FONT = base64.b64encode((HERE / "vendor" / "assets" / "caveat.woff2").read_bytes()).decode()
e = html.escape
S = 150 / 72          # PDF point -> pixel at 150 dpi
C = 0.75              # CSS px -> PDF point

# ---------------------------------------------------------------- page designs
# P* are used only for practice files, T* only for test files.
BASE = """<!doctype html><html><head><meta charset="utf-8"><title>Document</title><style>
@font-face{font-family:Hand;src:url(data:font/woff2;base64,%s) format('woff2')}
@page{size:794px 1123px;margin:0}
*{box-sizing:border-box;margin:0;padding:0;font-variant-ligatures:none}
body{width:794px;height:1122px;overflow:hidden;position:relative;color:#151515;background:#fff;font-size:12px;line-height:1.45}
table{border-collapse:collapse;width:100%%}
th,td{padding:5px 6px;text-align:left;vertical-align:top;white-space:nowrap}
th.r,td.r{text-align:right}
.k{color:#555}
.hand{font-family:Hand;color:#1b2f8a;font-size:22px;line-height:1.15}
.tiny{font-size:7.5px;color:#444}
.sig{height:54px}
.foot{display:flex;gap:22px;margin-top:26px}.foot>div{flex:1;min-height:88px}
.tot{margin:12px 0 0 auto;width:320px}.tot td{padding:3px 6px}
.items{margin-top:12px}
.stub{margin-top:22px;padding-top:8px;border-top:1px dashed #666}
.row{display:flex;gap:26px;flex-wrap:wrap}
.para{margin-top:10px}
.sec{margin-top:14px;font-weight:bold}
%s
</style></head><body>%s</body></html>"""

CSS = {
 "P1": """body{font-family:'Liberation Sans'}.wrap{padding:30px 38px}.hd{border-left:9px solid #6b2d5c;padding-left:12px}.hd h1{font-size:20px}
.title{font-size:23px;color:#6b2d5c;margin:14px 0 8px}.fields{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#f6eef4;padding:10px;border-radius:6px}
.items th{background:#6b2d5c;color:#fff}.items td{border-bottom:1px solid #d9c6d3}.foot>div{background:#f6eef4;border-radius:6px;padding:8px}""",
 "P2": """body{font-family:'DejaVu Serif';font-size:11px}.wrap{padding:34px 40px}.hd{display:flex;justify-content:space-between;border-bottom:3px solid #222;padding-bottom:8px}.hd h1{font-size:17px}
.title{font-size:16px;letter-spacing:1px;margin:12px 0;text-align:right}.fields div{display:flex;justify-content:space-between;border-bottom:1px dotted #888;width:420px;padding:2px 0}
.items th{border-top:2px solid #222;border-bottom:1px solid #222}.items td{border-bottom:1px dotted #999}.foot>div{border-top:1px solid #222;padding-top:5px}""",
 "T1": """body{font-family:'Liberation Sans'}.hd{background:#1f4a5c;color:#fff;padding:20px 34px;display:flex;justify-content:space-between;align-items:center}.hd h1{font-size:21px}
.wrap{padding:16px 34px}.title{font-size:19px;color:#1f4a5c;margin:4px 0 10px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}
.items th{background:#dce9ee}.items td{border-bottom:1px solid #c3d1d8}.foot>div{border-top:1px solid #777;padding-top:5px}""",
 "T2": """body{font-family:'Liberation Serif';font-size:13.5px}.wrap{padding:28px 36px}.hd{text-align:center;border-bottom:4px double #000;padding-bottom:8px}.hd h1{font-size:25px}
.title{text-align:center;font-size:17px;margin:8px 0}.fields{border-collapse:collapse}.fields td{border:1px solid #000;padding:4px 8px;width:50%}
.items th,.items td{border:1px solid #000}.tot td{border:1px solid #000}.foot>div{border:1px solid #000;padding:8px}""",
 "T3": """body{font-family:'DejaVu Sans';font-size:11px}.side{position:absolute;left:0;top:0;width:200px;height:1122px;background:#efeade;padding:28px 15px}
.side h1{font-size:15px;line-height:1.25;margin-bottom:6px}.side .lab{margin-top:13px;font-size:9.5px;color:#666}.main{margin-left:200px;padding:30px 18px}
.title{font-size:23px;color:#6a4b16;margin-bottom:12px}.items th{border-bottom:1.5px solid #6a4b16;font-size:10px}.items td{border-bottom:1px solid #e3dccd;padding:6px 4px;font-size:10.5px}
.tot{width:290px}.foot{gap:12px}.foot>div{border:1px dashed #8a7a58;padding:7px}""",
 "T4": """body{font-family:'DejaVu Sans Mono';font-size:10.5px}.wrap{padding:30px 30px}.hd h1{font-size:15px}.title{font-size:13px;border-top:1px dashed #000;border-bottom:1px dashed #000;padding:4px 0;margin:10px 0;text-align:center}
.fields{display:grid;grid-template-columns:1fr 1fr;gap:3px 14px}.items th{border-bottom:1px dashed #000}.items{border-bottom:1px dashed #000}.foot>div{border-top:1px dashed #000;padding-top:6px}""",
}
PRACTICE_DESIGNS, TEST_DESIGNS = ["P1", "P2"], ["T1", "T2", "T3", "T4"]

def V(t, vid=None):
    """A printed value; vid marks it so that its box can be found."""
    return f'<span data-v="{vid}">{e(str(t))}</span>' if vid else e(str(t))

def _fields(design, items):
    if design == "T3":
        return "".join(f'<div><div class="lab">{e(a)}</div><div>{V(b, i)}</div></div>' for a, b, i in items)
    if design == "T2":
        cells = [f'<td><span class="k">{e(a)}:</span> {V(b, i)}</td>' for a, b, i in items]
        if len(cells) % 2: cells.append("<td></td>")
        return '<table class="fields">' + "".join(f"<tr>{cells[k]}{cells[k+1]}</tr>" for k in range(0, len(cells), 2)) + "</table>"
    return '<div class="fields">' + "".join(f'<div><span class="k">{e(a)}:</span> {V(b, i)}</div>' for a, b, i in items) + "</div>"

def signature(seed, vid):
    svg = vlayouts.signature(seed)
    return svg.replace("<svg ", f'<svg data-v="{vid}" ', 1) if vid else svg

def render(design, page):
    """page: title, issuer(name,addr), blocks[...]. See gen_proof.py for examples."""
    name, addr = page["issuer"]
    body, side, foot = [], [], []
    first_fields = True
    for b in page["blocks"]:
        t = b["type"]
        if t == "fields":
            if design == "T3" and first_fields: side.append(_fields(design, b["items"]))
            elif design == "T3":
                body.append('<div class="row para">' + "".join(f'<div><span class="k">{e(a)}:</span> {V(v, i)}</div>' for a, v, i in b["items"]) + "</div>")
            else: body.append('<div class="para">' + _fields(design, b["items"]) + "</div>")
            first_fields = False
        elif t == "party":
            body.append(f'<div class="para"><div class="k">{e(b["heading"])}</div>' + "".join(f"<div>{V(x, i)}</div>" for x, i in b["lines"]) + "</div>")
        elif t == "table":
            th = "".join(f'<th class="{"r" if r else ""}">{e(h)}</th>' for h, r in b["cols"])
            rows = "".join("<tr>" + "".join(f'<td class="{"r" if b["cols"][k][1] else ""}">{V(c, i)}</td>' for k, (c, i) in enumerate(row)) + "</tr>" for row in b["rows"])
            body.append(f'<table class="items"><thead><tr>{th}</tr></thead><tbody>{rows}</tbody></table>')
        elif t == "totals":
            body.append('<table class="tot">' + "".join(f'<tr><td>{e(a)}</td><td class="r">{V(v, i)}</td></tr>' for a, v, i in b["items"]) + "</table>")
        elif t == "heading":
            body.append(f'<div class="sec">{e(b["text"])}</div>')
        elif t == "text":
            body.append(f'<div class="para">{V(b["text"], b.get("vid"))}</div>')
        elif t == "stub":
            body.append(f'<div class="stub"><b>{e(b["heading"])}</b><div class="row">' + "".join(f'<div><span class="k">{e(a)}:</span> {V(v, i)}</div>' for a, v, i in b["items"]) + "</div></div>")
        elif t == "tiny":
            body.append(f'<div class="para tiny">{e(b["label"])}: {V(b["value"], b.get("vid"))}</div>')
        elif t == "remark":
            txt = ""
            if b["text"]:
                txt = f'<div class="hand" style="margin:6px 0 0 {b.get("indent", 8)}px;max-width:300px">{V(b["text"], b.get("vid"))}</div>'
            foot.append(f'<div><b>{e(b["label"])}</b>{txt}</div>')
        elif t == "sign":
            sig = signature(b["seed"], b.get("vid")) if b["signed"] else ""
            foot.append(f'<div><b>{e(b["label"])}</b><div class="sig">{sig}</div></div>')
    if foot:
        body.append('<div class="foot">' + "".join(foot) + "</div>")
    body = "".join(body)
    title = f'<div class="title">{e(page["title"])}</div>'
    iv = page.get("issuer_vid")
    hd = f'<h1>{V(name, iv)}</h1><div>{e(addr)}</div>'
    if design == "T3":
        short = "".join(f"<div>{e(x.strip())}</div>" for x in addr.split(","))
        doc = f'<div class="side full"><h1>{V(name, iv)}</h1>{short}{"".join(side)}</div><div class="main">{title}{body}</div>'
    elif design == "T1":
        doc = f'<div class="hd full"><div>{hd}</div></div><div class="wrap">{title}{body}</div>'
    else:
        doc = f'<div class="wrap"><div class="hd">{"<div>" + hd + "</div>" if design == "P2" else hd}</div>{title}{body}</div>'
    doc = BASE % (FONT, CSS[design], doc)
    if design == "T1":   # the coloured band reaches the page edges by design
        doc = doc.replace('<div class="hd full"><div>', '<div class="hd full"><div class="full">').replace("<h1>", '<h1 class="full">', 1).replace("</h1><div>", '</h1><div class="full">', 1)
    return doc

# ---------------------------------------------------------------- rendering and boxes
class Namer:
    def __init__(self, seed):
        self.r, self.used = random.Random(seed), set()
    def __call__(self):
        while True:
            n = "%010x" % self.r.getrandbits(40)
            if n not in self.used:
                self.used.add(n); return n

def words(pdf):
    out = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], capture_output=True, text=True, check=True).stdout
    return [(html.unescape(m[4]), float(m[0]), float(m[1]), float(m[2]), float(m[3])) for m in
            re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', out)]

def union(bs):
    return [min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs)]

def render_pages(work, specs):
    """specs: list of dict(name, design, page). Writes work/pdf, work/png and returns name -> dict(boxes(px, page coords), words, png, pdf)."""
    work = pathlib.Path(work)
    for d in ("html", "pdf", "png"): (work / d).mkdir(parents=True, exist_ok=True)
    jobs = []
    for s in specs:
        h = work / "html" / f"{s['name']}.html"; h.write_text(render(s["design"], s["page"]))
        jobs.append(dict(name=s["name"], html=str(h), pdf=str(work / "pdf" / f"{s['name']}.pdf")))
    jf = work / "jobs.json"; jf.write_text(json.dumps(jobs))
    subprocess.run(["node", str(HERE / "render.js"), str(jf)], check=True)
    dom = json.loads((work / "jobs.json.out").read_text())
    bad = {n: d["over"] for n, d in dom.items() if d["over"]}
    assert not bad, f"pages overflow: {list(bad.items())[:5]}"
    def one(j):
        png = work / "png" / f"{j['name']}.png"
        subprocess.run(["pdftoppm", "-png", "-r", "150", "-singlefile", j["pdf"], str(png.with_suffix(""))], check=True)
        W = words(j["pdf"])
        arr = np.asarray(Image.open(png).convert("RGB"), np.int16)
        boxes = {}
        for vid, (l, t, r, b) in dom[j["name"]]["rects"].items():
            if vid.startswith("sig"):
                x0, y0, x1, y1 = [int(v * C * S) for v in (l, t, r, b)]
                x0, y0 = max(0, x0 - 3), max(0, y0 - 3)
                crop = arr[y0:y1 + 4, x0:x1 + 4]
                ys, xs = np.nonzero((crop[..., 2] - crop[..., 0] > 60) & (crop[..., 2] - crop[..., 1] > 40))
                assert len(xs) > 100, ("no signature ink", j["name"], vid)
                boxes[vid] = [x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1]
                continue
            pl, pt, pr, pb = l * C - 1.5, t * C - 1.5, r * C + 1.5, b * C + 1.5
            inside = [w for w in W if pl <= (w[1] + w[3]) / 2 <= pr and pt <= (w[2] + w[4]) / 2 <= pb]
            assert inside, ("no PDF words for value", j["name"], vid)
            boxes[vid] = [round(v * S, 1) for v in union([w[1:] for w in inside])]
        texts = {}
        for vid in boxes:
            if vid.startswith("sig"): continue
            bx = [v / S for v in boxes[vid]]
            texts[vid] = " ".join(w[0] for w in W if bx[0] - .1 <= (w[1] + w[3]) / 2 <= bx[2] + .1 and bx[1] - .1 <= (w[2] + w[4]) / 2 <= bx[3] + .1)
        return j["name"], dict(boxes=boxes, texts=texts, words=[(w[0], [round(v * S, 1) for v in w[1:]]) for w in W], png=str(png), pdf=j["pdf"])
    with ThreadPoolExecutor(6) as ex:
        return dict(ex.map(one, jobs))

# ---------------------------------------------------------------- photo simulation
def take_photo(png, out, seed):
    """data/scripts/photo.py's simulation; also returns the 3x3 page->photo matrix."""
    seen = {}
    real = vphoto.coeffs
    def spy(dst, src):
        seen["quad"], seen["src"] = dst, src
        return real(dst, src)
    vphoto.coeffs = spy
    try: vphoto.photo(png, out, seed)
    finally: vphoto.coeffs = real
    A, b = [], []
    for (u, v), (x, y) in zip(seen["src"], seen["quad"]):
        A.append([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.append(x)
        A.append([0, 0, 0, u, v, 1, -y * u, -y * v]); b.append(y)
    H = np.append(np.linalg.solve(np.array(A, float), np.array(b, float)), 1).reshape(3, 3)
    return H.tolist()

def warp_box(H, box):
    x0, y0, x1, y1 = box
    p = np.array([[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]], float) @ np.array(H).T
    p = p[:, :2] / p[:, 2:]
    return [round(float(v), 1) for v in (*p.min(0), *p.max(0))]

def tokens(w, h, factor=32, lo=65536, hi=16777216):
    """Qwen3-VL style smart_resize with the Qwen3.8-27B preprocessor limits; +2 for the vision start/end marks."""
    hb, wb = round(h / factor) * factor, round(w / factor) * factor
    if hb * wb > hi:
        beta = (h * w / hi) ** .5; hb, wb = int(h / beta / factor) * factor, int(w / beta / factor) * factor
    elif hb * wb < lo:
        beta = (lo / (h * w)) ** .5; hb, wb = -int(-h * beta // factor) * factor, -int(-w * beta // factor) * factor
    return hb * wb // (factor * factor) + 2

def fresh(out, *subdirs):
    out = pathlib.Path(out)
    for d in ("practice", "test", "work"):
        shutil.rmtree(out / d, ignore_errors=True)
    for split in ("practice", "test"):
        for s in subdirs: (out / split / s).mkdir(parents=True, exist_ok=True)
    (out / "work").mkdir()
    return out

def dump(path, obj):
    pathlib.Path(path).write_text(json.dumps(obj, indent=1))

def money(x):
    return f"{x:,.2f}"
