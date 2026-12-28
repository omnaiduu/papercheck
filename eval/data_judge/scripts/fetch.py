"""Download exactly the VisA pictures the scenarios use (pinned mirror commit), record label and sha256.
usage: fetch.py DATA_DIR"""
import csv, hashlib, json, pathlib, re, sys, urllib.request
B = "https://huggingface.co/datasets/imaadd05/visa-anomaly-detection/resolve/912ae1aa35ac0791e64524a42342850af1605363/"
def main(d):
    d = pathlib.Path(d); out = d / "downloads" / "visa_sel"; out.mkdir(parents=True, exist_ok=True)
    keys = sorted({m for f in (d / "scripts").glob("sc_*.py") for m in re.findall(r"visa:([a-z_]+):([AN]\d+)", f.read_text())})
    lic = out / "LICENSE-DATASET"
    if not lic.exists(): urllib.request.urlretrieve(B + "LICENSE-DATASET", lic)
    csvs, rec = {}, {}
    for obj, n in keys:
        if obj not in csvs:
            p = out / f"{obj}.csv"
            if not p.exists(): urllib.request.urlretrieve(B + f"{obj}/image_anno.csv", p)
            csvs[obj] = list(csv.DictReader(p.open()))
        folder = "Anomaly" if n[0] == "A" else "Normal"
        row = [r for r in csvs[obj] if f"/{folder}/" in r["image"] and pathlib.Path(r["image"]).stem.lstrip("0") == n[1:].lstrip("0")]
        assert len(row) == 1, (obj, n, row)
        f = out / f"{obj}_{n}.jpg"
        if not f.exists(): urllib.request.urlretrieve(B + row[0]["image"], f)
        rec[f"visa:{obj}:{n}"] = dict(file=f"downloads/visa_sel/{f.name}", source_path=row[0]["image"], dataset_label=row[0]["label"],
                                      sha256=hashlib.sha256(f.read_bytes()).hexdigest(), licence="CC BY 4.0", source=B + row[0]["image"])
    (d / "images.json").write_text(json.dumps(rec, indent=1))
    print("pictures", len(rec))
if __name__ == "__main__": main(sys.argv[1])
