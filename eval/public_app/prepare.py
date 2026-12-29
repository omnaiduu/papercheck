"""Downloads the papers (free), checks their hashes and makes the page images. Nothing here talks to a model.

    python3 -m venv WORK_DIR/venv && WORK_DIR/venv/bin/pip install pyarrow pillow==13.0.0
    WORK_DIR/venv/bin/python -I prepare.py WORK_DIR download     # answers, index and receipts (300 MB)
    WORK_DIR/venv/bin/python -I prepare.py WORK_DIR papers       # the picked papers, into WORK_DIR/pages
    WORK_DIR/venv/bin/python -I prepare.py WORK_DIR check        # compares the pages with pages.json

Needs curl, LibreOffice, node and app/node_modules. WORK_DIR must be outside the repository.
`papers --write-hashes` writes pages.json. Do that once, before the run, and never after it."""
import csv, hashlib, io, json, os, pathlib, re, shutil, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor

TWM = "https://huggingface.co/datasets/DevLCodes/three-way-matching-dataset/resolve/c97a3a83c59befdc9c5bcb38323268304dbb8cf3/"
CORD = "https://huggingface.co/datasets/TextLayerAI/cord-v2-line-items/resolve/d2082c1c9c536dea824e81159d32aff1d90406bf/"
FILES = {"twm/README.md": TWM + "README.md", "twm/documents_index.csv": TWM + "documents_index.csv",
         "twm/data/cases_test.jsonl": TWM + "data/cases_test.jsonl", "twm/data/cases_train.jsonl": TWM + "data/cases_train.jsonl",
         "cord/README.md": CORD + "README.md", "cord/test.parquet": CORD + "data/test-00000-of-00001-9c204eb3f4e11791.parquet"}
HERE = pathlib.Path(__file__).resolve().parent
sha = lambda path: hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def curl(url, dest):
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(dest.name + ".part")
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-m", "900", "-o", str(part), url], check=True)
        part.rename(dest)
    return dest


def neutral(path, dest):
    """Delivery notes of short deliveries say so in a stamp, a remark, a condition column and a red row. Those four are
    given the words and colours every other note has. The quantities are not touched. Returns what was changed."""
    with zipfile.ZipFile(path) as z:
        parts = {n: z.read(n) for n in z.namelist()}
    xml, changed = parts["word/document.xml"].decode(), []

    def swap(pattern, new, times):
        nonlocal xml
        changed.extend(re.findall(pattern, xml))
        xml, n = re.subn(pattern, new, xml)
        assert n in times, (path.name, pattern, n)
    swap(r"DOCK INSPECTION STAMP: \[(?:SHORT SHIPMENT NOTED|PARTIAL RECEIPT)\]", "DOCK INSPECTION STAMP: [RECEIVED &amp; VERIFIED]", [1])
    swap(r"Dock Clerk Remarks: (?:Counted|Partial shipment)[^<]*?(?= - [A-Z]\. \w+<)", "Dock Clerk Remarks: Checked &amp; unloaded at dock. Seal intact.", [1])
    swap(r"(?:Short \d+ \w+ \(Backordered\)|Partial Delivery 1 of 2 \(\d+ \w+ remaining\))", "Good / Intact", range(1, 9))
    rows = re.split(r"(?=<w:tr[ >])", xml)
    table = next(i for i, r in enumerate(rows) if ">Accepted<" in r)
    for i in range(table + 1, len(rows)):
        if 'w:fill="FEF2F2"' in rows[i]:
            rows[i] = rows[i].replace('w:fill="FEF2F2"', 'w:fill="%s"' % ("FFFFFF" if (i - table) % 2 else "F9FAFB"))
            changed.append("red row %d" % (i - table))
    parts["word/document.xml"] = "".join(rows).encode()
    text = re.sub("<[^>]+>", " ", "".join(rows))
    assert not re.search(r"short|partial|backorder|remaining|FEF2F2", text, re.I), path.name
    with zipfile.ZipFile(dest, "w") as z:
        for name, data in parts.items():
            z.writestr(zipfile.ZipInfo(name), data)
    return changed


def photo(blob, stem):
    """What the website does with a photo: kept as it is up to 1800 pixels and 2 MB, else drawn at 1754 pixels."""
    from PIL import Image
    im = Image.open(io.BytesIO(blob))
    if max(im.size) <= 1800 and len(blob) <= 2 * 1024 * 1024:
        (dest := stem.with_suffix({"PNG": ".png", "JPEG": ".jpg"}[im.format])).write_bytes(blob)
    else:
        k = min(1, 1754 / max(im.size))
        im.convert("RGB").resize([round(v * k) for v in im.size], Image.LANCZOS).save(dest := stem.with_suffix(".jpg"), quality=88)
    return dest


def papers(work):
    import pyarrow.parquet as pq
    selection = json.loads((HERE / "selection.json").read_text())
    index = {r["file_path"]: r["sha256"] for r in csv.DictReader(open(work / "twm/documents_index.csv"))}
    sets = [selection["gate"]] + selection["sets"]
    orders = [(s, key, f) for s in sets if s["workflow"] == "orders" for key, f in s["files"].items()]
    assert all(re.fullmatch(r"documents/CASE_\d{4}/[A-Z0-9-]+\.(pdf|docx|png|jpg)", f) for _, _, f in orders)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda o: curl(TWM + o[2], work / "twm" / o[2]), orders))
    ready, pages = work / "ready", work / "pages"
    for d in (ready, pages):
        shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    edits = {}
    for s, key, f in orders:
        src = work / "twm" / f
        assert sha(src) == index[f], "hash of " + f
        dest = ready / f"{s['id']}-{key}{src.suffix}"
        if s["edited"] and key == "note":
            edits[s["id"]] = neutral(src, dest)
        else:
            shutil.copyfile(src, dest)
    word = sorted(map(str, ready.glob("*.docx")))
    subprocess.run(["soffice", "-env:UserInstallation=" + (work / "office").as_uri(), "--headless", "--convert-to", "pdf",
                    "--outdir", str(ready), *word], check=True, stdout=subprocess.DEVNULL)
    for f in word:
        assert os.path.exists(f[:-5] + ".pdf"), f
        os.remove(f)
    images = pq.read_table(work / "cord/test.parquet", columns=["image"]).column("image")
    for s in sets:
        if s["workflow"] == "receipts":
            photo(images[int(s["id"][5:])].as_py()["bytes"], pages / f"{s['id']}-receipt-1")
    # The app's own code turns PDFs into pages
    subprocess.run(["node", str(HERE / "eval.mjs"), "draw", str(ready), str(pages)], check=True)
    return edits


def hashes(work):
    out = {}
    for p in sorted((work / "pages").iterdir()):
        out[p.name] = sha(p)
    return out


def main(work, command, *flags):
    assert HERE.parents[1] not in work.parents, "WORK_DIR must be outside the repository"
    if command == "download":
        for name, url in FILES.items():
            curl(url, work / name)
        return
    if command == "papers":
        edits = papers(work)
        if "--write-hashes" in flags:
            out = {"pages": hashes(work), "edited_notes": edits}
            (HERE / "pages.json").write_text(json.dumps(out, indent=1) + "\n")
    want, have = json.loads((HERE / "pages.json").read_text())["pages"], hashes(work)
    wrong = sorted(k for k in want.keys() | have.keys() if want.get(k) != have.get(k))
    print(f"{len(have)} pages, {len(wrong)} differ from pages.json", *wrong[:10])
    sys.exit(1 if wrong else 0)


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve(), *sys.argv[2:])
