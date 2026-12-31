# python3 -I sheet.py OUT.png COLS WIDTH frame.png...
import sys
from PIL import Image, ImageDraw
out, cols, w, *files = sys.argv[1:]
cols, w = int(cols), int(w)
h = w * 9 // 16
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * (w + 6), rows * (h + 24)), "#666")
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x, y = i % cols * (w + 6), i // cols * (h + 24)
    sheet.paste(Image.open(f).convert("RGB").resize((w, h), Image.LANCZOS), (x, y + 20))
    d.text((x + 4, y + 4), f.split("/")[-1], fill="#fff")
sheet.save(out)
