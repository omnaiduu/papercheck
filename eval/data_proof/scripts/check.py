"""Independent checks of the three sets. Imports nothing from the generators.
usage: check.py EVAL_DIR          (exit 0 only if every check passes)
It reads the PDFs and images itself, finds every value again from the printed labels, finds where a photo's page lies by
matching image features (not from the truth), recomputes every verdict, then damages copies of the truth and must notice."""
import collections, copy, datetime as dt, functools, hashlib, html, json, pathlib, random, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
from PIL import Image

ROOT = pathlib.Path(sys.argv[1]).resolve()
SETS = ["data_proof", "data_pages", "data_wrong"]
HINT = re.compile(r"\b(mismatch\w*|wrong|verdict|problem|practice|dummy|fake|eval\w*|unreadable|missing|answer|error)\b", re.I)
results = collections.OrderedDict()

def note(name, ok, detail=""):
    r = results.setdefault(name, [0, 0, []])
    r[0] += 1
    if not ok: r[1] += 1; r[2].append(detail)

def run(*a): return subprocess.run(a, capture_output=True, text=True, check=True).stdout

# ---------------------------------------------------------------- reading PDFs and images
@functools.cache
def words(pdf):
    out = run("pdftotext", "-bbox", pdf, "-")
    k = 150 / 72
    return tuple((html.unescape(m[4]), (float(m[0]) * k, float(m[1]) * k, float(m[2]) * k, float(m[3]) * k)) for m in
                 re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', out))

@functools.cache
def raw(pdf): return run("pdftotext", "-raw", pdf, "-")

@functools.cache
def render(pdf):
    out = subprocess.run(["pdftoppm", "-png", "-r", "150", "-singlefile", pdf], capture_output=True, check=True).stdout
    return cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_COLOR)

@functools.cache
def image(path): return cv2.imread(path, cv2.IMREAD_COLOR)

@functools.cache
def features(kind, path):
    im = render(path) if kind == "pdf" else image(path)
    return cv2.SIFT_create(nfeatures=6000).detectAndCompute(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), None)

@functools.cache
def register(img, pdf):
    """3x3 page->image found from the pictures alone, or None."""
    a, b = render(pdf), image(img)
    if a.shape[1] >= b.shape[1] and a.shape[0] >= b.shape[0]:      # a clean page, possibly cut off at the right or bottom
        part = a[:b.shape[0], :b.shape[1]].astype(np.int16)
        if np.median(np.abs(part - b)) <= 8: return np.eye(3)
    (k1, d1), (k2, d2) = features("pdf", pdf), features("img", img)
    if d2 is None or len(k2) < 20: return None
    good = [m for m, n in cv2.BFMatcher().knnMatch(d1, d2, k=2) if m.distance < .75 * n.distance]
    if len(good) < 20: return None
    H, inl = cv2.findHomography(np.float32([k1[m.queryIdx].pt for m in good]), np.float32([k2[m.trainIdx].pt for m in good]), cv2.RANSAC, 2.0)
    return H if H is not None and inl.sum() >= 20 else None

def warp(H, b):
    p = cv2.perspectiveTransform(np.float32([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]])[None], H)[0]
    return [float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()), float(p[:, 1].max())]

def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - inter + 1e-9)

def highpass(g): g = g.astype(np.float32); return g - cv2.GaussianBlur(g, (0, 0), 3)

def ink_match(img, pdf, H, page_box, image_box):
    """Correlation of fine detail between what the sent image holds inside image_box and the value's ink on the page."""
    x0, y0, x1, y1 = [int(round(v)) for v in page_box]
    x0, y0, x1, y1 = x0 - 3, y0 - 3, x1 + 3, y1 + 3
    ref = cv2.cvtColor(render(pdf)[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)
    # take the pixels at the stated box, and undo the photo's distortion for them
    bx = image_box; im = image(img)
    mask = np.zeros(im.shape[:2], np.uint8)
    mask[max(0, int(bx[1]) - 4):int(bx[3]) + 5, max(0, int(bx[0]) - 4):int(bx[2]) + 5] = 1
    gray = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    paper = float(np.median(gray))
    cut = np.where(mask == 1, gray, paper).astype(np.uint8)
    T = np.array([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]], float) @ np.linalg.inv(H)
    got = cv2.warpPerspective(cut, T, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderValue=paper)
    a, b = highpass(ref)[3:-3, 3:-3], highpass(got)[3:-3, 3:-3]
    best = 0.0
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            c = np.roll(np.roll(b, dy, 0), dx, 1)
            den = np.sqrt((a * a).sum() * (c * c).sum())
            if den > 0: best = max(best, float((a * c).sum() / den))
    return best

def squash(s): return re.sub(r"\s", "", s)
def yc(b): return (b[1] + b[3]) / 2
def union(bs): return [min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs)]

def runs(W, text):
    """Every run of words on one line spelling text (a trailing colon or comma is ignored)."""
    target = squash(text); hits = []
    for i in range(len(W)):
        acc, bs = "", []
        for t, b in W[i:]:
            if bs and abs(yc(b) - yc(bs[0])) > 4: break
            acc += t; bs.append(b)
            if acc.rstrip(":,") == target or acc == target: hits.append(union(bs)); break
            if not target.startswith(acc): break
    return hits

def heading(W, label):
    """Boxes of a box heading, which may wrap on to a second line; "Technician" must not match "Technician notes"."""
    want, hits = label.split(), []
    for i in range(len(W) - len(want) + 1):
        part = W[i:i + len(want)]
        if [t for t, _ in part] != want: continue
        if any(not (abs(yc(b) - yc(a)) < 6 or (abs(b[0] - part[0][1][0]) < 4 and -3 < b[1] - a[3] < 8)) for (_, a), (_, b) in zip(part, part[1:])): continue
        last = part[-1][1]
        if any((abs(yc(b) - yc(last)) < 6 and -1 < b[0] - last[2] < 15) or (abs(b[0] - part[0][1][0]) < 4 and -3 < b[1] - last[3] < 6 and b[3] - b[1] < 24) for _, b in W): continue
        hits.append(union([b for _, b in part]))
    return hits

def locate(W, anchor, value):
    """Where the printed labels say the value is. Returns a page box or None."""
    if anchor["type"] == "label":
        found = []
        for lab in runs(W, anchor["label"]):
            for v in runs(W, value):
                if abs(yc(v) - yc(lab)) < 10 and v[0] >= lab[2] - 3: found.append((v[0] - lab[2], v))
                elif -4 <= v[1] - lab[3] < 30 and abs(v[0] - lab[0]) < 12: found.append((v[1] - lab[3], v))
        return min(found)[1] if found else None
    if anchor["type"] == "cell":
        for row in runs(W, anchor["row"]):
            heads = [h for h in runs(W, anchor["col"]) if h[3] < row[1]]
            if not heads: continue
            h = max(heads, key=lambda h: h[3])
            for v in runs(W, value):
                if abs(yc(v) - yc(row)) < 10 and (abs(v[2] - h[2]) <= 8 or abs(v[0] - h[0]) <= 8): return v
        return None
    for lab in heading(W, anchor["label"]):               # "below": handwriting under a heading
        region = sorted([(t, b) for t, b in W if lab[3] - 6 <= b[1] < lab[3] + 190 and lab[0] - 14 <= b[0] < lab[0] + 480],
                        key=lambda w: (round(w[1][1] / 14), w[1][0]))
        acc, bs = "", []
        for t, b in region:
            if squash(value).startswith(acc + squash(t)): acc += squash(t); bs.append(b)
            if acc == squash(value): return union(bs)
    return None

def blue_box(pdf, W, label):
    """Tight box of pen ink under a signature heading (None if there is no ink)."""
    labs = heading(W, label)
    if not labs: return "no label"
    lab = labs[0]
    right = min([b[0] for t, b in W if abs(yc(b) - yc(lab)) < 6 and b[0] > lab[2] + 30] + [lab[0] + 340])
    a = render(pdf).astype(np.int16)
    x0, y0, x1, y1 = int(lab[0] - 8), int(lab[3]), int(right - 8), int(lab[3] + 95)
    c = a[y0:y1, x0:x1]
    ys, xs = np.nonzero((c[..., 0] - c[..., 2] > 60) & (c[..., 0] - c[..., 1] > 40))
    if len(xs) < 100: return None
    return [x0 + xs.min(), y0 + ys.min(), x0 + xs.max() + 1, y0 + ys.max() + 1]

# ---------------------------------------------------------------- SET 1
def proof_errors(t, base):
    err = []
    pdf, img = str(base / t["pdf"]), str(base / t["image"])
    im = image(img)
    if (t["width"], t["height"]) != (im.shape[1], im.shape[0]): err.append("size differs from the image")
    H = register(img, pdf)
    if H is None: return err + ["page could not be found in the image"]
    W = words(pdf); text = raw(pdf)
    if not 4 <= len(t["questions"]) <= 8: err.append("needs 4 to 8 asked values")
    for q in t["questions"]:
        tag = f"{q['qid']} {q['ask']}"
        if not q["present"]:
            if q["boxes"] or q["value"] is not None: err.append(f"{tag}: absent but has a value or box")
            if "absent_terms" in q:
                hit = [x for x in q["absent_terms"] if re.search(r"(?<![A-Za-z])" + r"\s+".join(map(re.escape, x.split())), text, re.I)]
                if hit: err.append(f"{tag}: marked absent but page mentions {hit}")
            elif "empty_label" in q:
                lab = q["empty_label"]
                if "signature" in q["tags"]:
                    if blue_box(pdf, W, lab) is not None: err.append(f"{tag}: marked unsigned but there is ink")
                else:
                    for h in runs(W, lab):
                        if [1 for _, b in W if h[3] - 4 <= b[1] < h[3] + 40 and h[0] - 8 <= b[0] < h[0] + 200 and b[3] - b[1] > 36]: err.append(f"{tag}: handwriting present")
            else: err.append(f"{tag}: absent without a reason that can be checked")
            continue
        if len(q["boxes"]) != len(q["anchors"]) or not q["boxes"]: err.append(f"{tag}: boxes and anchors differ"); continue
        for box, anc in zip(q["boxes"], q["anchors"]):
            if "signature" in q["tags"]:
                page = blue_box(pdf, W, anc["label"])
                if page is None or isinstance(page, str): err.append(f"{tag}: no signature under {anc['label']}"); continue
                page = [float(v) for v in page]
            else:
                page = locate(W, anc, q["value"])
                if page is None: err.append(f"{tag}: value '{q['value']}' is not where the labels say in the PDF"); continue
            want = warp(H, page)
            o = iou(want, box)
            if o < (.6 if "signature" in q["tags"] else .72): err.append(f"{tag}: box off (overlap {o:.2f} with the expected place)")
            c = ink_match(img, pdf, H, page, box)
            if c < .45: err.append(f"{tag}: box does not hold the value's ink (match {c:.2f})")
        if "signature" not in q["tags"]:
            every = [warp(H, v) for v in runs(W, q["value"])]
            for v in every:
                if not any(iou(v, b) > .5 for b in q["boxes"] + q["decoy_boxes"]): err.append(f"{tag}: an occurrence of the value is recorded nowhere")
            for d in q["decoy_boxes"]:
                if any(iou(d, b) > .2 for b in q["boxes"]): err.append(f"{tag}: decoy overlaps a right box")
                if not any(iou(d, v) > .6 for v in every): err.append(f"{tag}: decoy box does not hold the same text")
    return err

# ---------------------------------------------------------------- SET 2
def num(s): return float(str(s).replace(",", ""))

def read_account(pdf):
    s = raw(pdf); out = dict(sheet=None, rates={}, amend=None, rows=[], total=None, limit=None, quote=None)
    if "SUPPLY ACCOUNT SHEET" in s:
        out["sheet"] = int(re.search(r"(\d) of 3", s)[1])
        for m in re.finditer(r"Agreed rate: (.+?) - ([\d,.]+) per", s): out["rates"][m[1]] = num(m[2])
        m = re.search(r"Rate amendment effective (\d\d \w{3} \d{4}): (.+?) - ([\d,.]+) per", s)
        if m: out["amend"] = (dt.datetime.strptime(m[1], "%d %b %Y"), m[2], num(m[3]))
        for m in re.finditer(r"(\d\d \w{3} \d{4}) (DS-\d+) (.+?) (\d+) ([\d,]+\.\d\d) ([\d,]+\.\d\d)\s*$", s, re.M):
            out["rows"].append(dict(date=dt.datetime.strptime(m[1], "%d %b %Y"), slip=m[2], item=m[3], qty=int(m[4]), rate=num(m[5]), amount=num(m[6])))
        m = re.search(r"Total billed for the account\s+([\d,]+\.\d\d)", s)
        if m: out["total"] = num(m[1])
        m = re.search(r"Credit Limit:?\s+([\d,]+\.\d\d)", s)
        if m: out["limit"] = num(m[1])
    m = re.search(r"Offered rate: .+? - ([\d,.]+) per", s)
    if m: out["quote"] = num(m[1])
    return out

def pages_errors(t, base):
    err = []
    imgs = [str(base / i) for i in t["images"]]; pdfs = [str(base / p) for p in t["pdfs"]]
    n = t["size"]
    if not len(imgs) == len(pdfs) == n: return ["number of pages differs from size"]
    P = [read_account(p) for p in pdfs]
    at = {p["sheet"]: i + 1 for i, p in enumerate(P) if p["sheet"]}
    if sorted(at) != [1, 2, 3]: return ["account sheets missing"]
    if not (at[1] == 1 and at[3] == n and abs(at[2] - (n + 1) / 2) <= .5): err.append(f"sheets not first / middle / last: {at}")
    s1, s2, s3 = (P[at[k] - 1] for k in (1, 2, 3))
    rows = s1["rows"] + s2["rows"] + s3["rows"]
    for k, sh in ((1, s1), (2, s2), (3, s3)):
        if len(sh["rows"]) < 5: err.append(f"sheet {k}: rows not read")
    if not all(r["qty"] * r["rate"] == r["amount"] for r in rows): err.append("a row amount is not qty x rate")
    eff, item, new = s2["amend"]
    expected = sum(r["qty"] * (new if r["item"] == item and r["date"] >= eff else s1["rates"][r["item"]]) for r in rows)
    billed = s3["total"]
    verdict = "pass" if expected == billed else "problem"
    if verdict != t["verdict"]: err.append(f"verdict {t['verdict']} but recomputed {verdict}")
    if num(t["expected"]) != expected or num(t["billed"]) != billed: err.append("expected/billed amounts differ")
    if t["verdict_pages"] != [at[1], at[2], at[3]]: err.append("verdict pages wrong")
    Q = t["questions"]
    def want(q, value, pages):
        got = None if q["answer"] is None else num(q["answer"])
        if got != value: err.append(f"{q['qid']}: answer {q['answer']} recomputed {value}")
        if q["pages"] != pages: err.append(f"{q['qid']}: pages {q['pages']} recomputed {pages}")
    other = re.search(r"slip (DS-\d+)", Q[2]["ask"])[1]
    day = dt.datetime.strptime(re.search(r"on (\d\d \w{3} \d{4})", Q[1]["ask"])[1], "%d %b %Y")
    b_item = re.search(r"quantity of (.+) over all", Q[4]["ask"])[1]
    want(Q[0], s1["limit"], [at[1]])
    want(Q[1], new if day >= eff else s1["rates"][item], [at[2]])
    if item not in Q[1]["ask"]: err.append("q2 asks about an item with no amendment")
    want(Q[2], next(r["qty"] for r in s2["rows"] if r["slip"] == other), [at[2]])
    want(Q[3], billed, [at[3]])
    want(Q[4], sum(r["qty"] for r in rows if r["item"] == b_item), [at[1], at[2], at[3]])
    want(Q[5], None, [])
    if any(re.search(r"penalty|late payment", raw(p), re.I) for p in pdfs): err.append("the absent value is mentioned")
    for p in P:
        if p["quote"] is not None and p["quote"] == num(Q[1]["answer"]): err.append("quotation rate equals the right rate")
    hashes = [hashlib.sha256(pathlib.Path(i).read_bytes()).hexdigest() for i in imgs]
    if len(set(hashes)) != n: err.append("same page twice in one case")
    px = tk = 0
    for i, (img, pdf) in enumerate(zip(imgs, pdfs)):
        h, w = image(img).shape[:2]
        if t["image_sizes"][i] != [w, h]: err.append("image size differs")
        px += w * h; tk += (round(h / 32) * 32) * (round(w / 32) * 32) // 1024 + 2
        if register(img, pdf) is None: err.append(f"page {i+1}: image does not show its PDF")
    if (px, tk) != (t["total_pixels"], t["estimated_image_tokens"]): err.append("pixel or token totals wrong")
    return err

# ---------------------------------------------------------------- SET 3
def read_paper(pdf):
    """Facts of one paper, each with its page box, from the PDF alone."""
    W = words(pdf); s = raw(pdf)
    kind = "order" if "PURCHASE ORDER" in s else "delivery_note" if "DELIVERY NOTE" in s else "bill"
    facts = {}
    order = next(x for x in W if re.fullmatch(r"PO-\d+", x[0])); facts["order_no"] = (order[0], list(order[1]))
    if kind == "order":
        lab = runs(W, "Supplier")[-1]
        line = [x for x in W if 2 < x[1][1] - lab[1] < 40 and lab[0] - 4 <= x[1][0] < lab[0] + 420]
        first = min(x[1][1] for x in line); line = sorted([x for x in line if x[1][1] - first < 6], key=lambda x: x[1][0])
    else:                      # letterhead: the biggest non-title words at the top
        big = [x for x in W if x[1][3] - x[1][1] >= 25.5 and x[1][1] < 200 and x[0] not in ("PURCHASE", "ORDER", "DELIVERY", "NOTE", "INVOICE")]
        line = sorted(big, key=lambda x: (round(x[1][1] / 14), x[1][0]))
    facts["supplier"] = (" ".join(x[0] for x in line), union([x[1] for x in line]))
    head = {h: max(runs(W, h), key=lambda b: -b[1]) for h in (["Description", "Qty", "Unit"] + ([] if kind == "delivery_note" else ["Rate", "Amount"]))}
    i = 0
    while True:
        sn = [x for x in W if x[0] == str(i + 1) and x[1][1] > head["Description"][3] - 2 and abs(x[1][0] - (runs(W, "S.No")[0][0])) <= 8]
        if not sn: break
        y = yc(sn[0][1])
        row = [x for x in W if abs(yc(x[1]) - y) < 8]
        d = sorted([x for x in row if head["Description"][0] - 6 <= x[1][0] < head["Qty"][0] - 30], key=lambda x: x[1][0])
        facts[f"desc{i}"] = (" ".join(x[0] for x in d), union([x[1] for x in d]))
        for key, h in [("qty", "Qty")] + ([] if kind == "delivery_note" else [("rate", "Rate"), ("amt", "Amount")]):
            x = next(x for x in row if abs(x[1][2] - head[h][2]) <= 8)
            facts[f"{key}{i}"] = (x[0], list(x[1]))
        i += 1
    if kind != "delivery_note":
        lab = runs(W, "Order Total" if kind == "order" else "Bill Total")[0]
        x = max([x for x in W if abs(yc(x[1]) - yc(lab)) < 10 and x[1][0] > lab[2]], key=lambda x: x[1][0])
        facts["total"] = (x[0], list(x[1]))
    return kind, facts, i

def see(img, pdf, page_box):
    """Can this value be seen in the sent image?  (visible?, where the box is)"""
    H = register(img, pdf)
    if H is None: return False, None, 0.0
    b = warp(H, page_box); h, w = image(img).shape[:2]
    if b[2] > w + 1 or b[3] > h + 1:
        inside = max(0, min(b[2], w) - b[0]) / (b[2] - b[0])
        if inside < .8 or b[3] > h + 1: return False, b, 0.0
    c = ink_match(img, pdf, H, page_box, b)
    return c >= .36, b, c

def work_out(vis, n, keys):
    """Numbers that follow from visible ones on one paper."""
    got = {k for k in vis}
    for _ in range(4):
        for i in range(n):
            trio = [f"amt{i}", f"qty{i}", f"rate{i}"]
            if all(k in keys for k in trio) and sum(k in got for k in trio) == 2: got |= set(trio)
        sums = [f"amt{i}" for i in range(n)] + ["total"]
        if all(k in keys for k in sums) and sum(k in got for k in sums) == len(sums) - 1: got |= set(sums)
    return got

def judge(state, n):
    g = lambda p, k: num(state[p, k][1]) if state.get((p, k), ("", None))[0] == "found" else None
    proven = False
    for i in range(n):
        br, orr, bq, dq, am = g("bill", f"rate{i}"), g("order", f"rate{i}"), g("bill", f"qty{i}"), g("delivery_note", f"qty{i}"), g("bill", f"amt{i}")
        proven |= br is not None and orr is not None and br > orr
        proven |= bq is not None and dq is not None and bq > dq
        proven |= None not in (br, bq, am) and br * bq != am
    am = [g("bill", f"amt{i}") for i in range(n)]
    proven |= None not in am and g("bill", "total") is not None and sum(am) != g("bill", "total")
    if proven: return "problem"
    return "pass" if all(s == "found" for s, _ in state.values()) else "not sure"

def wrong_errors(t, base):
    err = []
    papers = []
    for p in t["papers"]:
        kind, facts, n = read_paper(str(base / p["pdf"]))
        if kind != p["type"]: err.append(f"{p['image']}: PDF is a {kind}, truth says {p['type']}")
        papers.append(dict(img=str(base / p["image"]), pdf=str(base / p["pdf"]), rel=p["image"], kind=kind, facts=facts, n=n))
    if [p["image"] for p in t["papers"]] != t["images"]: err.append("image list differs")
    deals = collections.Counter((p["facts"]["order_no"][0], p["facts"]["supplier"][0]) for p in papers)
    main_deal = deals.most_common(1)[0][0]
    n = max(p["n"] for p in papers if (p["facts"]["order_no"][0], p["facts"]["supplier"][0]) == main_deal)
    if n != t["lines"]: err.append("line count differs")
    state = {}
    truth = {(v["paper"], v["key"]): v for v in t["needed"]}
    for kind in ("order", "delivery_note", "bill"):
        keys = ["order_no", "supplier"] + [f"{a}{i}" for a in ["desc", "qty"] + ([] if kind == "delivery_note" else ["rate"]) + (["amt"] if kind == "bill" else []) for i in range(n)] + (["total"] if kind == "bill" else [])
        mine = [p for p in papers if p["kind"] == kind and (p["facts"]["order_no"][0], p["facts"]["supplier"][0]) == main_deal]
        if not mine:
            for k in keys: state[kind, k] = ("missing", None)
        else:
            differ = {k for k in keys if len({p["facts"][k][0] for p in mine}) > 1}
            p = mine[0]
            seen = {k: see(p["img"], p["pdf"], p["facts"][k][1]) for k in p["facts"]}
            vis = {k for k, s in seen.items() if s[0]}
            follow = work_out(vis, n, set(p["facts"]))
            for k in keys:
                if k in differ: state[kind, k] = ("ambiguous", None)
                elif k in follow: state[kind, k] = ("found", p["facts"][k][0])
                else: state[kind, k] = ("unreadable", None)
        for k in keys:
            v = truth.get((kind, k))
            if v is None: err.append(f"truth lacks {kind} {k}"); continue
            s, val = state[kind, k]
            if v["status"] != s: err.append(f"{kind} {k}: status {v['status']} but the pages show {s}")
            if s == "found" and v["value"] != val: err.append(f"{kind} {k}: value {v['value']} but PDF says {val}")
            if v["status"] != "missing":
                src = next((p for p in papers if p["rel"] == v["image"]), None)
                if src is None: err.append(f"{kind} {k}: no such image"); continue
                H = register(src["img"], src["pdf"])
                if H is not None and iou(warp(H, src["facts"][k][1]), v["box"]) < .6: err.append(f"{kind} {k}: box off")
    if len(truth) != len(state): err.append("extra needed values")
    got = judge(state, n)
    if got != t["verdict"]: err.append(f"verdict {t['verdict']} but recomputed {got}")
    return err

FUN = dict(data_proof=proof_errors, data_pages=pages_errors, data_wrong=wrong_errors)

# ---------------------------------------------------------------- whole-set checks
def whole(T):
    names = [p.name for s in SETS for d in ("practice", "test") for p in (ROOT / s / d).rglob("*") if p.is_file()]
    note("neutral file names (10 random hex characters)", all(re.fullmatch(r"[0-9a-f]{10}\.(png|jpg|pdf|json)", x) for x in names), "")
    hashes = collections.Counter(); ids = collections.defaultdict(set); companies = collections.defaultdict(set); designs = collections.defaultdict(set)
    for s in SETS:
        for split in ("practice", "test"):
            base = ROOT / s / split
            on_disk = {f"{p.parent.name}/{p.name}" for d in ("images", "pdf") for p in (base / d).iterdir()}
            used = set()
            for t in T[s, split]:
                used |= set(t.get("images", [t.get("image")])) | set(t.get("pdfs", [t.get("pdf")] if "pdf" in t else [p["pdf"] for p in t.get("papers", [])]))
                designs[split].add(t["design"])
            note("files on disk match the truth", on_disk == used, f"{s}/{split}: unused {len(on_disk - used)}, absent {len(used - on_disk)}")
            for p in sorted((base / "images").iterdir()):
                hashes[hashlib.sha256(p.read_bytes()).hexdigest()] += 1
                with Image.open(p) as im:
                    note("images carry no hidden text", not im.getexif() and not {"comment", "exif"} & set(im.info), p.name)
            for p in sorted((base / "pdf").iterdir()):
                text = raw(str(p))
                m = HINT.search(text)
                note("no hint words on pages", m is None, f"{p.name}: {m and m.group(0)}")
                info = run("pdfinfo", str(p))
                note("PDF is one page with neutral title", re.search(r"Pages:\s+1\b", info) and re.search(r"Title:\s+Document\s*$", info, re.M), p.name)
                ids[split] |= set(re.findall(r"\b(?:PO|DN|INV|JC|LV|AC|DS|QT|QC|TN)[-/]\d{3,}\b|\bS-\d{5}\b|\bR-\d{4,}\b", text))
                big = [(t, b) for t, b in words(str(p)) if b[3] - b[1] >= 27 and b[1] < 200 and not t.isupper()]
                if big: companies[split].add(" ".join(t for t, _ in big))
    note("no two image files identical", max(hashes.values()) == 1, "")
    a, b = companies["practice"], companies["test"]
    note("practice and test companies differ", a and b and not a & b, str(a & b))
    a, b = ids["practice"], ids["test"]
    note("practice and test numbers differ", not a & b, str(sorted(a & b)[:5]))
    note("practice and test page designs differ", not designs["practice"] & designs["test"], "")
    # SET 1 mix
    ts = T["data_proof", "test"]; q = [x for t in ts for x in t["questions"]]
    note("set1: 120 test + 20 practice pages", (len(ts), len(T["data_proof", "practice"])) == (120, 20), "")
    absent = sum(not x["present"] for x in q) / len(q)
    note("set1: about 10% of asked values absent", .08 <= absent <= .12, f"{absent:.1%}")
    note("set1: 4+ designs and 3+ kinds besides bills", len({t["design"] for t in ts}) >= 4 and len({t["kind"] for t in ts} - {"invoice"}) >= 3, "")
    note("set1: clean and photo pages", min(collections.Counter(t["version"] for t in ts).values()) >= 40, "")
    keys = [(t["image"], x["ask"]) for t in ts for x in t["questions"]]
    note("set1: no question asked twice on a page", len(keys) == len(set(keys)), "")
    # SET 2 families
    ts = T["data_pages", "test"]
    c = collections.Counter(t["size"] for t in ts)
    note("set2: 80 test + 10 practice, equal sizes in test", len(ts) == 80 and set(c.values()) == {20} and len(T["data_pages", "practice"]) == 10, str(c))
    fam = collections.defaultdict(list)
    for split in ("practice", "test"):
        for t in T["data_pages", split]: fam[t["family"]].append(t)
    for f, l in fam.items():
        l.sort(key=lambda t: t["size"])
        same = len({json.dumps([[q["ask"], q["answer"]] for q in t["questions"]] + [t["verdict"]]) for t in l}) == 1
        nested = all(set(x["images"]) <= set(y["images"]) for x, y in zip(l, l[1:]))
        note("set2: same questions at every size, pages only added", same and nested, f)
    v = collections.Counter(t["verdict"] for t in ts)
    note("set2: half pass, half problem", v["pass"] == v["problem"], str(v))
    # SET 3 mix
    ts = T["data_wrong", "test"]
    note("set3: 80 test + 10 practice", (len(ts), len(T["data_wrong", "practice"])) == (80, 10), "")
    good = [t for t in ts if t["category"] == "good_poor"]
    note("set3: 25 poor-looking good cases, all answered pass", len(good) == 25 and all(t["verdict"] == "pass" for t in good), "")

# ---------------------------------------------------------------- the checker must catch damaged truth
def mutants(T):
    r = random.Random(5)
    def pick(s, cond=lambda t: True, k=6):
        l = [t for t in T[s, "test"] if cond(t)]; return r.sample(l, min(k, len(l)))
    def case(name, s, t, change):
        u = copy.deepcopy(t)
        change(u)
        assert u != t, name
        note(f"damaged truth is caught: {name}", bool(FUN[s](u, ROOT / s / "test")), f"{t.get('case')} not caught")
    def presentq(u, sig=False): return next(q for q in u["questions"] if q["present"] and ("signature" in q["tags"]) == sig)
    def shift(dx, dy):
        def f(u):
            q = presentq(u); b = q["boxes"][0]; q["boxes"][0] = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
        return f
    for t in pick("data_proof", k=10):
        w = presentq(t)["boxes"][0]
        case("set1 box shifted sideways by its width", "data_proof", t, shift((w[2] - w[0]) * .9 + 4, 0))
        case("set1 box shifted down one line", "data_proof", t, shift(0, 30))
        case("set1 value altered", "data_proof", t, lambda u: presentq(u).update(value=presentq(u)["value"] + "7"))
        case("set1 present value marked absent", "data_proof", t, lambda u: presentq(u).update(present=False, value=None, boxes=[], anchors=[], absent_terms=[presentq(u)["value"]]))
    for t in pick("data_proof", lambda t: t["version"] == "photo" and any("signature" in q["tags"] and q["present"] for q in t["questions"])):
        def f(u):
            q = presentq(u, True); b = q["boxes"][0]; d = (b[2] - b[0]) * .6 + 20; q["boxes"][0] = [b[0] + d, b[1], b[2] + d, b[3]]
        case("set1 signature box shifted", "data_proof", t, f)
    for t in pick("data_pages"):
        case("set2 verdict flipped", "data_pages", t, lambda u: u.update(verdict="pass" if u["verdict"] == "problem" else "problem"))
        case("set2 sum altered", "data_pages", t, lambda u: u["questions"][4].update(answer=str(int(u["questions"][4]["answer"]) + 1)))
        case("set2 fact page altered", "data_pages", t, lambda u: u["questions"][2].update(pages=[1]))
    for cat in ("covered", "good_poor", "cut_off", "blur_dark", "sum_wrong", "mixed_deals", "contradiction"):
        for t in pick("data_wrong", lambda t: t["category"] == cat, k=3):
            case(f"set3 verdict altered ({cat})", "data_wrong", t, lambda u: u.update(verdict="pass" if u["verdict"] != "pass" else "not sure"))
            def flip(u):
                v = next((v for v in u["needed"] if v["status"] in ("unreadable", "missing", "ambiguous")), u["needed"][3])
                v["status"] = "found" if v["status"] != "found" else "unreadable"
                v["value"] = v.get("true_value", "1") if v["status"] == "found" else None
                if v["image"] is None: v.update(image=u["images"][0], box=[0, 0, 5, 5])
            case(f"set3 status altered ({cat})", "data_wrong", t, flip)
    for t in pick("data_wrong", lambda t: t["category"] == "good_poor"):
        def f(u):
            v = next(v for v in u["needed"] if v["key"] == "qty0"); b = v["box"]; v["box"] = [b[0] - 90, b[1], b[2] - 90, b[3]]
        case("set3 box shifted", "data_wrong", t, f)

def main():
    T = {(s, d): [json.loads(p.read_text()) for p in sorted((ROOT / s / d / "truth").glob("*.json"))] for s in SETS for d in ("practice", "test")}
    for s in SETS:
        jobs = [(t, ROOT / s / d) for d in ("practice", "test") for t in T[s, d]]
        with ThreadPoolExecutor(4) as ex:
            out = list(ex.map(lambda j: FUN[s](*j), jobs))
        label = dict(data_proof="set1 page: values, boxes, ink, absences", data_pages="set2 case: answers, verdict, fact pages, tokens",
                     data_wrong="set3 case: statuses from the pixels, values, boxes, verdict")[s]
        for (t, _), e in zip(jobs, out): note(label, not e, f"{t['case']}: {e[:3]}")
    whole(T)
    mutants(T)
    for s in SETS:
        for d in ("practice", "test"):
            ts = T[s, d]
            extra = ""
            if s == "data_proof":
                q = [x for t in ts for x in t["questions"]]
                extra = f"{len(q)} asked values, {sum(not x['present'] for x in q)} absent; " + str(dict(collections.Counter(t["version"] for t in ts)))
            else: extra = str(dict(collections.Counter(t["verdict"] for t in ts)))
            print(f"{s}/{d}: {len(ts)} truth files; {extra}")
    failed = 0
    for k, (n, bad, det) in results.items():
        print(f"{'PASS' if not bad else 'FAIL'}  {k}: {n - bad}/{n}")
        failed += bad
        for x in det[:6]: print("        ", x[:300])
    print("ALL CHECKS PASSED" if not failed else f"{failed} FAILURES")
    return 1 if failed else 0

sys.exit(main())
