"""usage: draw_wrong.py OUT.jpg CATEGORY [n] [nobox] — SET 3 images of n cases of a category, truth boxes drawn
(green found, red unreadable, orange ambiguous). Writes outside the test folders."""
import json, pathlib, sys
from PIL import Image, ImageDraw, ImageFont
root = pathlib.Path(__file__).resolve().parents[2] / "data_wrong"
cat, n = sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3
boxes = "nobox" not in sys.argv
T = [json.loads(p.read_text()) for p in sorted(root.glob("test/truth/*.json"))]
T = [t for t in T if t["category"] == cat][:n]
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
rows = []
for t in T:
    ims = []
    for f in t["images"]:
        im = Image.open(root / "test" / f).convert("RGB"); d = ImageDraw.Draw(im)
        if boxes:
            for v in t["needed"]:
                if v["image"] == f:
                    d.rectangle(v["box"], outline=dict(found=(0, 160, 0), unreadable=(230, 0, 0), ambiguous=(240, 140, 0)).get(v["status"], (0, 0, 255)), width=2)
        im.thumbnail((700, 990)); ims.append(im)
    w = sum(i.width + 10 for i in ims); h = max(i.height for i in ims) + 40
    row = Image.new("RGB", (w, h), (200, 30, 200)); d = ImageDraw.Draw(row)
    d.text((5, 5), f"{t['case']} {t['category']} {t['variant']} -> {t['verdict']}", fill="white", font=font)
    x = 0
    for i in ims: row.paste(i, (x, 40)); x += i.width + 10
    rows.append(row)
s = Image.new("RGB", (max(r.width for r in rows), sum(r.height + 12 for r in rows)), "black"); y = 0
for r in rows: s.paste(r, (0, y)); y += r.height + 12
s.save(sys.argv[1], quality=82)
