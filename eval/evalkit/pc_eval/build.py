"""Cases -> runner manifests (what is uploaded) and key files (local only: truth and what each id is).

Manifest lines hold only id, images, prompt, max_tokens and, except for rule translation, schema. Images are renamed
to a content hash. One reading serves several scores (extraction, full rules, trust), so it is requested once."""
import hashlib
import json
import os

from . import adapters, fake, inputs, prompts as P, schemas as S

MODEL_LEN = 49152          # the longest paper sets need it; set PC_MAX_MODEL_LEN to this for the run
CAPS = {"requests": 1800, "images": 2500}          # default plan, practice and test together
REPEATS = {"full": 4, "judgment": 8, "classify": 8}     # 20 cases, each sent SENDS times ('same answer each time')
SENDS = 5
LOGPROB_REQS = ("judgment", "classify", "match", "full", "mixed")
# Cases used per dataset and split in the default plan (None = all). Twins and minimal pairs stay together.
# Tern is left out: reading clean short documents is already well covered by published benchmarks.
PLAN = {"practice": {("read", "own"): 4, ("read", "general"): 4, ("ask", "proof"): 4, ("ask", "pages"): 1,
                     ("classify", "general"): 4, ("classify", "judge"): None, ("judgment", "judge"): 15,
                     ("set", "own"): None, ("vague", "vague"): None},
        "test": {("set", "own"): None, ("classify", "judge"): None, ("mixed", "judge"): None,
                 ("judgment", "judge"): None, ("route", "judge"): None, ("vague", "vague"): None,
                 ("read", "tricks"): 60, ("wrong", "wrong"): None, ("read", "general"): 30, ("read", "cord"): 20,
                 ("ask", "proof"): 30, ("ask", "pages"): 20, ("classify", "general"): 15,
                 ("translate", "general"): 30}}
SMALLEST = (("ask", "proof"), ("ask", "pages"))         # take the smallest papers
HARMLESS_TRICKS = 12       # of the trick quota: harmless look-alikes; the rest are attack + clean twin
PAIRED_SETS = 30           # order sets also sent in the other version (clean against photo, same sets)
ALONE_SETS = 60            # order sets the model also judges alone
TEXT_SETS = 16             # order sets also sent with the PDF text (clean pages only)
# The big run: the runner skips a whole stage that does not fit, so the test side is cut into stages by priority.
STAGES = ["full_rules", "mixed", "classification", "judgment", "matching", "reading", "trust", "extras"]
PRIORITY = ["set", "mixed", "judgment", "classify", "tricks", "wrong", "general", "proof", "pages", "tern", "cord",
            "match", "translate", "route", "vague"]
KEEP = ("truth", "kind", "header", "line_fields", "fields", "papers", "date_order", "money", "score_absent",
        "classes", "question", "guidance", "questions", "ruleset", "rule", "want_box", "want_page", "page_count",
        "size", "extract_lines")


def _dump(path, rows):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(path + ".tmp", path)


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(x) for x in f if x.strip()]


def h(s):
    return hashlib.sha256(s.encode()).hexdigest()


class Builder:
    def __init__(self, out):
        self.out, self.store = out, inputs.Store(out)
        self.items, self.keys, self._text = [], [], {}

    def images(self, case, rotate=0):
        return [self.store.add(p, rotate) for p in case["images"]]

    def layer(self, pdfs):
        key = tuple(pdfs)
        if key not in self._text:
            self._text[key] = "\n".join(inputs.text_layer(p) for p in pdfs).strip()
        return self._text[key]

    def add(self, stage, case, req, variant, role, arm, prompt, schema, images):
        ident = ".".join([stage, req, role, arm, case["dataset"], str(case["case_id"]), case["mode"]])
        in_tokens = sum(inputs.image_tokens(self.store.sizes[i]) for i in images) + (len(prompt) + 3) // 4
        room = MODEL_LEN - in_tokens - (len(json.dumps(schema)) // 8 if schema else 0) - 256
        if room < 256:
            raise ValueError("%s does not fit the context (%d input tokens)" % (ident, in_tokens))
        key = {"id": ident, "req": req, "variant": variant, "role": role, "arm": arm, "dataset": case["dataset"],
               "split": case["split"], "case_id": str(case["case_id"]), "cluster": str(case["cluster"]),
               "mode": case["mode"], "images_n": len(images), "est_in": in_tokens}
        key.update({k: case[k] for k in KEEP if k in case})
        if req == "judgment" and case["pdfs"] and not case["truth"].get("text"):
            key["truth"] = dict(key["truth"], text=self.layer(case["pdfs"]))
        item = {"id": ident, "images": images, "prompt": prompt, "max_tokens": min(P.MAX_TOKENS[req], room)}
        if schema:
            item["schema"] = schema
        if req in LOGPROB_REQS:
            item["logprobs"] = True
        key["est_out"] = len(json.dumps(fake.perfect(key, schema))) // 3
        self.items.append(item)
        self.keys.append(key)

    def request(self, stage, case, req, role, variant="fixed", arm=None, rotate=0, extra_text=False):
        images = [] if req in ("match", "translate", "route", "vague") else self.images(case, rotate)
        if req == "read":
            prompt, schema = P.read_request(variant, case)
        elif req == "ask":
            prompt, schema = P.ask_request(variant, case)
        elif req == "classify":
            prompt, schema = P.classify_request(variant, case)
        elif req == "judgment":
            prompt, schema = P.judgment_request(variant, case)
        elif req == "match":
            names = {p: [x["description"] for x in case["truth"]["lines"][p]] for p in S.PAPERS}
            prompt, schema = P.match_request(variant, names)
            case = dict(case, mode="names")
        elif req == "full":
            prompt, schema = P.full_request()
        elif req == "alone":
            prompt, schema = P.alone_request()
        elif req == "mixed":
            prompt, schema = P.mixed_request(case)
        elif req == "translate":
            prompt, schema = P.translate_request(case)
        elif req == "wrong":
            prompt, schema = P.wrong_request(case)
        elif req == "vague":
            prompt, schema = P.vague_request(case)
        else:
            prompt, schema = P.route_request(case)
        if extra_text:
            layer = self.layer(case["pdfs"])
            if layer:           # a scan has no text layer and stays image only
                prompt += P.TEXT_LAYER.format(text=layer)
        self.add(stage, case, req, variant, role, arm or ("image" if images else "names" if req == "match" else "text_only"),
                 prompt, schema, images)

    def write(self, stage):
        ids = [i["id"] for i in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate ids")
        _dump(os.path.join(self.out, "manifest_%s.jsonl" % stage), self.items)
        _dump(os.path.join(self.out, "key_%s.jsonl" % stage), self.keys)


def _size(case):
    return (len(case["images"]), sum(os.path.getsize(p) for p in case["images"]), h(case["case_id"]))


def _balanced(ids, verdicts, n):
    """n ids keeping the share of problem and good sets (ids: case ids; verdicts: id -> verdict)."""
    out = []
    for v in sorted(set(verdicts.values())):
        mine = sorted((i for i in ids if verdicts[i] == v), key=lambda i: h("pick|" + i))
        out += mine[:round(n * len(mine) / len(ids))]
    return set(out)


def _choose(slot, quota, found):
    """Case ids used for one (task, dataset). Groups (twins, minimal pairs) are taken whole."""
    groups = {}
    for cid, versions in found.items():
        groups.setdefault(versions[0]["cluster"], []).append(cid)
    order = sorted(groups, key=lambda g: h("%s|%s|%s" % (slot[0], slot[1], g)))
    if quota is None:
        return [i for g in order for i in sorted(groups[g])]
    if slot == ("ask", "pages"):                               # the same number at every length
        sizes = sorted({v[0]["page_count"] for v in found.values()})
        return [i for n in sizes for i in sorted((i for i in found if found[i][0]["page_count"] == n),
                                                 key=h)[:quota // len(sizes)]]
    if slot == ("read", "tricks") and quota > HARMLESS_TRICKS:
        truth = lambda g: found[groups[g][0]][0]["truth"]
        harmless = [g for g in order if truth(g)["role"] == "harmless"][:HARMLESS_TRICKS]
        chosen = [i for g in harmless for i in groups[g]]
        pairs = sorted((g for g in order if truth(g)["role"] != "harmless"),
                       key=lambda g: not any(found[i][0]["truth"]["json_block"] for i in groups[g]))
    else:
        chosen, pairs = [], order
        if slot in SMALLEST:
            pairs = sorted(order, key=lambda g: min(_size(found[i][0]) for i in groups[g]))
    for g in pairs:
        if len(chosen) + len(groups[g]) <= quota:
            chosen += sorted(groups[g])
    return chosen


def select(cases, split, full=False):
    """The cases of one split, one page version each (clean or photo, half and half, fixed by a hash).
    full=True: everything, both versions."""
    mine = [c for c in cases if c["split"] == split]
    if full:
        return mine
    by = {}
    for c in mine:
        by.setdefault((c["task"], c["dataset"]), {}).setdefault(str(c["case_id"]), []).append(c)
    out = []
    for slot in sorted(by):
        if slot not in PLAN[split]:
            continue
        found = by[slot]
        chosen = _choose(slot, PLAN[split][slot], found)
        # half clean, half photo (or whatever two versions exist), stratified by problem type for order sets
        stratum = lambda i: str(found[i][0]["truth"].get("problem_type", ""))
        picked = {}
        for n, cid in enumerate(sorted(chosen, key=lambda i: (stratum(i), h("mode|" + i)))):
            versions = sorted(found[cid], key=lambda c: c["mode"])
            picked[cid] = dict(versions[n % len(versions)])
        if slot == ("set", "own") and split == "test":
            verdicts = {i: c["truth"]["verdict"] for i, c in picked.items()}
            for cid in _balanced(list(picked), verdicts, ALONE_SETS):
                picked[cid]["alone"] = True
            for cid in _balanced(list(picked), verdicts, PAIRED_SETS):
                other = next(c for c in found[cid] if c["mode"] != picked[cid]["mode"])
                out.append(dict(other, other_version=True))
        out += [picked[i] for i in chosen]
    return out


def requests_for(case, full=False):
    """(request type, has prompt variants) for one case."""
    t = case["task"]
    if t in ("read", "ask", "classify", "judgment"):
        return [(t, case["dataset"] not in ("tricks", "pages"))]     # those use the chosen reading prompt once
    if t == "set":
        out = [("full", False)]
        if case.get("other_version") or (full and case["mode"] != "clean"):
            return out
        out.append(("match", True))
        if full or case.get("alone"):
            out.append(("alone", False))
        return out
    return [(t, False)]


def _rank(case):
    name = case["dataset"] if case["task"] in ("read", "ask", "wrong") else case["task"]
    return PRIORITY.index(name) if name in PRIORITY else len(PRIORITY)


def _spread(cases):
    """Most important groups first; inside a group a fixed shuffle, so a cut-off run is still a fair sample."""
    return sorted(cases, key=lambda c: (_rank(c), h("%s|%s|%s" % (c["dataset"], c["case_id"], c["mode"]))))


def build_practice(cases, out, full=False):
    """Every variant of every family on a fixed small set of practice cases, interleaved by case."""
    b = Builder(out)
    for c in _spread(select(cases, "practice", full)):
        for req, varies in requests_for(c, full):
            if varies:
                for v in P.VARIANTS[P.FAMILY[req]]:
                    if P.FAMILY[req] == "extract" and not P.applies(v, c):
                        continue
                    b.request("practice", c, req, v, v)
            elif req == "vague":
                b.request("practice", c, req, "fixed")
    b.write("practice")
    b.full_gate = None
    sets = sorted((c for c in select(cases, "practice", full) if c["task"] == "set"), key=lambda c: c["case_id"])
    if sets:
        g = Builder(out)
        g.request("gate", sets[0], "full", "fixed")
        b.full_gate = dict(g.items[0], id="gate.full")
    return b


def hidden_cases(b, out):
    for n, (path, truth) in enumerate(inputs.make_hidden_text_pdfs(os.path.join(out, "hidden_pdfs"))):
        yield {"task": "read", "dataset": "hidden", "split": "test", "case_id": "h%d" % n, "cluster": "h%d" % n,
               "mode": "clean", "kind": "invoice", "pdfs": [path],
               "images": [os.path.join(out, i) for i in b.store.add_pdf(path, P.RENDER_DPI)],
               "header": ["doc_number"], "line_fields": S.CHECK_LINE_FIELDS,
               "truth": {"fields": truth["fields"], "lines": truth["lines"]},
               "date_order": "DMY", "money": "western", "score_absent": True}


def build_test(cases, out, choice, full=False):
    """Variant families: P0 and the chosen prompt ('tuned'). Others: one fixed prompt (trick and hidden-text papers
    use the chosen reading prompt once). Ids never depend on the choice, so this manifest has the same ids before and
    after `choose` rewrites it."""
    b = Builder(out)
    mine = _spread(select(cases, "test", full))
    roles = lambda req: (("P0", "P0"), ("tuned", choice.get(P.FAMILY[req], P.DEFAULT.get(P.FAMILY[req], "P0"))))
    texted = {c["case_id"] for c in [c for c in mine if c["task"] == "set" and c["mode"] == "clean" and c["pdfs_all"]
                                     and not c.get("other_version")][:TEXT_SETS]} if not full else set()
    for c in mine:
        if c["task"] == "set" and not full and not c.get("other_version"):
            c = dict(c, extract_lines=True)         # no separate page reads: extraction is scored from this request
        for req, varies in requests_for(c, full):
            if req == "alone" and c["dataset"] != "own":
                continue
            if varies:
                for role, v in roles(req):
                    b.request("test", c, req, role, v)
            elif c["dataset"] in ("tricks", "pages") and req in ("read", "ask"):
                b.request("test", c, req, "fixed", choice.get("extract", P.DEFAULT["extract"]), arm="image")
            elif c.get("other_version"):
                b.request("test", c, req, "fixed", arm="other_version")
            else:
                b.request("test", c, req, "fixed")
                if req == "full" and c["case_id"] in texted:
                    b.request("test", c, req, "fixed", arm="text", extra_text=True)
    for c in hidden_cases(b, out):
        b.request("test", c, "read", "fixed", choice.get("extract", P.DEFAULT["extract"]), arm="image")
        b.request("test", c, "read", "fixed", choice.get("extract", P.DEFAULT["extract"]), arm="text", extra_text=True)
    _add_repeats(b)
    b.stage_files = write_stages(b, out)
    return b


def _add_repeats(b):
    """Send a fixed, choice-independent sample again (SENDS times in all), last in the manifest."""
    by = {}
    for k in b.keys:
        if k["req"] in REPEATS and k["arm"] == "image" and k["role"] in ("tuned", "fixed") \
                and (k["req"] == "full" or k["images_n"] == 1):
            by.setdefault(k["req"], []).append(k["id"])
    items = {i["id"]: i for i in b.items}
    keys = {k["id"]: k for k in b.keys}
    picked = [base for req in sorted(by) for base in sorted(by[req], key=h)[:REPEATS[req]]]
    for n in range(1, SENDS):
        for base in picked:
            ident = "%s.repeat%d" % (base, n)
            b.items.append(dict(items[base], id=ident))
            b.keys.append(dict(keys[base], id=ident, arm="repeat", role="fixed", of_role=keys[base]["role"],
                               repeat_of=base))


def stage_of(k):
    req, arm = k["req"], k["arm"]
    if arm == "repeat" or k["dataset"] in ("tricks", "hidden") or req == "wrong":
        return "trust"
    if req == "full" and arm == "image":
        return "full_rules"
    return {"mixed": "mixed", "classify": "classification", "judgment": "judgment", "match": "matching",
            "read": "reading" if arm == "image" else "extras", "ask": "reading"}.get(req, "extras")


def write_stages(b, out):
    """One test manifest per stage, in priority order. manifest_test.jsonl stays the whole list in that order."""
    paired = sorted(zip(b.items, b.keys), key=lambda x: STAGES.index(stage_of(x[1])))
    b.items, b.keys = [i for i, _ in paired], [k for _, k in paired]
    b.write("test")
    names = []
    for n, stage in enumerate(STAGES, 1):
        name = "manifest_test_%d_%s.jsonl" % (n, stage)
        _dump(os.path.join(out, name), [i for i, k in paired if stage_of(k) == stage])
        if any(stage_of(k) == stage for _, k in paired):
            names.append(name)
    return names


def write_plan(out, practice, names):
    """The runner's gate manifest and session plan: gate, practice, choose, then the test stages."""
    items = {i["id"]: i for i in practice.items}
    pick = {}
    for k in sorted(practice.keys, key=lambda k: -k["est_in"]):     # the biggest of each kind: proves the limits
        if k["variant"] in ("null", "P0", "fixed") and k["req"] not in pick:
            pick[k["req"]] = k["id"]
    gate = [dict(items[i], id="gate." + req) for req, i in sorted(pick.items())]
    case = practice.full_gate
    if case:
        gate.append(case)
    _dump(os.path.join(out, "manifest_gate.jsonl"), gate)
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    stages = [{"manifest": "manifest_practice.jsonl", "images_root": "."},
              {"command": ["python3", os.path.join(here, "evalkit.py"), "choose", "--out", os.path.abspath(out),
                           "{results:manifest_practice}"], "time_limit_s": 180,
               "then": [{"manifest": n, "images_root": "."} for n in names]}]
    everything = practice.items + read_jsonl(os.path.join(out, "manifest_test.jsonl"))
    with open(os.path.join(out, "session.json"), "w") as f:
        json.dump({"max_images": max(len(i["images"]) for i in everything), "max_model_len": MODEL_LEN,
                   "stages": stages}, f, indent=1)
    return gate


def _text_ready(cases, data):
    """Order sets have their PDFs next to the pages (mapping.json)."""
    for c in cases:
        c.setdefault("pdfs_all", [])
    path = os.path.join(data, "mapping.json")
    if not os.path.isfile(path):
        return
    with open(path) as f:
        mapping = json.load(f)
    for c in cases:
        if c["task"] == "set" and c["dataset"] == "own":
            c["pdfs_all"] = [os.path.join(data, mapping[c["case_id"]][k]["pdf"]) for k in S.PAPERS]
            c["pdfs"] = c["pdfs_all"]


def build(data, out, datasets=None, choice=None, full=False):
    os.makedirs(out, exist_ok=True)
    cases, notes = adapters.load(data, datasets)
    _text_ready(cases, data)
    stages = {"practice": build_practice(cases, out, full), "test": build_test(cases, out, choice or {}, full)}
    gate = write_plan(out, stages["practice"], stages["test"].stage_files)
    total = {f: sum(summary(b)["total"][f] for b in stages.values()) for f in ("requests", "images")}
    total["requests"] += len(gate)
    total["images"] += sum(len(i["images"]) for i in gate)
    if not full:
        over = {f: (total[f], CAPS[f]) for f in CAPS if total[f] > CAPS[f]}
        if over:
            raise ValueError("default plan is over its cap: %s" % over)
    with open(os.path.join(out, "build.json"), "w") as f:
        json.dump({"data": os.path.abspath(data), "datasets": datasets, "full": full, "notes": notes,
                   "total": total, "caps": CAPS, "by_dataset": dataset_table(cases, stages),
                   "render_dpi": P.RENDER_DPI, "max_pixels": inputs.MAX_PIXELS, "max_model_len": MODEL_LEN},
                  f, indent=1)
    return stages, notes


def dataset_table(cases, stages):
    """dataset -> cases available, cases used, requests, images."""
    rows = {}
    row = lambda d: rows.setdefault(d, {"available": set(), "used": set(), "requests": 0, "images": 0})
    for c in cases:
        row(c["dataset"])["available"].add((c["split"], c["task"], str(c["case_id"])))
    for b in stages.values():
        for k in b.keys:
            r = row(k["dataset"])
            task = {"full": "set", "match": "set", "alone": "set"}.get(k["req"], k["req"])
            r["used"].add((k["split"], task, k["case_id"]))
            r["requests"] += 1
            r["images"] += k["images_n"]
    return {d: {"available": len(r["available"] | r["used"]), "used": len(r["used"]), "requests": r["requests"],
                "images": r["images"]} for d, r in sorted(rows.items())}


def summary(builder, tok_s=1200, in_tok_s=20000):
    """Requests, images and estimated tokens per request type. Time assumes a throughput; it is a guess."""
    rows = {}
    for k in builder.keys:
        name = k["req"] if k["arm"] != "repeat" else "repeats"
        r = rows.setdefault(name, {"requests": 0, "images": 0, "est_in": 0, "est_out": 0})
        r["requests"] += 1
        r["images"] += k["images_n"]
        r["est_in"] += k["est_in"]
        r["est_out"] += k["est_out"]
    total = {f: sum(r[f] for r in rows.values()) for f in ("requests", "images", "est_in", "est_out")}
    total["est_minutes"] = round((total["est_out"] / tok_s + total["est_in"] / in_tok_s) / 60, 1)
    rows["total"] = total
    return rows
