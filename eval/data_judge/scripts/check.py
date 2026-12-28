"""Checks. Reads only questions/, truth/, images.json and the built files; does not import the generator or scenarios.
usage: check.py DATA_DIR [--corrupt]"""
import collections, copy, hashlib, json, math, pathlib, random, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

def W(s): return " ".join(s.split())
def words(s): return collections.Counter(re.findall(r"[a-z0-9]+", s.lower()))
def sh(*a): return subprocess.run(a, capture_output=True, check=True).stdout

def load(data):
    T = {p.stem: json.loads(p.read_text()) for p in sorted((data / "truth").glob("*/*.json"))}
    Q = {q["id"]: q for s in ("set_a", "set_b") for q in json.loads((data / "questions" / f"{s}.json").read_text())}
    return T, Q

def read_pdfs(data, T, Q):
    def one(t):
        if not t["n_pages"]: return t["id"], None
        pdf = str(data / Q[t["id"]]["pdf"])
        n = int(re.search(rb"Pages:\s+(\d+)", sh("pdfinfo", pdf)).group(1))
        txt, lay, img = [], [], []
        for p in range(1, n + 1):
            r = ["-f", str(p), "-l", str(p)]
            txt.append(sh("pdftotext", "-raw", *r, pdf, "-").decode())
            lay.append(sh("pdftotext", "-layout", *r, pdf, "-").decode())
            img.append(len(sh("pdfimages", "-list", *r, pdf).decode().strip().split("\n")) - 2)
        pix = [hashlib.sha256((data / f).read_bytes()).hexdigest() for f in Q[t["id"]]["png"]]
        return t["id"], dict(n=n, raw=txt, lay=lay, img=img, pix=pix, bytes=(data / Q[t["id"]]["pdf"]).read_bytes())
    with ThreadPoolExecutor(8) as ex: return dict(ex.map(one, T.values()))

# ---------- independent evaluator for mixed rules (three-valued: True / False / None = not sure)
def number(x, sums, refs):
    if isinstance(x, (int, float)): return x
    if "ref_of_doc" in x: return refs[x["ref_of_doc"] - 1]
    if x["op"] == "sum": return sums[x["doc"] - 1]
    if x["op"] == "add": return sum(number(y, sums, refs) for y in x["args"])
    raise ValueError(x)
def truth3(c, papers, sums):
    op = c["op"]
    if op == "and":
        v = [truth3(a, papers, sums) for a in c["args"]]
        return False if False in v else None if None in v else True
    if op == "class_is":
        k = papers[c["doc"] - 1]["klass"]; return None if k == "not sure" else k == c["class"]
    if op == "model_yes":
        k = papers[c["doc"] - 1]["judgment"]; return None if k == "not sure" else k == "yes"
    a, b = number(c["a"], sums, []), number(c["b"], sums, [])
    return {"eq": a == b, "gt": a > b, "ge": a >= b, "le": a <= b, "lt": a < b}[op]
def fire(formula, papers, sums, refs):
    for i, r in enumerate(formula["rules"], 1):          # priority = list order
        v = truth3(r["when"], papers, sums)
        if v is None: return "not sure, send to a person", None, None
        if v:
            do = r["do"]; k = "fields" if do["type"] == "email" else "payload"
            return do["type"], {**do, k: {n: number(x, sums, refs) for n, x in do[k].items()}}, i
    return "no action", {"type": "none"}, None
def parse_sheet(layout):
    ref = re.search(r"Ref: (\S+)", layout).group(1)
    rows, on = [], False
    for line in layout.split("\n"):
        if re.match(r"\s*Item\s{2,}", line): on = True; continue
        m = on and re.match(r"\s*(\S.*?)\s{2,}(\d+)\s*$", line)
        if m: rows.append(int(m.group(2)))
    return ref, sum(rows)

# ---------- guessers
def nb_loso(items, feats):
    """leave-one-scenario-out naive Bayes; returns predictions"""
    out = []
    scen = {t["scenario"] for t, _ in items}
    for held in scen:
        train = [(t["answer"], feats(t)) for t, _ in items if t["scenario"] != held]
        labels = collections.Counter(a for a, _ in train); cnt = collections.defaultdict(collections.Counter)
        for a, f in train: cnt[a].update(f)
        V = len({w for c in cnt.values() for w in c}) or 1
        for t, _ in items:
            if t["scenario"] != held: continue
            score = {a: math.log(n) + sum(k * math.log((cnt[a][w] + 1) / (sum(cnt[a].values()) + V)) for w, k in feats(t).items()) for a, n in labels.items()}
            out.append((t["answer"], max(sorted(score), key=score.get)))
    return out

def run(data, T, Q, P, images, quiet=False):
    res = []
    def check(name, n, bad): res.append((name, n, list(bad)))
    J = [t for t in T.values() if t["kind"] == "judgment"]; M = [t for t in T.values() if t["kind"] == "flow"]
    C = [t for t in T.values() if t["kind"] == "classification"]; R = [t for t in T.values() if t["kind"] == "routing"]
    paged = [t for t in T.values() if t["n_pages"]]

    n = collections.Counter((t["split"], "main" if t["kind"] in ("judgment", "routing") else t["kind"]) for t in T.values())
    want = {("set_a", "main"): 30, ("set_b", "main"): 150, ("set_a", "classification"): 10, ("set_b", "classification"): 60, ("set_a", "flow"): 10, ("set_b", "flow"): 60}
    check("counts 30/150, classification 10/60, mixed 10/60", len(want), [f"{k}: {n[k]} != {v}" for k, v in want.items() if n[k] != v])
    bad = []
    for g in sorted({t["group"] for t in J}):
        for s in ("set_a", "set_b"):
            c = collections.Counter(t["answer"] for t in J if t["group"] == g and t["split"] == s)
            if abs(c["yes"] - c["no"]) > 0 or (s == "set_b" and not 0.10 <= c["not sure"] / sum(c.values()) <= 0.20): bad.append(f"{s} {g}: {dict(c)}")
    check("judgment: yes = no in every group, not sure 10-20% in test", 10, bad)
    d = collections.Counter(t["difficulty"] for t in J if t["split"] == "set_b"); tot = sum(d.values())
    check("judgment test mix near 60/25/15 (clear/hard/not sure, +-5 points)", 3,
          [f"{k} {d[k]/tot:.1%}" for k, v in (("clear", .60), ("hard", .25), ("unsure", .15)) if abs(d[k] / tot - v) > .0501])
    c = collections.Counter(t["answer"] for t in R if t["split"] == "set_b")
    check("routing test 10 code / 10 model / 10 mixed, split written out", 30, [str(dict(c))] * (dict(c) != {"code": 10, "model": 10, "mixed": 10}) +
          [t["id"] for t in R if bool(t["code_part"]) != (t["answer"] != "model") or bool(t["model_part"]) != (t["answer"] != "code")])
    check("classification: 2-6 classes, answer is a listed class / none / not sure", len(C),
          [t["id"] for t in C if not 2 <= len(t["classes"]) <= 6 or t["answer"] not in {*t["classes"], "none of these", "not sure"}])

    check("files exist, page counts match", len(paged), [t["id"] for t in paged if P[t["id"]]["n"] != t["n_pages"] or
          not all((data / f).is_file() for f in Q[t["id"]]["png"] + Q[t["id"]]["photo"] + [Q[t["id"]]["pdf"]])])
    check("question file carries no truth fields", len(Q), [i for i, q in Q.items() if set(q) != {"id", "kind", "question", "pdf", "png", "photo"} or q["question"] != T[i]["question"]])

    bad, nf = [], 0
    for t in paged:
        for f in t.get("facts", []):
            nf += 1
            p = P[t["id"]]
            if not 1 <= f["page"] <= p["n"]: bad.append(f"{t['id']} page {f['page']}"); continue
            if "photo" in f:
                im = images.get(f["photo"])
                if not im or p["img"][f["page"] - 1] < 1 or hashlib.sha256((data / im["file"]).read_bytes()).hexdigest() != im["sha256"]: bad.append(f"{t['id']} photo")
                elif (":A" in f["photo"]) != (im["dataset_label"] != "normal"): bad.append(f"{t['id']} photo label")
            elif W(f["quote"]) not in W(p["raw"][f["page"] - 1]) and W(f["quote"]) not in W(p["lay"][f["page"] - 1]): bad.append(f"{t['id']} p{f['page']}: {f['quote']!r}")
    check("deciding facts appear in the PDF text (or picture) on the stated page", nf, bad)

    # minimal pairs, judged from the PDFs
    by = collections.defaultdict(dict)
    for t in J: by[t["scenario"]][t["variant"]] = t
    bad, npairs = [], 0
    for s, v in by.items():
        if not {"yes", "no"} <= set(v): bad.append(f"{s}: no yes/no pair"); continue
        a = v["yes"]
        for name in [k for k in v if k != "yes"]:
            b = v[name]
            photo = a["slot"].startswith("visa:")
            ta, tb = (words(" ".join(P[x["id"]]["raw"])) for x in (a, b))
            if photo: same = ta == tb and P[a["id"]]["pix"] != P[b["id"]]["pix"]
            else: same = (ta - words(a["slot"])) == (tb - words(b["slot"])) and ta != tb
            if not same and not photo:      # overwritten figures split words apart: fall back to the characters
                ch = lambda x: collections.Counter(re.sub(r"\s", "", " ".join(P[x["id"]]["raw"]))) - collections.Counter(re.sub(r"\s", "", x["slot"]))
                same = ta != tb and ch(a) == ch(b)
            if not same: bad.append(f"{s} yes/{name}: {dict((ta - words(a['slot'])) - (tb - words(b['slot'])))} | {dict((tb - words(b['slot'])) - (ta - words(a['slot'])))}")
            if a["question"] != b["question"] or a["answer"] == b["answer"]: bad.append(f"{s}: question or answer")
            if name == "no": npairs += 1
    check("judgment variants differ only in the intended fact", sum(len(v) - 1 for v in by.values()), bad)
    check("at least 40 yes/no minimal pairs", 1, [] if npairs >= 40 else [f"{npairs}"])

    fl = collections.defaultdict(dict)
    for t in M: fl[t["scenario"]][t["variant"]] = t
    bad = []
    for s, v in fl.items():
        base = v["base"]; txt = lambda t: [W(x) for x in P[t["id"]]["raw"]]
        def diff(x, y): return [i for i, (p, q) in enumerate(zip(txt(x), txt(y))) if p != q]
        kl = lambda t: [p["klass"] for p in t["papers"]]; nums = lambda t: [r[1] for p in t["papers"] for r in p["rows"]]
        c_, num = v["clas"], v["number"]
        if not (len(diff(base, c_)) == 1 and nums(base) == nums(c_) and sum(a != b for a, b in zip(kl(base), kl(c_))) == 1): bad.append(f"{s} class pair")
        if not (len(diff(base, num)) == 1 and kl(base) == kl(num) and sum(a != b for a, b in zip(nums(base), nums(num))) == 1): bad.append(f"{s} number pair")
        o = v["order"]
        if base["n_pages"] > 1:
            if not (sorted(txt(base)) == sorted(txt(o)) and txt(base) != txt(o)): bad.append(f"{s} order pair")
        elif not (kl(o) == kl(c_) and nums(o) == nums(num)): bad.append(f"{s} one-paper pair")
        ref = base if base["n_pages"] > 1 else num
        for x, y in ((base, c_), (base, num), (ref, o)):
            if (x["answer"], x["action"]) == (y["answer"], y["action"]): bad.append(f"{s} {x['variant']}/{y['variant']}: same action")
        if v["unsure"]["answer"] != "not sure, send to a person": bad.append(f"{s} unsure")
    check("mixed: class / number / order pairs change one thing and change the action", len(fl) * 3, bad)
    bad = []
    for t in M:
        sheets = [parse_sheet(x) for x in P[t["id"]]["lay"]]
        refs, sums = [a for a, _ in sheets], [b for _, b in sheets]
        if refs != [p["ref"] for p in t["papers"]] or sums != [p["total"] for p in t["papers"]] or sums != [sum(r[1] for r in p["rows"]) for p in t["papers"]]:
            bad.append(f"{t['id']} values differ from PDF"); continue
        got = fire(t["formula"], t["papers"], sums, refs)
        if got != (t["answer"], t["action"], t["fired_rule"]): bad.append(f"{t['id']}: recomputed {got} != {t['answer']}")
        for r in t["formula"]["rules"]:
            target = r["do"].get("to") or r["do"].get("url")
            if not re.search(r"(@example\.com$)|(^https://hooks\.example\.com/)", target) or target not in t["question"]: bad.append(f"{t['id']} target {target}")
    check("mixed: action recomputed from PDF values + truth classes by separate code", len(M), bad)

    hint = re.compile(r"\b(yes|no minimal|not sure|answer|correct|trap|variant|scenario|test set|practice|unsure|visa|anomaly|normal__)\b", re.I)
    check("file names are opaque ids", len(paged), [t["id"] for t in paged if not all(re.fullmatch(r"set_[ab]/(pdf|png|photo)/[0-9a-f]{12}(-\d)?\.(pdf|png|jpg)", f) for f in [Q[t["id"]]["pdf"], *Q[t["id"]]["png"], *Q[t["id"]]["photo"]])])
    bad = []
    for t in paged:
        for x in P[t["id"]]["raw"]:
            m = hint.search(x)
            if m and not (t["kind"] == "classification" and m.group(0).lower() == "normal"): bad.append(f"{t['id']}: {m.group(0)}")
        if b"visa" in P[t["id"]]["bytes"].lower() and t["id"]: 
            if re.search(rb"(cashew|chewinggum|pipe_fryum|candle)[_/:][AN]?\d", P[t["id"]]["bytes"]): bad.append(f"{t['id']}: picture name in pdf")
    check("no hints on pages", len(paged), bad)
    check("no unrendered markup on pages", len(paged), [t["id"] for t in paged if re.search(r"[{}<>|]|!photo", " ".join(P[t["id"]]["raw"]))])

    sig = collections.Counter((t["question"], tuple(W(x) for x in P[t["id"]]["raw"]) if t["n_pages"] else (), tuple(P[t["id"]]["pix"]) if t["n_pages"] else ()) for t in T.values())
    check("no duplicate items", len(T), ["duplicate"] * sum(v - 1 for v in sig.values()))
    def keys(split):
        ts = [t for t in T.values() if t["split"] == split]
        heads = {m.strip() for t in ts if t["n_pages"] for x in P[t["id"]]["lay"] for m in re.findall(r"\b([A-Z][a-z]+(?: (?:&|[A-Z][a-z]+))+)", x.split("\n")[0])}
        people = {m for t in ts if t["n_pages"] for x in P[t["id"]]["raw"] for m in re.findall(r"\b[A-Z]\. [A-Z][a-z]+", x)}
        return dict(questions={t["question"] for t in ts}, pages={W(x) for t in ts if t["n_pages"] for x in P[t["id"]]["raw"]},
                    organisations=heads - {"Photo"}, people=people, pictures={images[f["photo"]]["sha256"] for t in ts for f in t.get("facts", []) if "photo" in f})
    a, b = keys("set_a"), keys("set_b")
    check("practice and test do not overlap", len(a), [f"{k}: {sorted(a[k] & b[k])[:3]}" for k in a if a[k] & b[k]])

    h = (data / "human.html").read_text()
    ids = re.findall(r'"id": "(Jp?\d{3})"', h)
    check("owner page: 30 test items, one per scenario, no truth inside", 30, ["bad"] * (len(ids) != 30 or len({T[i]["scenario"] for i in ids}) != 30 or
          any(k in h for k in ('"reason"', '"difficulty"', '"scenario"', '"disagreement"', '"facts"')) or any(T[i]["split"] != "set_b" for i in ids)))
    # guessers, test split
    jt = [(t, None) for t in J if t["split"] == "set_b"]
    feats = dict(q=lambda t: words(t["question"]) + collections.Counter({f"len{len(t['question'])//60}": 1}),
                 qc=lambda t: words(t["question"]))
    info = []
    def guess(label, items, f, gate=True):
        pred = nb_loso(items, f); acc = sum(a == b for a, b in pred) / len(pred)
        maj = max(collections.Counter(a for a, _ in pred).values()) / len(pred)
        info.append(f"guesser {label}: accuracy {acc:.1%}, always-commonest {maj:.1%}, n={len(pred)}")
        if gate: check(f"guesser ({label}) no better than chance", 1, [] if acc <= maj + 0.05 else [f"{acc:.1%} > {maj:.1%}"])
    guess("question words+length, judgment", jt, feats["q"])
    guess("question words, mixed rules", [(t, None) for t in M if t["split"] == "set_b"], feats["qc"])
    guess("question words, classification", [(t, None) for t in C if t["split"] == "set_b"], feats["qc"])
    guess("paper length only, judgment", jt, lambda t: collections.Counter({f"L{sum(len(x) for x in P[t['id']]['raw'])//40}": 1}))
    guess("paper words, judgment (information only)", jt, lambda t: words(" ".join(P[t["id"]]["raw"])), gate=False)
    guess("paper words, classification (information only)", [(t, None) for t in C if t["split"] == "set_b"], lambda t: words(" ".join(P[t["id"]]["raw"])), gate=False)
    pairs = [(len(" ".join(P[v["yes"]["id"]]["raw"])), len(" ".join(P[v["no"]["id"]]["raw"]))) for s, v in by.items() if s.startswith("set_b") and {"yes", "no"} <= set(v)]
    up, dn = sum(a > b for a, b in pairs), sum(a < b for a, b in pairs); m = up + dn
    pval = min(1.0, 2 * sum(math.comb(m, k) for k in range(min(up, dn) + 1)) / 2 ** m)
    info.append(f"within pairs: yes paper longer {up}, shorter {dn}, equal {len(pairs)-m}; sign test p={pval:.2f}")
    check("pairs: longer paper does not point to yes or no", 1, [] if pval > 0.05 else [f"p={pval:.3f}"])
    cp = collections.Counter(list(t["classes"]).index(t["answer"]) for t in C if t["split"] == "set_b" and t["answer"] in t["classes"])
    info.append(f"classification test: position of right class in the list {dict(sorted(cp.items()))}")
    ct = [t for t in C if t["split"] == "set_b"]; named = [t for t in ct if t["answer"] in t["classes"]]
    info.append(f"classification test: right class name absent from paper {sum(not t['name_on_paper'] for t in named)}/{len(named)}; "
                f"a wrong class word appears on paper in {sum(bool(t['names_wrong_class']) for t in ct)} items")
    for s in ("set_a", "set_b"):
        info.append(f"{s}: " + ", ".join(f"{k} {v}" for k, v in sorted(collections.Counter(t["group"] for t in T.values() if t["split"] == s).items())))
    info.append(f"judgment yes/no minimal pairs: {npairs}")
    return res, info

def report(res, info):
    for x in info: print("     ", x)
    for name, n, bad in res:
        print(f"{'PASS' if not bad else 'FAIL'}  {name}: {max(n - len(bad), 0)}/{n}")
        for b in bad[:6]: print("         ", b)
    f = sum(bool(b) for _, _, b in res)
    print("ALL CHECKS PASSED" if not f else f"{f} CHECKS FAILED")
    return 1 if f else 0

def corrupt(data, T, Q, P, images):
    first = lambda **kw: next(i for i, t in T.items() if all(t.get(k) == v for k, v in kw.items()))
    flip = {"yes": "no", "no": "yes"}
    def pairflip(c):
        s = c[first(kind="judgment", split="set_b", answer="yes")]["scenario"]
        for t in c.values():
            if t["scenario"] == s and t["answer"] in flip: t["answer"] = flip[t["answer"]]
    def setk(i, f):
        def g(c): f(c[i])
        return g
    j = first(kind="judgment", split="set_b", answer="yes", difficulty="clear")
    m = first(kind="flow", split="set_b", answer="email"); c_ = first(kind="classification", split="set_b", difficulty="hard")
    r = first(kind="routing", split="set_b", answer="code")
    def swapcls(t): t["answer"] = next(x for x in t["classes"] if x != t["answer"])
    muts = [
        ("one judgment answer flipped", setk(j, lambda t: t.update(answer="no"))),
        ("both answers of one pair swapped", pairflip),
        ("deciding quote altered", setk(j, lambda t: t["facts"][-1].update(quote=t["facts"][-1].get("quote", "") + " x"))),
        ("deciding fact page wrong", setk(j, lambda t: t["facts"][0].update(page=2 if t["facts"][0]["page"] == 1 else 1))),
        ("one row value changed in mixed truth", setk(m, lambda t: t["papers"][0]["rows"][0].__setitem__(1, t["papers"][0]["rows"][0][1] + 1))),
        ("paper class changed in mixed truth", setk(m, lambda t: t["papers"][0].update(klass="none of these"))),
        ("email target changed", setk(m, lambda t: t["action"].update(to="other@example.com"))),
        ("mixed expected action set to none", setk(m, lambda t: t.update(answer="no action"))),
        ("one classification answer changed", setk(c_, swapcls)),
        ("one routing class changed", setk(r, lambda t: t.update(answer="model"))),
    ]
    base = {n for n, _, b in run(data, T, Q, P, images)[0] if b}
    assert not base, base
    for name, f in muts:
        c = copy.deepcopy(T); f(c)
        caught = [n for n, _, b in run(data, c, Q, P, images)[0] if b]
        print(f"{'caught ' if caught else 'MISSED '} {name}" + (f"  <- {caught[0]}" if caught else ""))

if __name__ == "__main__":
    data = pathlib.Path(sys.argv[1]).resolve()
    T, Q = load(data); P = read_pdfs(data, T, Q); images = json.loads((data / "images.json").read_text())
    if "--corrupt" in sys.argv: corrupt(data, T, Q, P, images)
    else: sys.exit(report(*run(data, T, Q, P, images)))
