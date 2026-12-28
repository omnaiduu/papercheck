"""Set 1: general paper kinds. usage: gen.py DATA_GENERAL_DIR"""
import json, pathlib, random, shutil, sys
from common import ROOT, SPLIT_DESIGNS, VERDICT, ev, refs, render
from kinds import KINDS, CAN_UNKNOWN, Case

SEED = 20261229
# verdict counts per kind (pass, problem, not sure), in KINDS order
MIX = {"test": [(9, 14, 2), (8, 14, 3), (9, 14, 2), (8, 14, 3), (9, 14, 2), (8, 14, 3)],
       "practice": [(2, 3, 0), (1, 3, 1), (2, 3, 0), (1, 3, 1), (2, 3, 0), (1, 3, 1)]}

def plan(split, kind, mix, r):
    """rule + wanted outcome for each case of one kind; every rule in test gets both pass and problem."""
    rules = list(KINDS[kind][1]); r.shuffle(rules)
    p, f, u = mix; n = p + f + u
    slots = [rules[i % len(rules)] for i in range(n)]
    out = [None] * n
    # not-sure first, on distinct rules that can produce it and still have 2 other slots
    from collections import Counter
    left = Counter(slots)
    cand = [i for i in range(n) if slots[i] in CAN_UNKNOWN[kind]]; r.shuffle(cand)
    for i in cand:
        if u == 0: break
        if left[slots[i]] >= 3 and all(not (out[j] == "u" and slots[j] == slots[i]) for j in range(n)):
            out[i] = "u"; left[slots[i]] -= 1; u -= 1
    assert u == 0 or split == "practice" or print("unplaced", kind)
    for i in cand:
        if u and out[i] is None: out[i] = "u"; u -= 1
    want = {"p": p, "f": f}
    for rule in rules:                                   # one problem then one pass per rule
        for v in ("f", "p"):
            idx = [i for i in range(n) if slots[i] == rule and out[i] is None]
            if idx and want[v]: out[idx[0]] = v; want[v] -= 1
    rest = ["p"] * want["p"] + ["f"] * want["f"]; r.shuffle(rest)
    out = [o if o else rest.pop() for o in out]
    res = [(s, {"p": True, "f": False, "u": None}[o]) for s, o in zip(slots, out)]
    r.shuffle(res)
    return res

def build_case(kind, rule, want, split, seed):
    r = random.Random(seed)
    c = Case(r, split)
    text, fm = KINDS[kind][0](c, rule, want)
    C = dict(values=c.values, status=c.status, rows=c.rows)
    got = ev(fm, C)
    if got is not want: raise AssertionError(f"{kind}/{rule} wanted {want} got {got} seed {seed}")
    return c, text, fm

def field_list(c, fm):
    names = []
    for k in refs(fm, []):
        if k not in names: names.append(k)
    fields, values, status = [], {}, {}
    for k in names:
        t = c.types[k]
        if t.startswith("table:"):
            cols = dict(x.split("=") for x in t[6:].split(","))
            fields.append(dict(name=k, type="table", columns=cols))
            values[k] = [{col: c.values[f"{k}.{i}.{col}"] for col in cols} for i in range(c.rows[k])]
            for i in range(c.rows[k]):
                for col in cols:
                    if f"{k}.{i}.{col}" in c.status: status[f"{k}.{i}.{col}"] = c.status[f"{k}.{i}.{col}"]
        else:
            fields.append(dict(name=k, type=t))
            values[k] = c.values[k]
            if k in c.status: status[k] = c.status[k]
    return fields, values, status

def pages_of(c, design, seed, hand):
    C = dict(values=c.values, status=c.status, referral=c.referral, text=c.texts())
    return [(p["pid"], render(design, p, C, random.Random(f"{seed}-{i}"), hand)) for i, p in enumerate(c.papers)]

def levels(n, r):
    a = [1] * round(n * .4) + [2] * round(n * .35); a += [3] * (n - len(a)); r.shuffle(a); return a

def main(out):
    out = pathlib.Path(out).resolve()
    for d in ("practice", "test", "truth", "build"): shutil.rmtree(out / d, ignore_errors=True)
    (out / "build" / "html").mkdir(parents=True)
    names, jobs, mapping = set(), [], {}
    for split in ("practice", "test"):
        r = random.Random(f"{SEED}-{split}")
        todo = [(kind, rule, want) for i, kind in enumerate(KINDS) for rule, want in plan(split, kind, MIX[split][i], r)]
        r.shuffle(todo)
        lv = levels(len(todo), r)
        designs = SPLIT_DESIGNS[split]; per_kind = {}
        (out / "truth" / split).mkdir(parents=True)
        for idx, (kind, rule, want) in enumerate(todo):
            seed = f"{SEED}-{split}-{idx}"
            c, text, fm = build_case(kind, rule, want, split, seed)
            k = per_kind.get(kind, 0); per_kind[kind] = k + 1
            design = designs[k % len(designs)]
            hand = r.random() < 0.45
            cid = f"{'P' if split == 'practice' else 'T'}{idx+1:03d}"
            fields, values, status = field_list(c, fm)
            tags = sorted(set(c.tags)) + (["handwritten"] if hand else []) + (["looks_wrong_passes"] if False else [])
            truth = dict(case_id=cid, split=split, kind=kind, rule_id=f"{kind}.{rule}", rule=text, formula=fm, fields=fields, values=values,
                         status=status, rows={k: n for k, n in c.rows.items() if k in values}, verdict=VERDICT[want], design=design, tags=sorted(set(tags)), papers=[])
            for pid, page in pages_of(c, design, seed, hand):
                name = "%010x" % r.getrandbits(40)
                while name in names: name = "%010x" % r.getrandbits(40)
                names.add(name)
                (out / "build" / "html" / f"{name}.html").write_text(page)
                truth["papers"].append(dict(paper=pid, difficulty=lv[idx], pdf=f"{split}/pdf/{name}.pdf", png=f"{split}/png/{name}.png", photo=f"{split}/photo/{name}.jpg"))
                jobs.append(dict(name=name, split=split, case=cid, paper=pid, difficulty=lv[idx], seed=name))
            (out / "truth" / split / f"{cid}.json").write_text(json.dumps(truth, indent=1))
            mapping[cid] = truth["papers"]
    (out / "build" / "jobs.json").write_text(json.dumps(jobs, indent=1))
    (out / "mapping.json").write_text(json.dumps(mapping, indent=1))
    print("cases", len(mapping), "pages", len(jobs))

if __name__ == "__main__":
    main(sys.argv[1])
