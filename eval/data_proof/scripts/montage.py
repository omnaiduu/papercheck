"""usage: montage.py OUT.jpg IMG... [--cols N] — contact sheet for looking at pages."""
import sys
from PIL import Image
a = sys.argv[2:]; cols = 5
if "--cols" in a: k = a.index("--cols"); cols = int(a[k + 1]); del a[k:k + 2]
ims = [Image.open(x).convert("RGB") for x in a]
for i in ims: i.thumbnail((620, 877))
rows = (len(ims) + cols - 1) // cols
s = Image.new("RGB", (cols * 630, rows * 887), (200, 30, 200))
for k, i in enumerate(ims): s.paste(i, ((k % cols) * 630, (k // cols) * 887))
s.save(sys.argv[1], quality=85)
