"""Makes the pictures of groups M and D and writes more.json. Free: no model is asked. See PLAN.md.

    W=/a/folder/outside/the/repository     # the same folder as for make_pages.py; needs poppler
    $W/venv/bin/python -I make_more_pages.py $W --write     # once, before the run. Never after it
    $W/venv/bin/python -I make_more_pages.py $W             # makes the pages again and compares them with more.json

M: the three account sheets of six invented bills of eval/data_pages (the first six 3-page cases that pass, by name),
drawn from the PDF at 1754 pixels on the long side. The total is printed on the last sheet only.
D: all receipts found in the three CORD files (CC BY 4.0) with a printed discount, amounts with a thousands comma,
a printed total and items minus discounts = total, none used by another test. Truth below was checked by eye."""
import hashlib, importlib.util, io, json, pathlib, re, subprocess, sys

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("field_doubt_pages", HERE.parent / "field_doubt" / "make_pages.py")
fd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fd)                                     # save() and FILES

# source: (item lines, discounts as printed, total)
D = {
    "V8": ([("TALAM UNGU", 19500), ("MIKA KECIL", 0)], ["-7,800"], 11700),
    "T4": ([("ICE BLACKCOFFE", 82000), ("AVOCADO COFFEE", 61000), ("CHIKEN KATSU FF", 51000)], ["19,400"], 174600),
    "T61": ([("TALAM UNGU", 6500), ("AREM - AREM", 8000), ("LEMPER", 18000), ("MIKA SEDANG", 0), ("PLASTIK KECIL", 0), ("TEH KOTAK", 5000)], ["-2,600", "-3,200", "-7,200"], 24500),
    "R20": ([("BUBUR UNGU", 26000), ("SENDOK BEBEK", 0), ("WAJIK", 7000), ("CENTIK MANIS", 5500), ("PLASTIK SEDANG", 0)], ["-7,800", "-2,100", "-1,650"], 26950),
    "R33": ([("AREM - AREM", 8000), ("LEMPER", 9000), ("PLASTIK KECIL", 0)], ["-3,200", "-3,600"], 10200),
    "R63": ([("PIS COK KEJU", 11500), ("COKLAT KEJU", 11000), ("BANANA KISMIS", 8000)], ["-2,300", "-2,200", "-2,400"], 23600),
    "R77": ([("KP BRANDING L", 1), ("M/POKO STD XXL5", 17100), ("HANSPLSI FOOT 6", 22400), ("CTPAIN PATCH 4S", 78600)], ["-1"], 118100),
    "R149": ([("#PKTPOLSBTSPON2S", 8000), ("BENECOL LYCHEE 2S", 14000), ("REGAL MARIE 125 GR", 12200), ("7 UP CAN 330 ML", 6000), ("SAKATONIK LVR 10S", 6400), ("DUA BELIBIS SBL135", 9300), ("DAUN SEREH", 5811)],
             ["800-", "1,400-", "1,260-", "1,220-", "600-", "640-", "1,400-", "790-", "581-"], 53020),
    "R156": ([("BOLU KUKUS PX", 39000), ("PLASTIK SEDANG", 0)], ["-11,700"], 27300),
    "R167": ([("RISOL ROGUT", 18000), ("MIKA KCL", 0), ("PLASTIK 25", 0)], ["-5,400"], 12600),
    "R173": ([("MANUKA HONEY", 385000)], ["-38,500"], 346500),
    "R180": ([("CHOCO CHIP", 26000), ("CHOCO BANANA", 42000), ("CRISPY CHOCO", 14000), ("CRISPY CHOCO", 14000), ("CHOCBAN CUP", 36000), ("RED VELVET", 32000)], ["-16,400"], 147600),
}
ROW = re.compile(r"\b\d\d \w{3} \d{4}\s+DS-\d+\s+(.+?)\s{2,}(\d[\d,]*)\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s*$")


def money(text):
    return float(text.replace(",", ""))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bills(folder):
    data = HERE.parent / "data_pages" / "test"
    cases = [json.loads(p.read_text()) for p in sorted((data / "truth").glob("*.json"))]
    out = []
    for case in [c for c in cases if c["size"] == 3 and c["verdict"] == "pass"][:6]:
        pages, total = [], None
        for n, pdf in enumerate(case["pdfs"], 1):
            text = subprocess.run(["pdftotext", "-layout", str(data / pdf), "-"], capture_output=True, text=True, check=True).stdout
            assert re.search(rf"\b{n} of 3\b", text), case["case"]
            items = [[m[1], money(m[4])] for m in map(ROW.search, text.splitlines()) if m]
            total = re.search(r"Total billed for the account\s+([\d,.]+)", text) or total
            name = f"M_{case['case']}_p{n}"
            subprocess.run(["pdftoppm", "-singlefile", "-scale-to", "1754", "-jpeg", "-jpegopt", "quality=88",
                            str(data / pdf), str(folder / name)], check=True)
            pages.append({"id": name, "page": name + ".jpg", "sha256": sha(folder / (name + ".jpg")), "items": items})
        total = money(total[1])
        assert total == money(case["billed"]) and abs(sum(a for p in pages for _, a in p["items"]) - total) < 0.005
        partial = sum(a for p in pages[:-1] for _, a in p["items"])
        limit = round((partial + total) / 2, -3)
        assert partial < limit < total
        out.append({"id": f"M_{case['case']}", "total": total, "partial": partial, "limit": limit, "pages": pages})
    return out


def receipts(work, folder):
    import pyarrow.parquet as pq
    tables, out = {}, []
    for source, (items, discounts, total) in D.items():
        name, _ = fd.FILES[source[0]]
        table = tables.setdefault(source[0], pq.read_table(work / "dl" / name))
        im = fd.np.asarray(fd.Image.open(io.BytesIO(table.column("image")[int(source[1:])].as_py()["bytes"])).convert("RGB"))
        assert sum(a for _, a in items) - sum(int(re.sub(r"\D", "", d)) for d in discounts) == total, source
        page = f"D_{source}.jpg"
        out.append({"id": f"D_{source}", "page": page, "sha256": fd.save(im, folder / page),
                    "items": items, "discounts": discounts, "total": total})
    return out


def main(work, write):
    assert HERE.parents[1] not in work.parents, "WORK_DIR must be outside the repository"
    folder = work / "pages"
    folder.mkdir(parents=True, exist_ok=True)
    groups = {"M": bills(folder), "D": receipts(work, folder)}
    out = "{\n" + ",\n".join(f'"{g}": [\n' + ",\n".join(json.dumps(x, ensure_ascii=False) for x in v) + "\n]"
                             for g, v in groups.items()) + "\n}\n"
    if write:
        (HERE / "more.json").write_text(out)
    same = (HERE / "more.json").read_text() == out
    print(len(groups["M"]), "bills,", len(groups["D"]), "receipts.", "Same as more.json" if same else "DIFFERENT from more.json")
    sys.exit(0 if same else 1)


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve(), "--write" in sys.argv)
