"""Part 2: ready-made data, reading test only. Downloads with curl (pinned commits), picks pages, writes truth.
usage: python3 -I ready.py DATA_DIR   (CORD needs pyarrow: the build script calls this with the venv's python)"""
import io, json, pathlib, random, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

SEED = 20261228
TERN = "Azzindani/Tern_Business_Documents"; TERN_REV = "0f88f0cb5d564c129374efecfb77aea2b3d74c93"
CORD = "TextLayerAI/cord-v2-line-items"; CORD_REV = "d2082c1c9c536dea824e81159d32aff1d90406bf"
CORD_FILE = "data/test-00000-of-00001-9c204eb3f4e11791.parquet"
KINDS = ["purchase_order", "delivery_note", "invoice"]
PER_KIND, DEGRADED_MAX = 20, 8                # 3 kinds x 20 pages = 60

def curl(repo, rev, path, dest):
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(dest.name + ".part")
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-m", "900", "-o", str(part),
                        f"https://huggingface.co/datasets/{repo}/resolve/{rev}/{path}"], check=True)
        part.rename(dest)
    return dest

def pages(pdf):
    out = subprocess.run(["pdfinfo", str(pdf)], capture_output=True, text=True, check=True).stdout
    return int(re.search(r"Pages:\s+(\d+)", out)[1])

def as_printed(j):
    """The source JSON as the page shows it: money in major units, null for what is not printed."""
    j = json.loads(json.dumps(j))
    assert j["currency"] in ("USD", "SGD", "PHP", "MYR", "THB"), j["currency"]      # two-decimal currencies only
    money = lambda v: None if v is None else v / 100
    for l in j["lines"]:
        for k in ("unitPrice", "net", "tax", "gross"): l[k] = money(l[k]) if j["priced"] else None
        if not j["priced"]: l["discountPct"] = l["taxRate"] = None
        elif not l["discountPct"]: l["discountPct"] = None          # the cell is left blank on the page
    for k, v in j["totals"].items(): j["totals"][k] = money(v) if j["priced"] else None
    if j.get("printedGross") is not None:
        j["printedGross"] = money(j["printedGross"])
        if j["priced"]: j["totals"]["gross"] = j["printedGross"]    # the total the page shows
    return j

def tern(data):
    dl = data / "downloads" / "tern"
    get = lambda p: curl(TERN, TERN_REV, p, dl / p)
    tree = curl(TERN, TERN_REV, "README.md", dl / "README.md")
    api = dl / "tree.json"
    if not api.exists():
        subprocess.run(["curl", "-sSfL", "-m", "120", "-o", str(api), f"https://huggingface.co/api/datasets/{TERN}/revision/{TERN_REV}"], check=True)
    files = [s["rfilename"] for s in json.loads(api.read_text())["siblings"]]
    assert all(".." not in f and not f.startswith("/") for f in files)
    get("manifest.jsonl"); get("degraded.jsonl")
    wanted = [f for f in files if re.search(r"/documents/\d+-(%s)\.json$" % "|".join(KINDS), f)]
    with ThreadPoolExecutor(8) as ex: list(ex.map(get, wanted))
    docs = {}
    for f in wanted:
        j = json.loads((dl / f).read_text())
        docs[j["id"]] = dict(chain=f.split("/")[2], base=f.rsplit("/", 2)[0], path=f, j=j)
    english = {d["chain"] for d in docs.values() if d["j"]["kind"] == "invoice" and d["j"]["lang"] == "en"}
    docs = {k: d for k, d in docs.items() if d["chain"] in english and d["j"]["lang"] == "en"}
    two = {c for c in english if sum(d["chain"] == c and d["j"]["kind"] == "delivery_note" for d in docs.values()) == 2}
    r = random.Random(SEED)
    with ThreadPoolExecutor(8) as ex: list(ex.map(lambda d: get(d["path"][:-5] + ".pdf"), docs.values()))
    for d in docs.values(): d["pages"] = pages(dl / (d["path"][:-5] + ".pdf"))
    chosen, used = [], set()
    # damaged copies whose values are unchanged (read_same). Only a few orders and notes have them, so take what there is
    degraded = [json.loads(l) for l in (dl / "degraded.jsonl").read_text().splitlines()]
    degraded = [x for x in degraded if x["chain"] in english and x["outcome"] == "read_same"]
    with ThreadPoolExecutor(8) as ex:
        specs = list(ex.map(lambda x: json.loads(get(x["path"] + "/degrade.json").read_text()), degraded))
    cands = []
    for x, s in zip(degraded, specs):
        groups = {}
        for p in s["pages"]:
            src = p.get("from") or {}
            if src.get("docId") in docs: groups.setdefault(src["docId"], []).append((src["page"], p["page"], p.get("ops", [])))
        for k, g in groups.items():
            g.sort()
            if [a for a, _, _ in g] == list(range(1, docs[k]["pages"] + 1)):
                cands.append(dict(id=k, scenario=x["scenario"], path=x["path"], packet_pages=[b for _, b, _ in g],
                                  ops=sorted({o for _, _, ops in g for o in ops}), note=s["description"]))
    r.shuffle(cands)
    scen, got = {}, {}
    for kind in KINDS:
        left = DEGRADED_MAX
        while left:
            ok = [c for c in cands if docs[c["id"]]["j"]["kind"] == kind and docs[c["id"]]["pages"] <= left and c not in chosen]
            if not ok: break
            times = lambda c: sum(z["id"] == c["id"] for z in chosen)
            c = min(ok, key=lambda c: (times(c), scen.get(c["scenario"], 0), c["id"]))
            chosen.append(c); used.add(c["id"]); scen[c["scenario"]] = scen.get(c["scenario"], 0) + 1
            left -= docs[c["id"]]["pages"]
        got[kind] = DEGRADED_MAX - left
    # clean documents fill each kind to PER_KIND pages: two long ones first, then spread over deals
    for kind in KINDS:
        pool = sorted((k for k, d in docs.items() if d["j"]["kind"] == kind), key=str); r.shuffle(pool)
        longish = [k for k in pool if docs[k]["pages"] > 1][:2]
        pool.sort(key=lambda k: (k not in longish, not (kind == "delivery_note" and docs[k]["chain"] in two), k in used,
                                 sum(docs[c["id"]]["chain"] == docs[k]["chain"] for c in chosen)))
        left = PER_KIND - got[kind]
        for k in pool:
            if docs[k]["pages"] <= left:
                chosen.append(dict(id=k, scenario=None, packet_pages=None)); used.add(k); left -= docs[k]["pages"]
        assert left == 0, (kind, "clean", left)
    out = data / "ready" / "tern"; shutil.rmtree(out, ignore_errors=True)
    (out / "png").mkdir(parents=True); (out / "pdf").mkdir()
    truth, names = [], set()
    for c in chosen:
        d = docs[c["id"]]
        while (name := "%010x" % r.getrandbits(40)) in names: pass
        names.add(name)
        rec = dict(name=name, kind=d["j"]["kind"], damage=c["scenario"], damage_note=c.get("note"), damage_ops=c.get("ops"),
                   source=d["path"], source_pages=c["packet_pages"], images=[], pdf=None, truth=as_printed(d["j"]))
        if c["scenario"]:
            pdf = get(c["path"] + "/packet.pdf"); wanted_pages, res = c["packet_pages"], "130"
        else:
            pdf = dl / (d["path"][:-5] + ".pdf"); wanted_pages, res = range(1, d["pages"] + 1), "150"
            shutil.copyfile(pdf, out / "pdf" / f"{name}.pdf"); rec["pdf"] = f"pdf/{name}.pdf"
        for i, n in enumerate(wanted_pages, 1):
            stem = out / "png" / f"{name}_{i}"
            subprocess.run(["pdftoppm", "-png", "-r", res, "-f", str(n), "-l", str(n), "-singlefile", str(pdf), str(stem)], check=True)
            rec["images"].append(f"png/{name}_{i}.png")
        truth.append(rec)
    (out / "truth.json").write_text(json.dumps(truth, indent=1, ensure_ascii=False))
    (out / "SOURCE.txt").write_text(f"{TERN} @ {TERN_REV}\nLicence: CC0-1.0. Fabricated documents. Money is converted to major units; null means not printed.\n")
    print("tern: english-bill deals", len(english), "| with two deliveries", len(two), "| documents", len(truth), "| pages", sum(len(x["images"]) for x in truth))

def cord(data):
    import pyarrow.parquet as pq
    from PIL import Image
    dl = data / "downloads" / "cord"
    pf = curl(CORD, CORD_REV, CORD_FILE, dl / "test.parquet")
    changes = curl(CORD, CORD_REV, "CHANGES.json", dl / "CHANGES.json")
    readme = curl(CORD, CORD_REV, "README.md", dl / "README.md")
    table = pq.read_table(pf)
    assert table.num_rows == 100
    r = random.Random(SEED)
    rows = sorted(r.sample(range(100), 50))
    out = data / "ready" / "cord"; shutil.rmtree(out, ignore_errors=True)
    (out / "img").mkdir(parents=True)
    truth, names = [], set()
    images = table.column("image"); gts = table.column("ground_truth")
    for i in rows:
        blob = images[i].as_py()["bytes"]
        im = Image.open(io.BytesIO(blob))
        ext = {"PNG": "png", "JPEG": "jpg"}[im.format]
        while (name := "%010x" % r.getrandbits(40)) in names: pass
        names.add(name)
        # re-encode pixels only, so no file metadata travels with the picture
        clean = Image.new("RGB", im.size); clean.paste(im.convert("RGB"))
        clean.save(out / "img" / f"{name}.png")
        truth.append(dict(name=name, image=f"img/{name}.png", source_row=i, size=im.size, truth=json.loads(gts[i].as_py())["gt_parse"]))
    (out / "truth.json").write_text(json.dumps(truth, indent=1, ensure_ascii=False))
    shutil.copyfile(changes, out / "CHANGES.json"); shutil.copyfile(readme, out / "ATTRIBUTION.md")
    print("cord: receipts", len(truth), "of", table.num_rows)

if __name__ == "__main__":
    data = pathlib.Path(sys.argv[1]).resolve()
    tern(data); cord(data)
