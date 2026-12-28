"""Scenarios -> page HTML, model-safe question files and truth. Deterministic.  usage: gen.py DATA_DIR"""
import base64, hashlib, html, io, json, pathlib, random, re, shutil, sys
from PIL import Image
import sc_test, sc_practice, sc_route, sc_class, sc_flow

SEED = 20261228
HERE = pathlib.Path(__file__).parent
FONT = base64.b64encode((HERE / "assets" / "caveat.woff2").read_bytes()).decode()
STYLES = [  # 0-3 test, 4-5 practice
 ("'Liberation Sans'", "#173f6b", "border-bottom:3px solid #173f6b"), ("'Liberation Serif'", "#111", "border-bottom:4px double #000"),
 ("'DejaVu Sans'", "#23343d", "background:#e6ecef;padding:10px 14px"), ("'DejaVu Serif'", "#3a2a1a", "border:1.5px solid #555;border-radius:8px;padding:10px 14px"),
 ("'Liberation Sans'", "#1d5c45", "border-left:9px solid #1d5c45;padding-left:12px"), ("'DejaVu Serif'", "#5a1f2b", "border-bottom:2px dashed #5a1f2b"),
]
ASK = "\nAnswer yes, no or not sure, with a short reason and the evidence from the papers you relied on."
e = html.escape

def rich(s):
    def over(m):
        old, new = m.group(1), m.group(2)
        k = next(i for i in range(len(old)) if old[i] != new[i])
        return f'<span>{old[:k]}<span style="position:relative">{old[k]}<span class="hand ov">{new[k]}</span></span>{old[k+1:]}</span>'
    s = e(s, quote=False)
    s = re.sub(r"\{over:(\w+)\|(\w+)\}", over, s)
    return re.sub(r"\{strike:(\w+)\|(\w+)\}", r'<s>\1</s> <span class="hand">\2</span>', s)

def photo_uri(data, key):
    obj, n = key.split(":")[1:]
    im = Image.open(data / "downloads" / "visa_sel" / f"{obj}_{n}.jpg").convert("RGB")
    im.thumbnail((1100, 800))
    b = io.BytesIO(); im.save(b, "JPEG", quality=90)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()

def page_html(data, src):
    out, rows = [], []
    def flush():
        if rows:
            out.append("<table>" + "".join("<tr>" + "".join(f"<{'th' if i == 0 else 'td'}>{rich(c)}</{'th' if i == 0 else 'td'}>" for c in r) + "</tr>" for i, r in enumerate(rows)) + "</table>")
            rows.clear()
    for line in src.split("\n"):
        line = line.strip()
        if line.startswith("|"): rows.append([c.strip() for c in re.split(r"\|(?![^{}]*\})", line.strip("|"))]); continue
        flush()
        if not line: continue
        if line.startswith("@ "):
            a, _, b = line[2:].partition(" · ")
            out.append(f'<header><h1>{rich(a)}</h1>' + (f"<h2>{rich(b)}</h2>" if b else "") + "</header>")
        elif line.startswith("~ "): out.append(f'<p class="hand">{rich(line[2:])}</p>')
        elif line.startswith("!photo "): out.append(f'<figure><img src="{photo_uri(data, line[7:])}"></figure>')
        else: out.append(f"<p>{rich(line)}</p>")
    flush()
    return '<section>' + "".join(out) + "</section>"

def document(data, pages, style):
    font, col, head = STYLES[style]
    css = f"""@font-face{{font-family:Hand;src:url(data:font/woff2;base64,{FONT}) format('woff2')}}
@page{{size:794px 1123px;margin:0}}*{{box-sizing:border-box;margin:0;padding:0;font-variant-ligatures:none;hyphens:none}}
body{{font-family:{font};font-size:18px;line-height:1.5;color:#151515;background:#fff}}
section{{width:794px;height:1122px;overflow:hidden;padding:44px 46px;page-break-after:always}}
header{{{head};margin-bottom:22px}}h1{{font-size:24px;color:{col}}}h2{{font-size:19px;color:{col};font-weight:normal}}
p{{margin:0 0 12px}}table{{border-collapse:collapse;width:100%;margin:8px 0 16px}}th,td{{border:1px solid #666;padding:7px 9px;text-align:left;vertical-align:top}}
.hand{{font-family:Hand;color:#1b2f8a;font-size:30px;line-height:1.15}}.ov{{position:absolute;left:-3px;top:-13px;font-size:40px}}
s{{text-decoration-thickness:2px}}figure{{margin-top:8px}}img{{max-width:100%;max-height:620px;border:1px solid #999}}"""
    return f'<!doctype html><html><head><meta charset="utf-8"><title>Document</title><style>{css}</style></head><body>' + "".join(page_html(data, p) for p in pages) + "</body></html>"

def plain(s):
    """what a page line prints, as the pieces a checker can look for"""
    s = re.sub(r"\{over:(\w+)\|(\w+)\}", lambda m: m.group(1) + " " + "".join(b for a, b in zip(m.group(1), m.group(2)) if a != b), s)
    return re.sub(r"\{strike:(\w+)\|(\w+)\}", r"\1 \2", s)

# ---------------- judgment
def judgment(split, scen):
    for i, s in enumerate(scen):
        for name, v in s["v"].items():
            x = v["x"]
            pages = [p.replace("<<x>>", x) for p in s["pages"]]
            facts = []
            for page, quote in s["facts"]:
                if quote == "PHOTO":
                    key = re.search(r"!photo (\S+)", pages[page - 1]).group(1)
                    facts.append(dict(page=page, photo=key)); continue
                q = quote.replace("<<x>>", x)
                if q.startswith("visa:"): continue
                for part in plain(q).split("\n"):
                    for cell in part.strip("| ").split("|"):
                        cell = cell.strip().lstrip("~ ").strip()
                        if cell: facts.append(dict(page=page, quote=cell.split()[0] if re.search(r"\{(over|strike):", quote.replace("<<x>>", x)) else cell))
            ans = {"yes": "yes", "no": "no", "notsure": "not sure"}[name]
            yield dict(kind="judgment", group=s["group"], scenario=f"{split}-{s['group']}-{i:02d}", variant=name,
                       difficulty="unsure" if name == "notsure" else s["level"], question=s["q"] + ASK, pages=pages,
                       answer=ans, facts=facts, slot=plain(x), reason=v["why"], disagreement=s["dis"])

# ---------------- routing
def routing(split, rules):
    for i, r in enumerate(rules):
        q = ("A document checker splits each rule into parts that fixed operations (code) can decide and parts that a vision model must judge. "
             "For this rule, say: code, model or mixed, then list the code part and write the model question.\nRule: " + r["rule"])
        yield dict(kind="routing", group="routing", scenario=f"{split}-routing-{i:02d}", variant=r["route"],
                   difficulty="hard" if r["route"] == "mixed" else "clear", question=q, rule=r["rule"], pages=[],
                   answer=r["route"], code_part=r["code"], model_part=r["model"],
                   reason={"code": "Every condition is a comparison, sum, date difference or presence test on printed values.",
                           "model": "The condition turns on what words or a picture mean; no fixed operation settles it.",
                           "mixed": "One condition is fixed arithmetic or comparison; another turns on meaning."}[r["route"]],
                   disagreement="A rule agent could ask the model for more than needed (for example to read a date); the split asks the model only for meaning.")

# ---------------- classification
def classification(split, lists):
    for i, l in enumerate(lists):
        q = ("Which one class does this paper belong to?\nClasses:\n" + "".join(f"- {n}: {d}\n" for n, d in l["classes"].items()) +
             'Answer with exactly one class name, "none of these" if no definition fits, or "not sure" if the paper fits two or more definitions '
             "or does not say enough to choose. Give a short reason and the evidence.")
        for j, (ans, level, head, text, why) in enumerate(l["papers"]):
            others = [n for n in l["classes"] if n != ans and re.search(r"\b" + re.escape(n.split()[-1].rstrip("s")), text.lower())]
            yield dict(kind="classification", group="classification", scenario=f"{split}-class-{i:02d}", variant=f"p{j}",
                       difficulty="unsure" if ans == "not sure" else level, question=q, pages=[f"@ {head}\n{text}"], answer=ans,
                       classes=l["classes"], facts=[dict(page=1, quote=text)], reason=why, names_wrong_class=others,
                       name_on_paper=ans.lower() in (head + " " + text).lower(),
                       disagreement="A reader could pick one of the two classes on instinct." if ans == "not sure" else "A reader who matches words instead of definitions would choose differently.")

# ---------------- mixed rules
EXPECT = {"S1": dict(base=1, clas=None, number=2, order=None, unsure="person"), "S2": dict(base=1, clas=2, number=2, order=None, unsure="person"),
          "S3": dict(base=1, clas=2, number=2, order=None, unsure="person"), "S4": dict(base=1, clas=None, number=2, order=None, unsure="person"),
          "S5": dict(base=1, clas=2, number=None, order=2, unsure="person")}

def split_total(r, total, n):
    cuts = sorted(r.sample(range(1, total), n - 1))
    return [b - a for a, b in zip([0] + cuts, cuts + [total])]

def flow_case(t, key, variant):
    r = random.Random(f"{SEED}-{key}")
    a, b = list(t["classes"])
    N, unit, st = t["N"], t["unit"], t["struct"]
    refs = [f"{t['org'][0]}{c}-{r.randrange(1000, 9999)}" for c in "KLMN"]
    nrows = min(4, max(2, N // 3))
    def sheet(ref, which, total, rows):
        title, body = t[which]
        return dict(ref=ref, klass={"A": a, "B": b, "AB": "not sure"}[which], judgment="no", rows=rows, total=total,
                    page=f"@ {t['org']} · {title}\nRef: {ref}\n{body}\n| Item | {unit} |\n" + "".join(f"| {nm} | {v} |\n" for nm, v in rows))
    def rows_for(total, bump=0):
        v = split_total(r, total, nrows); v[-1] += bump
        return [list(x) for x in zip(t["names"], v)]
    def timesheet(ref, total, rows, label):
        return dict(ref=ref, klass="none of these", judgment="no", rows=rows, total=total,
                    page=f"@ {t['org']} · {label}\nRef: {ref}\n| Item | {unit} |\n" + "".join(f"| {nm} | {v} |\n" for nm, v in rows))
    def note(ref, idx):
        return dict(ref=ref, klass="none of these", judgment=["yes", "no", "not sure"][idx], rows=[], total=0,
                    page=f"@ {t['org']} · Inspector's note\nRef: {ref}\n~ {t['J'][idx]}" if st == "S4" else f"@ {t['org']} · Note on handover\nRef: {ref}\n~ {t['J'][idx]}")
    which = "AB" if variant == "unsure" else ("B" if variant == "clas" else "A")
    num = 1 if variant == "number" else 0
    u = unit
    S = lambda i: {"op": "sum", "doc": i, "field": u}
    C = lambda i, c: {"op": "class_is", "doc": i, "class": c}
    J = lambda i: {"op": "model_yes", "doc": i, "question": t["jq"]}
    AND = lambda *x: {"op": "and", "args": list(x)}
    CMP = lambda op, x, y: {"op": op, "a": x, "b": y}
    ADD = lambda *x: {"op": "add", "args": list(x)}
    ref = lambda i: {"ref_of_doc": i}
    email = lambda subject, **f: {"type": "email", "to": t["email"], "subject": subject, "fields": f}
    hook = lambda **f: {"type": "webhook", "url": "https://hooks.example.com/" + t["hook"], "payload": f}
    defs = f'Classes: "{a}" means {t["classes"][a]}; "{b}" means {t["classes"][b]}.\n'
    if st == "S1":
        m = max(2, N - r.randrange(2, max(3, N // 3)))
        d1 = sheet(refs[0], which, N + num, rows_for(N, num)); d2 = sheet(refs[1], "B", m, rows_for(m))
        docs = [d2, d1] if variant == "order" else [d1, d2]
        rules = [dict(when=AND(C(1, a), CMP("eq", S(1), N), C(2, b)), do=email("Sheet matched", reference=ref(1), total=S(1))),
                 dict(when=CMP("gt", S(1), N), do=hook(reference=ref(1), total=S(1)))]
        text = (f'If the first document is "{a}" and its {u} add up to exactly {N}, and the second document is "{b}", email {t["email"]} '
                f'with subject "Sheet matched", giving the first document\'s reference and its total {u}. Otherwise, if the first document\'s {u} add up '
                f'to more than {N}, call the webhook https://hooks.example.com/{t["hook"]} with the first document\'s reference and total. Otherwise do nothing.')
    elif st == "S2":
        x = int(N * 0.6); y = N + 1 - x
        d1 = sheet(refs[0], which, x, rows_for(x)); d2 = sheet(refs[1], "B", y - num, rows_for(y, -num))
        docs = [d2, d1] if variant == "order" else [d1, d2]
        both = ADD(S(1), S(2))
        rules = [dict(when=AND(C(1, a), CMP("gt", both, N)), do=hook(first_reference=ref(1), combined_total=both)),
                 dict(when=C(2, b), do=email("Second paper received", reference=ref(2), total=S(2)))]
        text = (f'Rule 1: if the first document is "{a}" and the {u} of the first and second documents together come to more than {N}, call the webhook '
                f'https://hooks.example.com/{t["hook"]} with the first document\'s reference and the combined total. Rule 2: if the second document is "{b}", '
                f'email {t["email"]} with subject "Second paper received", giving the second document\'s reference and total. If both rules apply, only rule 1 fires. '
                f'If neither applies, do nothing.')
    elif st == "S3":
        d1 = sheet(refs[0], which, N - num, rows_for(N, -num)); d2 = note(refs[1], 2 if variant == "unsure" else 0)
        if variant == "unsure": d1 = sheet(refs[0], "A", N, d1["rows"])
        docs = [d2, d1] if variant == "order" else [d1, d2]
        rules = [dict(when=AND(C(1, a), J(2), CMP("ge", S(1), N)), do=email("Large list with a problem", list_reference=ref(1), note_reference=ref(2), total=S(1))),
                 dict(when=J(2), do=hook(note_reference=ref(2)))]
        text = (f'Rule 1: if the first document is "{a}", its {u} add up to at least {N}, and the answer to "{t["jq"]}" is yes for the second document, '
                f'email {t["email"]} with subject "Large list with a problem", giving the first document\'s reference, the second document\'s reference and the total. '
                f'Rule 2: otherwise, if the answer to that question is yes for the second document, call the webhook https://hooks.example.com/{t["hook"]} '
                f'with the second document\'s reference. Rule 1 has priority. Otherwise do nothing.')
    elif st == "S4":
        x = N // 2; y = N - x
        d1 = sheet(refs[0], "B" if variant == "clas" else "A", 0, []); d1["page"] = d1["page"].split(f"| Item | {u} |")[0]
        d2 = timesheet(refs[1], x, rows_for(x), "Time record 1"); d3 = timesheet(refs[2], y + num, rows_for(y, num), "Time record 2")
        d4 = note(refs[3], 2 if variant == "unsure" else 0)
        docs = [d4, d2, d3, d1] if variant == "order" else [d1, d2, d3, d4]
        tot = ADD(S(2), S(3))
        rules = [dict(when=AND(C(1, a), CMP("le", tot, N), J(4)), do=hook(job_reference=ref(1), total=tot)),
                 dict(when=CMP("gt", tot, N), do=email("Time over limit", job_reference=ref(1), total=tot))]
        text = (f'The papers are, in order: a job cover, two time records, an inspector\'s note. Rule 1: if the first document is "{a}", the {u} on the second and '
                f'third documents together are {N} or less, and the answer to "{t["jq"]}" is yes for the fourth document, call the webhook '
                f'https://hooks.example.com/{t["hook"]} with the first document\'s reference and the total. Rule 2: if those {u} are more than {N}, email {t["email"]} '
                f'with subject "Time over limit", giving the first document\'s reference and the total. Rule 1 has priority. Otherwise do nothing.')
    else:
        which = {"base": "A", "clas": "B", "number": "A", "order": "B", "unsure": "AB"}[variant]
        total = N if variant in ("number", "order") else N + 1
        d1 = sheet(refs[0], which, total, rows_for(N, total - N))
        docs = [d1]
        rules = [dict(when=AND(C(1, a), CMP("gt", S(1), N)), do=hook(reference=ref(1), total=S(1))),
                 dict(when=C(1, b), do=email("Paper logged", reference=ref(1), total=S(1)))]
        text = (f'If the document is "{a}" and its {u} add up to more than {N}, call the webhook https://hooks.example.com/{t["hook"]} with its reference and total. '
                f'If it is "{b}", whatever the total, email {t["email"]} with subject "Paper logged", giving its reference and total. Otherwise do nothing.')
    q = (defs + "Rule: " + text + "\nDecide which action fires, with the exact target and message values. "
         'If a part that the decision needs cannot be settled from the papers, answer "not sure, send to a person". Nothing is to be sent; only say what would be.')
    exp = EXPECT[st][variant]
    def val(x):
        if isinstance(x, int): return x
        if "ref_of_doc" in x: return docs[x["ref_of_doc"] - 1]["ref"]
        if x["op"] == "sum": return docs[x["doc"] - 1]["total"]
        return sum(val(y) for y in x["args"])
    if exp == "person": outcome, action = "not sure, send to a person", None
    elif exp is None: outcome, action = "no action", {"type": "none"}
    else:
        do = rules[exp - 1]["do"]; k = "fields" if do["type"] == "email" else "payload"
        outcome, action = do["type"], {**do, k: {n: val(v) for n, v in do[k].items()}}
    return dict(question=q, pages=[d["page"] for d in docs], answer=outcome, action=action, fired_rule=exp if isinstance(exp, int) else None,
                formula=dict(order_matters=True, classes=t["classes"], rules=rules, else_="none", unknown="not sure, send to a person"),
                papers=[dict(position=i + 1, ref=d["ref"], klass=d["klass"], judgment=d["judgment"], judgment_question=t.get("jq"),
                             rows=d["rows"], total=d["total"]) for i, d in enumerate(docs)],
                facts=[dict(page=i + 1, quote=d["ref"]) for i, d in enumerate(docs)])

def flow(split, temps):
    why = dict(base="All conditions of rule 1 hold.", clas="Only the class of one paper differs from the base case.",
               number="Only one number differs from the base case.", order="Only the order of the papers differs (one-paper rules: class and number differ).",
               unsure="A class or judgment the decision needs cannot be settled from the papers.")
    for i, t in enumerate(temps):
        for v in ("base", "clas", "number", "order", "unsure"):
            c = flow_case(t, f"{split}-{i}", v)
            yield dict(kind="flow", group="mixed_rules", scenario=f"{split}-flow-{i:02d}", variant=v, struct=t["struct"],
                       difficulty="unsure" if v == "unsure" else "hard", reason=why[v],
                       disagreement="Someone might act on the likelier reading of an ambiguous paper instead of sending it to a person." if v == "unsure"
                       else "Someone could read 'exactly', 'more than' or the paper order differently; the rule text states them.", **c)

def main(data):
    data = pathlib.Path(data).resolve()
    for d in ("build", "truth", "questions", "set_a", "set_b"): shutil.rmtree(data / d, ignore_errors=True)
    (data / "build" / "html").mkdir(parents=True)
    jobs = []
    plan = {"set_a": (sc_practice.S, sc_route.PRACTICE, sc_class.PRACTICE, sc_flow.PRACTICE),
            "set_b": (sc_test.S, sc_route.TEST, sc_class.TEST, sc_flow.TEST)}
    for split, (j, ro, cl, fl) in plan.items():
        (data / "truth" / split).mkdir(parents=True); (data / "questions").mkdir(exist_ok=True)
        qs = []
        for letter, items in (("J", list(judgment(split, j))), ("R", list(routing(split, ro))), ("C", list(classification(split, cl))), ("M", list(flow(split, fl)))):
            r = random.Random(f"{SEED}-{split}-{letter}"); r.shuffle(items)
            for n, it in enumerate(items, 1):
                it["id"] = f"{letter}{'p' if split == 'set_a' else ''}{n:03d}"
                pages = it.pop("pages")
                it["n_pages"] = len(pages); it["split"] = split
                stem = hashlib.sha256(f"{SEED}-file-{it['id']}".encode()).hexdigest()[:12]     # file names say nothing about the group
                if pages:
                    style = int(hashlib.sha1(it["scenario"].encode()).hexdigest(), 16) % (4 if split == "set_b" else 2) + (0 if split == "set_b" else 4)
                    it["style"] = style
                    (data / "build" / "html" / f"{stem}.html").write_text(document(data, pages, style))
                    jobs.append(dict(name=stem, split=split, pages=len(pages)))
                (data / "truth" / split / f"{it['id']}.json").write_text(json.dumps(it, indent=1))
                qs.append(dict(id=it["id"], kind=it["kind"], question=it["question"],
                               pdf=f"{split}/pdf/{stem}.pdf" if pages else None,
                               png=[f"{split}/png/{stem}-{p}.png" for p in range(1, len(pages) + 1)],
                               photo=[f"{split}/photo/{stem}-{p}.jpg" for p in range(1, len(pages) + 1)]))
        (data / "questions" / f"{split}.json").write_text(json.dumps(sorted(qs, key=lambda q: q["id"]), indent=1))
    (data / "build" / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print("items with pages", len(jobs))

if __name__ == "__main__":
    main(sys.argv[1])
