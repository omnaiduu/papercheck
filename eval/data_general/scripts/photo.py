"""Clean PNG (150 dpi) and a simulated phone photo at difficulty 1-3. Seeded per job seed.
Level 1 is the bill set's own photo(); 2 and 3 add tilt, rotation, blur, low light and noise. usage: photo.py DIR"""
import json, pathlib, random, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageFilter
sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "data" / "scripts"))
from photo import coeffs, photo as level1            # noqa: E402  (the bill set's file of the same name)

def harder(png, out, seed, level):
    r = random.Random(seed); ng = np.random.default_rng(r.getrandbits(32))
    im = Image.open(png).convert("RGB"); w, h = im.size
    a = np.asarray(im, np.float32) * np.array([r.uniform(.94, 1), r.uniform(.92, .98), r.uniform(.84, .95)], np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = yy - (h * r.uniform(.25, .75) + (xx - w / 2) * r.uniform(-.08, .08))
    a *= (1 - .08 * np.exp(-np.abs(d) / 70) * (d > 0) - .09 * np.exp(-(d / 2.2) ** 2))[..., None]
    paper = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    W, H = int(w * 1.22), int(h * 1.18); mx, my = (W - w) / 2, (H - h) / 2
    k = {2: .035, 3: .06}[level]
    j = lambda s: r.uniform(-s, s)
    quad = [[mx + j(w * k), my + j(h * k * .6)], [mx + w + j(w * k), my + j(h * k * .6)], [mx + w + j(w * k), my + h + j(h * k * .6)], [mx + j(w * k), my + h + j(h * k * .6)]]
    ang = np.radians(r.choice([-1, 1]) * r.uniform(*{2: (1.0, 2.5), 3: (2.5, 4.5)}[level]))
    cx, cy = W / 2, H / 2
    quad = [(cx + (x - cx) * np.cos(ang) - (y - cy) * np.sin(ang), cy + (x - cx) * np.sin(ang) + (y - cy) * np.cos(ang)) for x, y in quad]
    xs, ys = [p[0] for p in quad], [p[1] for p in quad]
    # keep the whole page inside the frame
    sc = min(1, (W - 8) / (max(xs) - min(xs)), (H - 8) / (max(ys) - min(ys)))
    ox, oy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    quad = [(cx + (x - ox) * sc, cy + (y - oy) * sc) for x, y in quad]
    c = coeffs(quad, [(0, 0), (w, 0), (w, h), (0, h)])
    warped = paper.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    mask = Image.new("L", (w, h), 255).transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    desk = np.array(r.choice([(92, 72, 55), (60, 62, 66), (128, 112, 90), (45, 52, 48)]), np.float32)
    bg = desk + ng.normal(0, 5, (H, W, 1)).astype(np.float32)
    canvas = Image.composite(warped, Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)), mask)
    a = np.asarray(canvas, np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    t = r.uniform(0, 2 * np.pi)
    light = 1 + ((xx / W - .5) * np.cos(t) + (yy / H - .5) * np.sin(t)) * r.uniform(.22, .38)
    dim = {2: r.uniform(.74, .86), 3: r.uniform(.56, .70)}[level]
    a = a * light[..., None] * dim
    blur = {2: r.uniform(.95, 1.25), 3: r.uniform(1.15, 1.45)}[level]
    canvas = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur))
    a = np.asarray(canvas, np.float32) + ng.normal(0, {2: 4.5, 3: 6.0}[level], (H, W, 1)).astype(np.float32) + ng.normal(0, 1.5, (H, W, 3)).astype(np.float32)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(out, "JPEG", quality=r.randint(52, 68))

def one(args):
    base, j = args
    d = base / j["split"]
    png = d / "png" / f"{j['name']}.png"
    subprocess.run(["pdftoppm", "-png", "-r", "150", "-singlefile", str(d / "pdf" / f"{j['name']}.pdf"), str(png.with_suffix(""))], check=True)
    out = d / "photo" / f"{j['name']}.jpg"
    if j["difficulty"] == 1: level1(png, out, j["seed"])
    else: harder(png, out, j["seed"], j["difficulty"])

def main(base):
    base = pathlib.Path(base).resolve()
    jobs = json.loads((base / "build" / "jobs.json").read_text())
    for s in {j["split"] for j in jobs}:
        for d in ("png", "photo"): (base / s / d).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor() as ex: list(ex.map(one, [(base, j) for j in jobs], chunksize=4))
    print("png+photo", len(jobs))

if __name__ == "__main__":
    main(sys.argv[1])
