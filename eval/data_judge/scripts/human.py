"""Offline page: 30 judgment test items weighted to hard ones, no truth inside.  usage: human.py DATA_DIR"""
import base64, io, json, pathlib, random, sys
from PIL import Image, ImageChops
data = pathlib.Path(sys.argv[1]).resolve()
T = [json.loads(p.read_text()) for p in sorted((data / "truth" / "set_b").glob("J*.json"))]
Q = {q["id"]: q for q in json.loads((data / "questions" / "set_b.json").read_text())}
r = random.Random(30); r.shuffle(T)
pick, used = [], set()
for level, n in (("hard", 14), ("unsure", 10), ("clear", 6)):      # one item per scenario, spread over groups
    for _ in range(n):
        groups = [t["group"] for t in pick]
        c = min((t for t in T if t["difficulty"] == level and t["scenario"] not in used), key=lambda t: groups.count(t["group"]))
        pick.append(c); used.add(c["scenario"])
r.shuffle(pick)

def uri(path):
    im = Image.open(data / path).convert("RGB")
    box = ImageChops.difference(im, Image.new("RGB", im.size, "white")).getbbox()
    im = im.crop((0, 0, im.width, min(im.height, box[3] + 50))); im.thumbnail((900, 1300))
    b = io.BytesIO(); im.save(b, "JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()

items = [dict(id=t["id"], q=t["question"].split("\nAnswer yes, no or not sure")[0], pages=[uri(p) for p in Q[t["id"]]["png"]]) for t in pick]
page = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>30 questions</title><style>body{font:16px/1.5 sans-serif;max-width:940px;margin:auto;padding:16px}img{max-width:100%;border:1px solid #999;margin:4px 0;display:block}
article{border-top:3px solid #333;padding:14px 0 24px}label{margin-right:24px;font-size:18px}#bar{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #999}</style></head><body>
<h1>30 questions, about 15 minutes</h1><p>Read the papers, then answer. Choose <b>not sure</b> when the papers do not hold enough to decide. Do not look anything up.</p>
<div id="bar"><span id="n">0</span> / 30 answered <button id="dl">Download my answers</button></div><main></main>
<script>const ITEMS=__ITEMS__;const A={};try{Object.assign(A,JSON.parse(localStorage.getItem('judge30')||'{}'))}catch(e){}
const main=document.querySelector('main'),count=()=>document.getElementById('n').textContent=Object.keys(A).length;
ITEMS.forEach((it,i)=>{const d=document.createElement('article');const h=document.createElement('p');h.innerHTML='<b>'+(i+1)+'.</b> ';h.append(it.q);d.append(h);
it.pages.forEach(s=>{const m=new Image();m.src=s;d.append(m)});['yes','no','not sure'].forEach(v=>{const l=document.createElement('label'),x=document.createElement('input');
x.type='radio';x.name=it.id;x.checked=A[it.id]===v;x.onchange=()=>{A[it.id]=v;count();try{localStorage.setItem('judge30',JSON.stringify(A))}catch(e){}};l.append(x,' '+v);d.append(l)});main.append(d)});count();
document.getElementById('dl').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({answers:ITEMS.map(i=>({id:i.id,answer:A[i.id]||null}))},null,1)],{type:'application/json'}));a.download='my_answers.json';a.click()};</script></body></html>"""
(data / "human.html").write_text(page.replace("__ITEMS__", json.dumps(items).replace("</", "<\\/")))
print("human page items", len(items), {k: sum(t["difficulty"] == k for t in pick) for k in ("unsure", "hard", "clear")})
