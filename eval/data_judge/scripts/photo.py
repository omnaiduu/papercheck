# copied from data/scripts/photo.py (simulated phone photo), loop changed for multi-page items
"""Clean PNG from each PDF (pdftoppm) and a simulated phone photo. Seeded per file name.
usage: photo.py DATA_DIR"""
import io, json, pathlib, random, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageFilter

def coeffs(dst, src):
    """PIL wants the map output->input."""
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u*x, -u*y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v*x, -v*y]); b.append(v)
    return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()

def photo(png, out, seed):
    r = random.Random(seed); ng = np.random.default_rng(r.getrandbits(32))
    im = Image.open(png).convert("RGB"); w, h = im.size
    a = np.asarray(im, np.float32)
    tint = np.array([r.uniform(.95, 1.0), r.uniform(.94, .99), r.uniform(.88, .97)], np.float32)
    a = a * tint
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # one or two creases: a shading step with a thin ridge along a near-straight line
    for _ in range(r.choice([1, 1, 2])):
        if r.random() < 0.6: d = yy - (h * r.uniform(.25, .75) + (xx - w / 2) * r.uniform(-.06, .06))
        else: d = xx - (w * r.uniform(.3, .7) + (yy - h / 2) * r.uniform(-.06, .06))
        k = r.uniform(.05, .10)
        shade = 1 - k * np.exp(-np.abs(d) / 70) * (d > 0) + k * .5 * np.exp(-np.abs(d) / 50) * (d < 0) - .10 * np.exp(-(d / 2.2) ** 2)
        a *= shade[..., None]
    paper = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    # perspective onto a desk
    W, H = int(w * 1.10), int(h * 1.10); mx, my = (W - w) / 2, (H - h) / 2
    j = lambda s: r.uniform(-s, s)
    quad = [(mx + j(mx*.8), my + j(my*.8)), (mx + w + j(mx*.8), my + j(my*.8)), (mx + w + j(mx*.8), my + h + j(my*.8)), (mx + j(mx*.8), my + h + j(my*.8))]
    c = coeffs(quad, [(0, 0), (w, 0), (w, h), (0, h)])
    warped = paper.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    mask = Image.new("L", (w, h), 255).transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    desk = np.array(r.choice([(92, 72, 55), (60, 62, 66), (128, 112, 90), (45, 52, 48), (150, 146, 138)]), np.float32)
    bg = desk + ng.normal(0, 5, (H, W, 1)).astype(np.float32) + ng.normal(0, 1, (H // 8 + 1, W // 8 + 1)).repeat(8, 0).repeat(8, 1)[:H, :W, None] * 4
    canvas = Image.composite(warped, Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)), mask)
    # uneven light
    a = np.asarray(canvas, np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    ang = r.uniform(0, 2 * np.pi)
    g = ((xx / W - .5) * np.cos(ang) + (yy / H - .5) * np.sin(ang))
    light = 1 + g * r.uniform(.18, .34)
    cx, cy = r.uniform(.2, .8) * W, r.uniform(.2, .8) * H
    light *= 1 - r.uniform(.10, .22) * (((xx - cx) / W) ** 2 + ((yy - cy) / H) ** 2)
    a *= light[..., None] * r.uniform(.90, 1.0)
    canvas = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r.uniform(.6, 1.15)))
    a = np.asarray(canvas, np.float32) + ng.normal(0, r.uniform(3.0, 6.5), (H, W, 1)).astype(np.float32) + ng.normal(0, 1.5, (H, W, 3)).astype(np.float32)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(out, "JPEG", quality=r.randint(48, 70))

def one(args):
    data, j = args
    base = data / j["split"]
    stem = base / "png" / j["name"]
    subprocess.run(["pdftoppm", "-png", "-r", "150", str(base / "pdf" / f"{j['name']}.pdf"), str(stem)], check=True)
    for p in range(1, j["pages"] + 1):
        png = base / "png" / f"{j['name']}-{p}.png"
        photo(png, base / "photo" / f"{j['name']}-{p}.jpg", png.stem)

def main(data):
    data = pathlib.Path(data).resolve()
    jobs = json.loads((data / "build" / "jobs.json").read_text())
    for s in ("set_a", "set_b"):
        for d in ("png", "photo"): (data / s / d).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor() as ex:
        list(ex.map(one, [(data, j) for j in jobs]))
    print("png+photo pages", sum(j["pages"] for j in jobs))

if __name__ == "__main__":
    main(sys.argv[1])
