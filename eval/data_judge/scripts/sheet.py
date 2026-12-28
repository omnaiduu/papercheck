import sys,pathlib
from PIL import Image,ImageDraw,ImageOps
out=sys.argv[1]; files=sys.argv[2:]; W,H=360,300; cols=5
im=Image.new("RGB",(W*cols,H*((len(files)+cols-1)//cols)),"white"); d=ImageDraw.Draw(im)
for i,f in enumerate(files):
    a=ImageOps.exif_transpose(Image.open(f)).convert("RGB"); a.thumbnail((W,H-18))
    x,y=(i%cols)*W,(i//cols)*H; im.paste(a,(x,y+18)); d.text((x+4,y+4),pathlib.Path(f).name,fill="black")
im.save(out,quality=85)
