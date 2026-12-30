"""Makes the 45 test pages from public receipts and writes manifest.json. Free: no model is asked.

    W=/a/folder/outside/the/repository
    python3 -m venv $W/venv && $W/venv/bin/pip install pyarrow pillow==13.0.0 numpy
    $W/venv/bin/python -I make_pages.py $W --write     # once, before the run. Never after it
    $W/venv/bin/python -I make_pages.py $W             # makes the pages again and compares them with manifest.json

Receipts: CORD (Park et al., 2019), CC BY 4.0, the same three files as eval/field_doubt. The pictures are not in
the repository.

Which 15 (fixed order, nothing to do with how a model may do): V0, V1, ... (original validation split), then T0, T1,
... (corrected test split), then R0, R1, ... (first train file). A receipt is taken if it was not used in
eval/field_doubt or eval/public_app, subtotal, tax and total are each printed once, subtotal + tax = total exactly,
tax is not zero, the item lines add up to the subtotal, no service charge or discount is printed, every amount of
1,000 or more has a comma ("89.100" is ambiguous to the app, "not sure" under any rule), the subtotal is not labelled
just "TOTAL", the three lines stand in that order, and the picture can be cut between the subtotal and the tax. SKIP
names the receipts that failed the look by eye; the next one was taken. A run prints every receipt passed over.
The comma rule is applied to the words of the dataset; the pages that were taken were also checked by eye.

Per receipt: U untouched. H the total line covered (strip, fold, finger in turn). X the picture cut just under the
subtotal line. total_elsewhere: the number of the total can still be seen on the page, outside the total line."""
import importlib.util, io, json, pathlib, re, subprocess, sys, warnings
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("field_doubt_pages", HERE.parent / "field_doubt" / "make_pages.py")
fd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fd)                       # hide(), save() and FILES
COUNT = 15
KINDS = ("strip", "fold", "finger")
SKIP = {"V44": "a second photo of the receipt V27, which is passed over: one receipt, one decision"}
NO_SUM = "the items do not add up to the subtotal"


def number(text):
    """'Rp 46.300', '46,300' and '46.300,00' are all 46300."""
    s = re.sub(r"[^\d.,]", "", str(text)).strip(".,")
    cents = re.search(r"[.,](\d{1,2})$", s)
    if cents:
        s = s[:cents.start()]
    digits = re.sub(r"\D", "", s)
    return (int(digits) + (int(cents[1]) / 10 ** len(cents[1]) if cents else 0)) if digits else None


def plain(x):
    return int(x) if x == int(x) else round(x, 2)


def printed(gt):
    """(subtotal, tax, total, items) if the answers of the dataset fit the test, else why not."""
    p = gt["gt_parse"]
    sub, total, menu = p.get("sub_total"), p.get("total"), p.get("menu")
    if not isinstance(sub, dict) or not isinstance(total, dict):
        return "no subtotal or total"
    if re.search(r"service|discount", json.dumps([sub, total, menu])) or any("service" in l["category"] or
            "discount" in l["category"] for l in gt["valid_line"]):
        return "service charge or discount"
    values = [sub.get("subtotal_price"), sub.get("tax_price"), total.get("total_price")]
    if not all(isinstance(v, str) for v in values):
        return "subtotal, tax or total not printed once"
    s, t, a = [number(v) for v in values]
    if None in (s, t, a) or t <= 0 or s == a or abs(s + t - a) > 0.001:
        return "subtotal + tax is not the total"
    items = item_lines(menu or [])
    if not items or abs(sum(x for _, x in items) - s) > 0.001:
        return NO_SUM
    return s, t, a, items


def item_lines(menu):
    """[name, amount] of every item line with an amount, sub-lines too, or None if one cannot be read."""
    out = []
    for m in menu if isinstance(menu, list) else [menu]:
        if not isinstance(m, dict):
            return None
        if "price" in m:
            amount = number(m["price"]) if isinstance(m["price"], str) else None
            if amount is None:
                return None
            name = m.get("nm", "")
            out.append([" ".join(name) if isinstance(name, list) else name, plain(amount)])
        if "sub" in m:
            below = item_lines(m["sub"])
            if below is None:
                return None
            out += below
    return out


def limit(sub, total):
    """The roundest number strictly between the two, near the middle."""
    middle = (sub + total) / 2
    for step in (m * 10 ** e for e in range(8, -3, -1) for m in (5, 1)):
        x = round(middle / step) * step
        if sub < x < total:
            return plain(x)
    raise ValueError("no number between")


class Receipt:
    def __init__(self, blob, gt):
        self.im = np.asarray(Image.open(io.BytesIO(blob)).convert("RGB")).astype(np.float32)
        assert [self.im.shape[1], self.im.shape[0]] == [gt["meta"]["image_size"][k] for k in ("width", "height")]
        self.words = [(l["category"], w) for l in gt["valid_line"] for w in l["words"]]
        # How much print drops from left to right, as in eval/field_doubt
        by_line, slopes = {}, []
        for _, w in self.words:
            by_line.setdefault(w["row_id"], []).append(w["quad"])
        for quads in by_line.values():
            c = sorted(((q["x1"] + q["x3"]) / 2, (q["y1"] + q["y3"]) / 2) for q in quads)
            if c[-1][0] - c[0][0] > 0.3 * self.im.shape[1]:
                slopes.append((c[-1][1] - c[0][1]) / (c[-1][0] - c[0][0]))
        self.s = float(np.median(slopes)) if slopes else 0.0
        self.x0 = min(min(w["quad"]["x1"], w["quad"]["x4"]) for _, w in self.words)
        self.x1 = max(max(w["quad"]["x2"], w["quad"]["x3"]) for _, w in self.words)
        self.size = float(np.median([b - t for t, b in (self.band([w["quad"]]) for _, w in self.words)]))
        self.line = {name: self.line_of(cat) for name, cat in (("sub", "sub_total.subtotal_price"),
                     ("tax", "sub_total.tax_price"), ("total", "total.total_price"))}

    def band(self, quads):
        """Top and bottom of some words, as the heights at x = 0 of lines that run along the print."""
        at = lambda q, k: q["y" + k] - self.s * q["x" + k]
        return (min(min(at(q, "1"), at(q, "2")) for q in quads), max(max(at(q, "3"), at(q, "4")) for q in quads))

    def line_of(self, category):
        """All words of the printed line(s) that hold this value, its label too."""
        ids = {w["row_id"] for c, w in self.words if c == category}
        return [w for _, w in self.words if w["row_id"] in ids]

    def bands(self):
        return {k: self.band([w["quad"] for w in v]) for k, v in self.line.items()}

    def covered(self):
        """The band that hides the total line, not reaching into the lines next to it."""
        top, bottom = self.bands()["total"]
        pad = 0.12 * self.size
        mine = {w["row_id"] for w in self.line["total"]}
        others = [self.band([w["quad"]]) for _, w in self.words if w["row_id"] not in mine]
        above = [b for t, b in others if t + b < top + bottom]
        below = [t for t, b in others if t + b > top + bottom]
        high = max(top - pad, min(top, (max(above) + top) / 2)) if above else top - pad
        low = min(bottom + pad, max(bottom, (min(below) + bottom) / 2)) if below else bottom + pad
        return high, low

    def cut(self):
        """The height where the picture ends: just under the lowest point of the subtotal line. A little room is
        left below it, but not into the highest point of the tax line."""
        ys = lambda w: [w["quad"]["y" + k] for k in "1234"]
        low = max(max(ys(w)) for w in self.line["sub"])
        tax = min(min(ys(w)) for w in self.line["tax"])
        return int(round(max(low, min(low + 0.12 * self.size, tax))))

    def unfit(self):
        """Why the pages of this receipt would not be what they say, or None."""
        if not all(self.line.values()):
            return "a line has no place in the answers"
        money = re.compile(r"price|sub_total")
        if any(re.search(r"\d\.\d{3}(?!\d|\s*%)", w["text"]) for _, w in self.words):
            return "the dataset writes an amount with a dot"
        if any(money.search(c) and re.search(r"(?<![\d,.])\d{4,}", w["text"]) for c, w in self.words):
            return "amounts printed without a thousands comma"
        if re.sub(r"[^a-z]", "", " ".join(w["text"] for w in self.line["sub"]).lower()) == "total":
            return 'the subtotal is labelled "TOTAL"'
        b = self.bands()
        middle = {k: (t + d) / 2 for k, (t, d) in b.items()}
        rows = [{w["row_id"] for w in self.line[k]} for k in ("sub", "tax", "total")]
        if not (middle["sub"] < middle["tax"] < middle["total"]) or rows[0] & rows[1] or rows[1] & rows[2]:
            return "the lines are not subtotal, tax, total from the top"
        if b["total"][1] - b["total"][0] > 2.6 * self.size:
            return "the total is printed over more than one line"
        for w in [*self.line["tax"], *self.line["total"]]:
            ys = [w["quad"]["y" + k] for k in "1234"]
            if (self.cut() - (ys[0] + ys[1]) / 2) / max(1, (ys[2] + ys[3] - ys[0] - ys[1]) / 2) > 0.35:
                return "too skewed to cut between the subtotal and the tax"

    def elsewhere(self, total, keep):
        """Is the number of the total printed in a place that keep() says is still in sight?"""
        mine = {w["row_id"] for w in self.line["total"]}
        return any(number(w["text"]) == total and w["row_id"] not in mine and keep(w) for _, w in self.words)


def drawn(im):
    """The picture at the size the website sends it (as fd.save does), so that a cut page keeps the same scale."""
    k = 1754 / max(im.shape[:2]) if max(im.shape[:2]) > 1800 else 1
    if k == 1:
        return im, k
    p = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8))
    return np.asarray(p.resize([round(v * k) for v in p.size], Image.LANCZOS)), k


def darken(r, hidden, kind, top, bottom):
    """A strip or a fold can be nearly the colour of the paper: make it one that a person plainly sees."""
    h, w = r.im.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    band = np.abs(y - r.s * x - (top + bottom) / 2) < (bottom - top) / 2
    if kind == "strip":
        band &= (x > r.x0 - 8) & (x < r.x1 + 8)
        hidden[band] = 0.3 * hidden[band] + 0.7 * 70
    elif kind == "fold":
        band &= (x > r.x0 - 0.12 * w) & (x < r.x1 + 0.12 * w)
        hidden[band] *= 0.72
    return hidden


def pages_of(r, kind, seed):
    """The three pictures of one receipt: (group, picture, kind, keep)."""
    top, bottom = r.covered()
    x0, x1 = r.x0, r.x1
    if kind == "finger":                  # the round tip must end beyond the print, or a corner stays in sight
        half = (bottom - top) / 2
        x0, x1 = (x0, x1 + half) if seed % 2 == 0 else (x0 - half, x1)
    cut = r.cut()
    inside = lambda w: top <= sum(r.band([w["quad"]])) / 2 <= bottom
    above = lambda w: max(w["quad"]["y3"], w["quad"]["y4"]) <= cut
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)          # the case that the next lines mend
        hidden = fd.hide(r.im, r.s, top, bottom, x0, x1, kind, seed)
    if np.isnan(hidden).any():            # a fold on pure white paper finds no paper colour: a speck of noise gives one
        specks = np.random.default_rng(seed).uniform(0, 0.01, r.im.shape).astype(np.float32)
        hidden = fd.hide(r.im + specks, r.s, top, bottom, x0, x1, kind, seed)
    assert not np.isnan(hidden).any()
    hidden = darken(r, hidden, kind, top, bottom)
    full, k = drawn(r.im)
    return [("U", r.im, None, lambda w: True),
            ("H", hidden, kind, lambda w: not inside(w)),
            ("X", full[:int(round(cut * k))], "crop", above)]


def used():
    """Receipts of the CORD files that earlier tests used."""
    text = "".join((HERE.parent / p).read_text() for p in ("field_doubt/manifest.json", "public_app/selection.json"))
    return set(re.findall(r'"(?:[A-D]_|gate_)?([VTR]\d+)"', text))


def main(work, write):
    import pyarrow.parquet as pq
    assert HERE.parents[1] not in work.parents, "WORK_DIR must be outside the repository"
    folder = work / "pages"
    (work / "dl").mkdir(parents=True, exist_ok=True)
    folder.mkdir(exist_ok=True)
    taken, pages, passed, old = 0, [], {}, used()
    for key in "VTR":
        name, url = fd.FILES[key]
        path = work / "dl" / name
        if not path.exists():
            part = path.with_name(name + ".part")
            subprocess.run(["curl", "-sSfL", "--retry", "3", "-m", "900", "-o", str(part), url], check=True)
            part.rename(path)
        table = pq.read_table(path)
        answers = table.column("ground_truth").to_pylist()
        for n, gt in enumerate(map(json.loads, answers)):
            source = f"{key}{n}"
            values = printed(gt)
            if taken == COUNT or source in old or isinstance(values, str):
                if values == NO_SUM and taken < COUNT and source not in old:
                    passed[source] = values
                continue
            r = Receipt(table.column("image")[n].as_py()["bytes"], gt)
            why = SKIP.get(source) or r.unfit()
            if why:
                passed[source] = why
                continue
            sub, tax, total, items = values
            for group, im, kind, keep in pages_of(r, KINDS[taken % 3], n):
                file = f"{group}_{source}.jpg"
                pages.append({"id": f"{group}_{source}", "group": group, "source": source, "page": file,
                              "sha256": fd.save(im, folder / file), "kind": kind,
                              "total_elsewhere": r.elsewhere(total, keep), "subtotal": plain(sub), "tax": plain(tax),
                              "total": plain(total), "limit": limit(sub, total), "items": items})
            taken += 1
    assert taken == COUNT, f"only {taken} receipts fit"
    pages.sort(key=lambda p: "UHX".index(p["group"]))
    out = "[\n" + ",\n".join(json.dumps(p, ensure_ascii=False) for p in pages) + "\n]\n"
    if write:
        (HERE / "manifest.json").write_text(out)
    same = (HERE / "manifest.json").read_text() == out
    for source, why in passed.items():
        print("passed over", source, "-", why)
    print(len(pages), "pages.", "Same as manifest.json" if same else "DIFFERENT from manifest.json")
    sys.exit(0 if same else 1)


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve(), "--write" in sys.argv)
