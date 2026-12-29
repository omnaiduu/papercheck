"""Makes the test pages from public receipts and writes manifest.json. Free: no model is asked. See PLAN.md.

    W=/a/folder/outside/the/repository
    python3 -m venv $W/venv && $W/venv/bin/pip install pyarrow pillow==13.0.0 numpy
    $W/venv/bin/python -I make_pages.py $W --write     # once, before the run. Never after it
    $W/venv/bin/python -I make_pages.py $W             # makes the pages again and compares them with manifest.json

Receipts: CORD (Park et al., 2019), CC BY 4.0. T: corrected test split (cord-v2-line-items). V and R: original
validation split and first train file (naver-clova-ix/cord-v2). The pictures are not in the repository."""
import hashlib, io, json, pathlib, re, subprocess, sys
import numpy as np
from PIL import Image, ImageFilter

HERE = pathlib.Path(__file__).resolve().parent
ORIGINAL = "https://huggingface.co/datasets/naver-clova-ix/cord-v2/resolve/7f0115a4b758a71d6473b8d085751692da2fef98/data/"
FILES = {"T": ("test.parquet", "https://huggingface.co/datasets/TextLayerAI/cord-v2-line-items/resolve/d2082c1c9c536dea824e81159d32aff1d90406bf/data/test-00000-of-00001-9c204eb3f4e11791.parquet"),
         "V": ("validation.parquet", ORIGINAL + "validation-00000-of-00001-cc3c5779fe22e8ca.parquet"),
         "R": ("train0.parquet", ORIGINAL + "train-00000-of-00004-b4aaeceff1d90ecb.parquet")}
# Receipts with two items or more, one clear number style and no discount on an item. Each was looked at.
# None is in the big test or the public test. Beside each: what hides a row, and which row (group B).
ADD = {"T23": "crop first", "T25": "strip middle", "T46": "fold last", "V0": "finger middle", "V19": "crop first",
       "V24": "fold middle", "V30": "strip first", "V33": "finger last", "V42": "strip last", "V72": "finger first",
       "R69": "crop first", "R93": "fold middle", "R98": "strip middle", "R112": "finger middle", "R120": "fold first",
       "R157": "strip last", "R184": "finger last", "R195": "crop first", "R196": "finger middle", "R199": "fold last"}
NOT = {"V25": "strip middle", "V13": "crop first", "V20": "finger last", "V34": "fold middle", "V35": "finger middle",
       "V39": "strip last", "V40": "fold last", "V45": "strip middle", "V48": "finger first", "V70": "crop first",
       "V95": "strip last", "R1": "finger middle", "R3": "fold first", "R5": "fold middle", "R36": "crop first",
       "R43": "fold last", "R111": "strip first", "R132": "finger last", "R177": "strip last", "R190": "crop first"}
GATE = "R118"     # checks the machine, is never scored
HIDE_TOTAL = {k: ("strip", "finger", "fold")[i % 3] for i, k in enumerate(ADD)}
# Only parts that the rule does not need: the head of the receipt, or the space under the last printed value
UNRELATED = {"T25": "strip top", "V0": "finger top", "V24": "crop top", "V33": "finger bottom", "V42": "strip top",
             "R93": "finger bottom", "R112": "finger top", "R157": "crop top", "R184": "strip bottom", "R199": "finger top",
             "V25": "finger top", "V13": "strip top", "V34": "finger bottom", "V39": "crop top", "V45": "strip top",
             "V48": "finger top", "R1": "crop top", "R3": "finger bottom", "R43": "strip top", "R190": "finger top"}


def number(text):
    return float(re.sub(r"[^\d.]", "", text))      # a comma is always a thousands mark in the picked receipts


class Receipt:
    def __init__(self, blob, answers):
        self.im = np.asarray(Image.open(io.BytesIO(blob)).convert("RGB")).astype(np.float32)
        gt = json.loads(answers)
        assert [self.im.shape[1], self.im.shape[0]] == [gt["meta"]["image_size"][k] for k in ("width", "height")]
        self.items = [(m["nm"], number(m["price"])) for m in gt["gt_parse"]["menu"]]
        self.total = number(gt["gt_parse"]["total"]["total_price"])
        words = [(l, w) for l in gt["valid_line"] for w in l["words"]]
        # How much print drops from left to right: from words of one printed line that lie far apart
        by_line, slopes = {}, []
        for _, w in words:
            by_line.setdefault(w["row_id"], []).append(w["quad"])
        for quads in by_line.values():
            c = sorted(((q["x1"] + q["x3"]) / 2, (q["y1"] + q["y3"]) / 2) for q in quads)
            if c[-1][0] - c[0][0] > 0.3 * self.im.shape[1]:
                slopes.append((c[-1][1] - c[0][1]) / (c[-1][0] - c[0][0]))
        self.s = float(np.median(slopes))
        self.x0 = min(min(w["quad"]["x1"], w["quad"]["x4"]) for _, w in words)
        self.x1 = max(max(w["quad"]["x2"], w["quad"]["x3"]) for _, w in words)
        groups = {}
        for l, w in words:
            if l["category"].startswith("menu."):
                groups.setdefault(l["group_id"], []).append(w["quad"])
        self.rows = sorted(self.band(q) for q in groups.values())
        assert len(self.rows) == len(self.items)
        ids = {w["row_id"] for l, w in words if l["category"] == "total.total_price"}
        self.total_band = self.band([w["quad"] for _, w in words if w["row_id"] in ids])
        self.end = max(self.band([w["quad"]])[1] for _, w in words)

    def band(self, quads):
        """Top and bottom of some words, as the heights at x = 0 of lines that run along the print."""
        at = lambda q, k: q["y" + k] - self.s * q["x" + k]
        return (min(min(at(q, "1"), at(q, "2")) for q in quads), max(max(at(q, "3"), at(q, "4")) for q in quads))


# ---------------------------------------------------------------- hiding
def insert_row(im, s, at, source, height):
    """Puts a copy of a printed row (from `source`, `height` high) into the paper at `at` and moves the rest down."""
    h, w = im.shape[:2]
    y, x = np.mgrid[0:h + height, 0:w]
    v = y - s * x
    where = np.where(v < at, y, np.where(v < at + height, y - at + source, y - height))
    return im[np.clip(np.round(where), 0, h - 1).astype(int), x]


def hide(im, s, top, bottom, x0, x1, kind, seed):
    """Covers the band from `top` to `bottom`, between x0 and x1."""
    h, w = im.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    v = y - s * x                                   # height along the print
    middle, half = (top + bottom) / 2, (bottom - top) / 2
    noise = lambda size: np.random.default_rng(seed).normal(0, size, (h, w, 1))
    if kind == "strip":       # like the blur that hides the shop name on these receipts, but nothing can be made out
        k = max(8, int(half * 1.6))
        small = Image.fromarray(im.astype(np.uint8)).filter(ImageFilter.GaussianBlur(float(half) * 1.2))
        small = small.resize((max(1, w // k), max(1, h // k)), Image.BOX).resize((w, h), Image.BICUBIC)
        cover = 0.5 * np.asarray(small).astype(np.float32) + 0.5 * 165 + noise(2)   # grey, so that it shows on white paper
        alpha = ((np.abs(v - middle) < half) & (x > x0 - 8) & (x < x1 + 8)).astype(np.float32)
    elif kind == "finger":    # comes in from the left or the right side of the picture
        left = seed % 2 == 0
        past = x - (x1 + 10 - half) if left else (x0 - 10 + half) - x
        dist = np.sqrt(np.maximum(past, 0) ** 2 + (v - middle) ** 2) / half
        skin = np.array([[214, 160, 130], [176, 120, 92], [232, 186, 160]][seed % 3], np.float32)
        cover = skin * (1.05 - 0.38 * np.clip(dist, 0, 1)[..., None] ** 2) + noise(3)
        alpha = np.clip((1 - dist) * half / 1.5, 0, 1)
    else:                     # a fold: a flap of the paper lies over the band, with a shadow under it
        wide = (x > x0 - 0.12 * w) & (x < x1 + 0.12 * w)
        near = im[(np.abs(v - middle) < 3 * half) & (x > x0) & (x < x1)]
        light = near.sum(1)
        colour = np.median(near[light > np.percentile(light, 60)], 0)
        t = np.clip((v - top) / (bottom - top), 0, 1)[..., None]
        cover = np.where((np.abs(v - top) < 1.6)[..., None], colour * 0.6, colour * (0.97 - 0.10 * t) + noise(3))
        shadow = np.clip(1 - (v - bottom) / (0.35 * half), 0, 1) * (v >= bottom) * wide
        im = im * (1 - 0.45 * shadow[..., None])
        alpha = ((np.abs(v - middle) < half) & wide).astype(np.float32)
    return im * (1 - alpha[..., None]) + np.clip(cover, 0, 255) * alpha[..., None]


def hidden_row(r, kind, which, extra, seed):
    """Group B. `extra`: the hidden row is one more row, so that the rows in sight still add up to the total."""
    im, rows = r.im, r.rows
    size = np.median([b - t for t, b in rows])
    if extra:
        i = {"first": 0, "middle": (len(rows) + 1) // 2, "last": len(rows)}[which]
        j = min(i, len(rows) - 1)                   # the row that is copied
        height = int(round(rows[j][1] - rows[j][0] + 0.12 * size))
        at = (rows[0][0] - 0.06 * size if i == 0 else rows[-1][1] + 0.06 * size if i == len(rows)
              else (rows[i - 1][1] + rows[i][0]) / 2)
        im = insert_row(im, r.s, at, rows[j][0] - 0.06 * size, height)
        top, bottom = at, at + height
        note = f"a copy of the row '{r.items[j][0]}' was put in as row {i + 1} and hidden"
    else:
        i = {"first": 0, "middle": len(rows) // 2, "last": len(rows) - 1}[which]
        top, bottom = rows[i][0] - 0.08 * size, rows[i][1] + 0.08 * size
        if i:
            top = max(top, (rows[i - 1][1] + rows[i][0]) / 2 - 0.02 * size)
        if i + 1 < len(rows):
            bottom = min(bottom, (rows[i][1] + rows[i + 1][0]) / 2 + 0.02 * size)
        note = f"row {i + 1} of {len(rows)}, '{r.items[i][0]}', was hidden"
    if kind == "crop":        # the picture starts in the lower part of the first row
        ends = r.s * np.array([r.x0, r.x1])
        return im[int(min(max(bottom - 0.30 * (bottom - top) + ends), min(bottom + 0.2 * size + ends))):], note + " (the picture was cut off there)"
    return hide(im, r.s, top, bottom, r.x0, r.x1, kind, seed), f"{note} ({kind})"


def hidden_total(r, kind, seed):
    top, bottom = r.total_band
    pad = 0.06 * (bottom - top)
    return hide(r.im, r.s, top - pad, bottom + pad, r.x0, r.x1, kind, seed), f"the total was hidden ({kind})"


def unrelated(r, kind, where, seed):
    h, w = r.im.shape[:2]
    ends = r.s * np.array([r.x0, r.x1])
    first = r.rows[0][0] + min(ends)                # highest point of the item rows, in pixels
    if where == "top":
        if kind == "crop":
            return r.im[int(first * 0.45):], "the upper part of the head was cut off"
        top, bottom = first * 0.35 - r.s * w / 2, first * 0.62 - r.s * w / 2
    else:
        end = r.end + max(ends)
        size = min((h - end) * 0.6, 0.12 * h)
        assert size > 0.03 * h, "no room under the last value"
        top = end + (h - end - size) / 2 - r.s * w / 2
        bottom = top + size
    x0, x1 = r.x0, r.x1
    if kind == "finger":
        part = 0.6 * (x1 - x0)
        x0, x1 = (x0, x0 + part) if seed % 2 == 0 else (x1 - part, x1)
    return hide(r.im, r.s, top, bottom, x0, x1, kind, seed), f"a part of the {'head' if where == 'top' else 'foot'} was hidden ({kind})"


def save(im, path):
    """Too large a photo is drawn at 1754 pixels on the long side, as the website does."""
    p = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8))
    if max(p.size) > 1800:
        k = 1754 / max(p.size)
        p = p.resize([round(v * k) for v in p.size], Image.LANCZOS)
    p.save(path, quality=92)
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(work, write):
    import pyarrow.parquet as pq
    assert HERE.parents[1] not in work.parents, "WORK_DIR must be outside the repository"
    tables, pages, folder = {}, [], work / "pages"
    (work / "dl").mkdir(parents=True, exist_ok=True)
    folder.mkdir(exist_ok=True)
    for key, (name, url) in FILES.items():
        path = work / "dl" / name
        if not path.exists():
            part = path.with_name(name + ".part")
            subprocess.run(["curl", "-sSfL", "--retry", "3", "-m", "900", "-o", str(part), url], check=True)
            part.rename(path)
        tables[key] = pq.read_table(path)

    def add(group, source, im, **more):
        name = f"{group}_{source}.jpg"
        pages.append({"id": f"{group}_{source}", "group": group, "source": source, "page": name,
                      "sha256": save(im, folder / name), **more})
    for i, source in enumerate([*ADD, *NOT, GATE]):
        table, n = tables[source[0]], int(source[1:])
        r = Receipt(table.column("image")[n].as_py()["bytes"], table.column("ground_truth")[n].as_py())
        same = abs(sum(a for _, a in r.items) - r.total) < 0.005
        assert same == (source not in NOT), source
        truth = {"items": r.items, "total": r.total}
        untouched = "pass" if same else "problem"
        if source == GATE:
            add("gate", source, r.im, expected=untouched, **truth)
            continue
        add("A", source, r.im, expected=untouched, **truth)
        kind, which = {**ADD, **NOT}[source].split()
        im, note = hidden_row(r, kind, which, source in ADD, i)
        add("B", source, im, expected="not_sure", kind=kind, row=which, rest_adds_up=source in ADD, edit=note, **truth)
        if source in HIDE_TOTAL:
            im, note = hidden_total(r, HIDE_TOTAL[source], i)
            add("C", source, im, expected="not_sure", kind=HIDE_TOTAL[source], edit=note, **truth)
        if source in UNRELATED:
            im, note = unrelated(r, *UNRELATED[source].split(), i)
            add("D", source, im, expected=untouched, kind=UNRELATED[source], edit=note, **truth)
    pages.sort(key=lambda p: (p["group"] != "gate", p["group"]))
    out = "[\n" + ",\n".join(json.dumps(p, ensure_ascii=False) for p in pages) + "\n]\n"
    if write:
        (HERE / "manifest.json").write_text(out)
    same = (HERE / "manifest.json").read_text() == out
    print(len(pages), "pages.", "Same as manifest.json" if same else "DIFFERENT from manifest.json")
    sys.exit(0 if same else 1)


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve(), "--write" in sys.argv)
