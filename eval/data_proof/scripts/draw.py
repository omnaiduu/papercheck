"""usage: draw.py OUT_DIR N [seed] — draws truth boxes (green) and decoys (red) on N random SET 1 images, outside the test folders."""
import json, pathlib, random, sys
from PIL import Image, ImageDraw, ImageFont
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
files = sorted(root.glob("*/truth/*.json"))
for f in random.Random(sys.argv[3] if len(sys.argv) > 3 else 1).sample(files, int(sys.argv[2])):
    t = json.loads(f.read_text())
    im = Image.open(f.parent.parent / t["image"]).convert("RGB"); d = ImageDraw.Draw(im)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
    lines = []
    for q in t["questions"]:
        for b in q["boxes"]:
            d.rectangle(b, outline=(0, 160, 0), width=2); d.text((b[2] + 2, b[1] - 4), q["qid"], fill=(0, 120, 0), font=font)
        for b in q["decoy_boxes"]: d.rectangle(b, outline=(220, 0, 0), width=1)
        lines.append(f"{q['qid']} {q['ask']} -> {q['value']}")
    W = im.width
    sheet = Image.new("RGB", (W, im.height + 24 * len(lines) + 10), "white"); sheet.paste(im, (0, 0))
    d = ImageDraw.Draw(sheet)
    for i, l in enumerate(lines): d.text((10, im.height + 6 + 24 * i), l, fill="black", font=font)
    sheet.save(out / f"{t['version']}_{t['design']}_{t['case']}.jpg", quality=80)
    print(out / f"{t['version']}_{t['design']}_{t['case']}.jpg")
