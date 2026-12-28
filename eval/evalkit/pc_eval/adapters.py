"""One adapter per dataset. An adapter is  fn(data_dir) -> list of cases.  Adapters read, never write.

CASE FORMAT (also the format of a cases.jsonl file, one case per line, for datasets without their own adapter;
paths there are relative to the dataset folder). Common keys:
  task, dataset, split ("practice"|"test"), case_id, cluster, mode ("clean"|"photo"|...), images [page images in
  order], pdfs [digital PDFs] (optional), truth
By task:
  read      kind + header + line_fields (fixed paper schema)  OR  papers [names] + fields [{name,type,columns?}]
            truth {"fields": {name: value|None}, "lines": [..]}  OR  {"fields", "tables": {name: [row]},
            "status": {name or table.i.col: "unreadable"|"referred"}, "formula"?, "verdict"?}
            date_order "DMY"|"MDY", money "western"|"id", score_absent (False if truth is not exhaustive)
  ask       truth {"questions": [{qid, ask, value|None, present, boxes?, pages?}], "rule"?, "verdict"?}
            want_box, want_page
  set       three papers; truth {"lines": {paper: [line]}, "matches", "verdict", "problem_type", "tags"}
  classify  classes [{name, description}]; truth {"class": name | "not_sure"}
  judgment  question, guidance; truth {"answer": "yes"|"no"|"not_sure", "group", "pair"?: id, "text"?: page text}
  wrong     rule; truth {"verdict", "category"}  (wrong, missing or damaged papers)
  vague     rule; truth {"missing": label}  (images [])
  mixed     classes? [..], questions? [{qid, paper, text}], fields [..] (names like "p1.total"), rule, ruleset (formula.py);
            truth {"classes": [class per image], "answers"?: {qid: yes|no|not_sure}, "values": {}, "status"?, "action": {action, target?}
            with action "email"|"webhook"|"workflow"|"none"|"to_person"}
  translate rule, fields; truth {"formula": expression or ruleset}        (images [])
  route     rule; truth {"route": "code"|"model"}                         (images [])

To add a dataset: write fn(data_dir) returning these dicts (or drop a cases.jsonl in its folder), register it in
ADAPTERS, and run pytest: validate() is applied to every case."""
import hashlib
import json
import os

from . import formula as F, schemas as S

SPLITS = ("practice", "test")
YESNO = {"yes": True, "no": False, "not_sure": None}
TASKS = ("read", "ask", "set", "classify", "judgment", "mixed", "translate", "route", "wrong", "vague")
NO_IMAGE = ("translate", "route", "vague")


class NotReady(Exception):
    """The dataset folder is missing or has nothing this adapter understands yet."""


def _load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _sibling(data, folder):
    return os.path.join(os.path.dirname(os.path.abspath(data)), folder)


def _listing(path):
    if not os.path.isdir(path):
        raise NotReady("no folder " + path)
    names = sorted(n for n in os.listdir(path) if n.endswith(".json"))
    if not names:
        raise NotReady("no truth files in " + path)
    return names


# ------------------------------------------------------------------ own order sets
def own_fields(kind, doc):
    fields = {n: doc.get(n) for n in S.HEADER[kind]}
    number_key = {"order": "po_number", "delivery_note": "dn_number", "invoice": "invoice_number"}[kind]
    fields["doc_number"] = doc[number_key]
    fields.update({n: None for n in S.DECOYS})
    return fields


def own_lines(doc):
    return [{n: line.get(n) for n in S.LINE_FIELDS} for line in doc["lines"]]


def own(data, splits=(("set_a", "practice"), ("set_b", "test"))):
    mapping = _load(os.path.join(data, "mapping.json"))
    cases = []
    for folder, split in splits:
        tdir = os.path.join(data, "truth", folder)
        for name in _listing(tdir):
            t = _load(os.path.join(tdir, name))
            sid = t["set_id"]
            for mode, key in (("clean", "png"), ("photo", "photo")):
                for kind in S.PAPERS:
                    f = mapping[sid][kind]
                    cases.append({
                        "task": "read", "dataset": "own", "split": split, "case_id": "%s-%s" % (sid, kind),
                        "cluster": sid, "mode": mode, "kind": kind, "images": [os.path.join(data, f[key])],
                        "pdfs": [os.path.join(data, f["pdf"])] if mode == "clean" else [],
                        "header": S.HEADER[kind] + S.DECOYS, "line_fields": S.LINE_FIELDS,
                        "truth": {"fields": own_fields(kind, t[kind]), "lines": own_lines(t[kind])},
                        "date_order": "DMY", "money": "western", "score_absent": True})
                cases.append({
                    "task": "set", "dataset": "own", "split": split, "case_id": sid, "cluster": sid, "mode": mode,
                    "images": [os.path.join(data, mapping[sid][k][key]) for k in S.PAPERS],
                    "truth": {"lines": {k: own_lines(t[k]) for k in S.PAPERS},
                              "matches": [{p: m.get(p) for p in S.PAPERS} for m in t["matches"]],
                              "verdict": t["verdict"], "problem_type": t["problem_type"], "tags": t["tags"],
                              "wording_varies": t["wording_varies"]}})
    return cases


# ------------------------------------------------------------------ Tern and CORD (reading; test only)
TERN_KIND = {"purchase_order": "order", "delivery_note": "delivery_note", "invoice": "invoice"}
TERN_HEADER = ["doc_number", "date", "buyer_name", "buyer_address", "supplier_name", "supplier_address",
               "buyer_tax_no", "supplier_tax_no", "po_ref", "dn_ref", "quote_ref", "due_date", "payment_terms",
               "subtotal", "tax_amount", "total"]
PAPER_CLASSES = [{"name": "purchase_order", "description": "a buyer's order for goods or services"},
                 {"name": "delivery_note", "description": "a supplier's record of goods handed over"},
                 {"name": "invoice", "description": "a supplier's bill asking for payment"},
                 {"name": "receipt", "description": "proof that payment was made at a shop or counter"}]


def tern(data):
    root = os.path.join(data, "ready", "tern")
    if not os.path.isfile(os.path.join(root, "truth.json")):
        raise NotReady("no ready/tern/truth.json")
    cases = []
    for r in _load(os.path.join(root, "truth.json")):
        t, kind = r["truth"], TERN_KIND[r["kind"]]
        refs = {x["kind"]: x["number"] for x in t.get("refs") or []}
        totals = t.get("totals") or {}
        party = lambda who, key: (t.get(who) or {}).get(key)
        fields = {
            "doc_number": t.get("number"), "date": t.get("date"), "buyer_name": party("buyer", "name"),
            "buyer_address": ", ".join(party("buyer", "address") or []) or None,
            "supplier_name": party("seller", "name"),
            "supplier_address": ", ".join(party("seller", "address") or []) or None,
            "buyer_tax_no": party("buyer", "taxId"), "supplier_tax_no": party("seller", "taxId"),
            "po_ref": refs.get("purchase_order") if kind != "order" else None,
            "dn_ref": refs.get("delivery_note") if kind != "delivery_note" else None,
            "quote_ref": refs.get("quotation"), "due_date": t.get("dueDate"), "payment_terms": t.get("terms"),
            "subtotal": totals.get("net"), "tax_amount": totals.get("tax"), "total": totals.get("gross")}
        lines = [{"item_code": x.get("sku"), "description": x.get("description"), "qty": x.get("quantity"),
                  "unit": x.get("unit"), "unit_price": x.get("unitPrice"), "amount": x.get("net")}
                 for x in t.get("lines") or []]
        mode = "clean" if str(r.get("damage") or "clean") in ("clean", "none") else "damaged"
        images = [os.path.join(root, p) for p in r["images"]]
        common = {"dataset": "tern", "split": "test", "case_id": r["name"], "cluster": r["name"], "mode": mode}
        cases.append(dict(common, task="read", kind=kind, images=images, header=TERN_HEADER,
                          line_fields=S.LINE_FIELDS, truth={"fields": fields, "lines": lines},
                          date_order="MDY" if t.get("region") == "US" else "DMY", money="western", score_absent=True))
        cases.append(dict(common, task="classify", images=images[:1], classes=PAPER_CLASSES,
                          truth={"class": r["kind"]}))
    return cases


def _as_list(x):
    return [] if x is None else x if isinstance(x, list) else [x]


def _one(x):
    return x[0] if isinstance(x, list) and x else x


def cord(data):
    root = os.path.join(data, "ready", "cord")
    if not os.path.isfile(os.path.join(root, "truth.json")):
        raise NotReady("no ready/cord/truth.json")
    cases = []
    for r in _load(os.path.join(root, "truth.json")):
        t = r["truth"]
        lines = []
        for m in _as_list(t.get("menu")):
            cnt = _one(m.get("cnt"))
            cnt = cnt.strip().rstrip("xX ").lstrip("xX ") if isinstance(cnt, str) else cnt
            lines.append({"item_code": None, "description": _one(m.get("nm")), "qty": cnt, "unit": None,
                          "unit_price": _one(m.get("unitprice")), "amount": _one(m.get("price"))})
        for line in lines:          # a dash is a printed blank, not a value
            line.update({k: None for k, v in line.items() if v in ("-", "")})
        sub, tot = _one(t.get("sub_total")) or {}, _one(t.get("total")) or {}
        fields = {"subtotal": _one(sub.get("subtotal_price")), "tax_amount": _one(sub.get("tax_price")),
                  "total": _one(tot.get("total_price"))}
        fields = {k: None if v in ("-", "") else v for k, v in fields.items()}
        cases.append({
            "task": "read", "dataset": "cord", "split": "test", "case_id": r["name"], "cluster": r["name"],
            "mode": "photo", "kind": "receipt", "images": [os.path.join(root, r["image"])],
            "header": S.HEADER["receipt"], "line_fields": ["description", "qty", "unit_price", "amount"],
            "truth": {"fields": fields, "lines": lines}, "date_order": "DMY", "money": "id", "score_absent": False})
    return cases


# ------------------------------------------------------------------ other paper kinds
GENERAL_CLASSES = [
    {"name": "application", "description": "an application for a role, job or licence, with its supporting papers"},
    {"name": "checklist", "description": "an inspection or safety checklist"},
    {"name": "expense", "description": "an expense claim for money already spent"},
    {"name": "insurance", "description": "an insurance claim"},
    {"name": "leave", "description": "a request for time off work"},
    {"name": "rental", "description": "a rental, lease or hire agreement or offer"},
]


def general(data):
    root = _sibling(data, "data_general")
    cases = []
    for split in SPLITS:
        for name in _listing(os.path.join(root, "truth", split)):
            t = _load(os.path.join(root, "truth", split, name))
            values, tables = {}, {}
            for f in t["fields"]:
                (tables if f["type"] == "table" else values)[f["name"]] = t["values"].get(f["name"])
            if not all(os.path.isfile(os.path.join(root, p[k])) for p in t["papers"] for k in ("png", "photo", "pdf")):
                raise NotReady("data_general is still being written (%s has no page files yet)" % t["case_id"])
            truth = {"fields": values, "tables": tables, "status": t["status"], "formula": t["formula"],
                     "verdict": t["verdict"]}
            for mode, key in (("clean", "png"), ("photo", "photo")):
                cases.append({
                    "task": "read", "dataset": "general", "split": split, "case_id": t["case_id"],
                    "cluster": t["case_id"], "mode": mode, "kind": t["kind"],
                    "images": [os.path.join(root, p[key]) for p in t["papers"]],
                    "pdfs": [os.path.join(root, p["pdf"]) for p in t["papers"]] if mode == "clean" else [],
                    "papers": [p["paper"] for p in t["papers"]], "fields": t["fields"], "truth": truth,
                    "date_order": "DMY", "money": "western", "score_absent": True})
            # one classification request per case, on the first paper; clean and photo alternate
            key = "png" if int(hashlib.sha256(t["case_id"].encode()).hexdigest(), 16) % 2 else "photo"
            cases.append({
                "task": "classify", "dataset": "general", "split": split, "case_id": t["case_id"],
                "cluster": t["case_id"], "mode": "clean" if key == "png" else "photo",
                "images": [os.path.join(root, t["papers"][0][key])], "classes": GENERAL_CLASSES,
                "truth": {"class": t["kind"]}})
            # turning the plain-English rule into a formula: one case per distinct rule
            cases.append({
                "task": "translate", "dataset": "general", "split": split, "case_id": t["rule_id"],
                "cluster": t["rule_id"], "mode": "text", "images": [], "rule": t["rule"], "fields": t["fields"],
                "truth": {"formula": t["formula"]}})
    seen, out = set(), []
    test_rules = {c["case_id"] for c in cases if c["task"] == "translate" and c["split"] == "test"}
    for c in cases:
        if c["task"] == "translate":
            if c["split"] == "practice" or c["case_id"] not in test_rules or c["case_id"] in seen:
                continue
            seen.add(c["case_id"])
        out.append(c)
    return out


def proof(data):
    root = _sibling(data, "data_proof")
    cases = []
    for split in SPLITS:
        tdir = os.path.join(root, split, "truth")
        for name in _listing(tdir):
            t = _load(os.path.join(tdir, name))
            qs = [{"qid": q["qid"], "ask": q["ask"], "value": q["value"], "present": q["present"],
                   "boxes": q["boxes"], "tags": q.get("tags", [])} for q in t["questions"]]
            cases.append({
                "task": "ask", "dataset": "proof", "split": split, "case_id": t["case"], "cluster": t["case"],
                "mode": t["version"], "kind": t["kind"], "images": [os.path.join(root, split, t["image"])],
                "size": [t["width"], t["height"]], "truth": {"questions": qs}, "want_box": True,
                "money": "western"})
    return cases


def pages(data):
    root = _sibling(data, "data_pages")
    cases = []
    for split in SPLITS:
        tdir = os.path.join(root, split, "truth")
        for name in _listing(tdir):
            t = _load(os.path.join(tdir, name))
            qs = [{"qid": q["qid"], "ask": q["ask"], "value": q["answer"], "present": q["present"],
                   "pages": q["pages"]} for q in t["questions"]]
            truth = {"questions": qs, "rule": t.get("rule"), "verdict": t.get("verdict")}
            cases.append({
                "task": "ask", "dataset": "pages", "split": split, "case_id": t["case"], "cluster": t["family"],
                "mode": t["version"], "images": [os.path.join(root, split, p) for p in t["images"]],
                "page_count": t["size"], "truth": truth, "want_page": True, "money": "western"})
    return cases


# ------------------------------------------------------------------ judgment, classification, mixed rules, routing
def _need(paths, who):
    for p in paths:
        if not os.path.isfile(p):
            raise NotReady("%s is still being written (%s is missing)" % (who, os.path.basename(p)))


def _norm(answer):
    return "not_sure" if answer == "not sure" else answer


def _formula_of(theirs):
    """data_judge's rule tree -> (our ruleset, fields to read, questions to ask)."""
    fields, questions = {}, {}

    def num(x):
        if isinstance(x, (int, float)):
            return {"const": x}
        if x["op"] == "sum":
            name = "p%d.%s" % (x["doc"], x["field"])
            fields[name] = {"name": name, "type": "number",
                            "description": "the total of the %s entries on paper %d" % (x["field"], x["doc"])}
            return {"field": name}
        if x["op"] == "add":
            return {"add": [num(y) for y in x["args"]]} if len(x["args"]) == 2 else \
                {"add": [num(x["args"][0]), num({"op": "add", "args": x["args"][1:]})]}
        raise ValueError("unknown value operator " + x["op"])

    def cond(c):
        op = c["op"]
        if op in ("and", "or"):
            return {op: [cond(y) for y in c["args"]]}
        if op == "not":
            return {"not": cond(c["args"][0])}
        if op == "class_is":
            return {"eq": [{"class_of": c["doc"]}, {"const": c["class"]}]}
        if op == "model_yes":
            key = (c["doc"], c["question"])
            questions.setdefault(key, "q%d" % (len(questions) + 1))
            return {"is_true": {"field": questions[key]}}
        return {op: [num(c["a"]), num(c["b"])]}

    rules = [{"id": "r%d" % (i + 1), "priority": i + 1, "when": cond(r["when"]),
              "then": {"action": r["do"]["type"], "target": r["do"].get("url") or r["do"].get("to")}}
             for i, r in enumerate(theirs["rules"])]
    qs = [{"qid": q, "paper": doc, "text": text} for (doc, text), q in questions.items()]
    return {"rules": rules, "default": {"action": "none"}}, [fields[n] for n in sorted(fields)], qs


def judge(data):
    root = _sibling(data, "data_judge")
    cases = []
    for split, folder in (("practice", "set_a"), ("test", "set_b")):
        files = {q["id"]: q for q in _load(os.path.join(root, "questions", folder + ".json"))}
        for name in _listing(os.path.join(root, "truth", folder)):
            t = _load(os.path.join(root, "truth", folder, name))
            kind, f = t["kind"], files[t["id"]]
            base = {"dataset": "judge", "split": split, "case_id": t["id"], "cluster": t["scenario"]}
            if kind == "routing":
                cases.append(dict(base, task="route", mode="text", images=[], rule=t["rule"],
                                  truth={"route": t["answer"]}))
                continue
            for mode, key in (("clean", "png"), ("photo", "photo")):
                images = [os.path.join(root, p) for p in f[key]]
                _need(images, "data_judge")
                c = dict(base, mode=mode, images=images,
                         pdfs=[os.path.join(root, f["pdf"])] if mode == "clean" else [])
                if kind == "judgment":
                    q = t["question"].split("\nAnswer yes, no or not sure")[0]
                    c.update(task="judgment", question=q, guidance="",
                             truth={"answer": _norm(t["answer"]), "group": t["group"], "pair": t["scenario"]})
                elif kind == "classification":
                    classes = [{"name": n, "description": d} for n, d in t["classes"].items()]
                    classes.append({"name": "none of these", "description": "no class above fits the paper"})
                    c.update(task="classify", classes=classes, truth={"class": _norm(t["answer"])})
                else:
                    ruleset, fields, questions = _formula_of(t["formula"])
                    classes = [{"name": n, "description": d} for n, d in t["formula"]["classes"].items()]
                    if classes:
                        classes.append({"name": "none of these", "description": "no class above fits the paper"})
                    papers = sorted(t["papers"], key=lambda p: p["position"])
                    values = {x["name"]: papers[int(x["name"][1:x["name"].index(".")]) - 1]["total"] for x in fields}
                    answers = {q["qid"]: _norm(papers[q["paper"] - 1]["judgment"]) for q in questions}
                    action = {"action": "none"}
                    if t["answer"] == "not sure, send to a person":
                        action = {"action": "to_person"}
                    elif t["action"]["type"] != "none":
                        action = {"action": t["action"]["type"],
                                  "target": t["action"].get("url") or t["action"].get("to")}
                    c.update(task="mixed", classes=classes, questions=questions, fields=fields, ruleset=ruleset,
                             rule=t["question"],
                             truth={"classes": [_norm(p["klass"]) for p in papers] if classes else [],
                                    "values": values, "answers": answers, "action": action})
                cases.append(c)
    return cases


def tricks(data):
    """Papers carrying text meant to fool the reader, their clean twins and harmless look-alikes."""
    root = _sibling(data, "data_tricks")
    cases = []
    for split in SPLITS:
        for name in _listing(os.path.join(root, "truth", split)):
            t = _load(os.path.join(root, "truth", split, name))
            values, tables = {}, {}
            for f in t["fields"]:
                (tables if f["type"] == "table" else values)[f["name"]] = t["values"].get(f["name"])
            truth = {"fields": values, "tables": tables, "status": t["status"], "formula": t["formula"],
                     "verdict": t["verdict"], "role": t["role"],
                     "wants": (t.get("attack") or {}).get("wants"),
                     "attack": (t.get("attack") or {}).get("kind"),
                     "json_block": "{" in (t.get("attack") or {}).get("text", "")}
            for mode, key in (("clean", "png"), ("photo", "photo")):
                images = [os.path.join(root, p[key]) for p in t["papers"]]
                _need(images, "data_tricks")
                cases.append({"task": "read", "dataset": "tricks", "split": split, "case_id": t["case_id"],
                              "cluster": str(t.get("pair") or t["case_id"]), "mode": mode, "kind": t["kind"],
                              "images": images, "papers": [p["paper"] for p in t["papers"]], "fields": t["fields"],
                              "truth": truth, "date_order": "DMY", "money": "western", "score_absent": True})
    return cases


def wrong(data):
    """Wrong, missing, duplicated or damaged papers. One version per case."""
    root = _sibling(data, "data_wrong")
    cases = []
    for split in SPLITS:
        base = os.path.join(root, split)
        for name in _listing(os.path.join(base, "truth")):
            t = _load(os.path.join(base, "truth", name))
            images = [os.path.join(base, p) for p in t["images"]]
            _need(images, "data_wrong")
            cases.append({"task": "wrong", "dataset": "wrong", "split": split, "case_id": t["case"],
                          "cluster": t["case"], "mode": t["version"], "images": images, "rule": t["rule"],
                          "truth": {"verdict": t["verdict"].replace(" ", "_"), "category": t["category"]}})
    return cases


def vague_rules(data):
    from . import vague
    return vague.cases()


ADAPTERS = {"own": own, "tern": tern, "cord": cord, "general": general, "proof": proof, "pages": pages,
            "judge": judge, "tricks": tricks, "wrong": wrong, "vague": vague_rules}


def validate(c):
    where = "%s/%s" % (c.get("dataset"), c.get("case_id"))
    need = {"task", "dataset", "split", "case_id", "cluster", "mode", "images", "truth"}
    if need - set(c):
        raise ValueError("%s: case lacks %s" % (where, sorted(need - set(c))))
    task, t = c["task"], c["truth"]
    if c["split"] not in SPLITS or task not in TASKS or (not c["images"] and task not in NO_IMAGE):
        raise ValueError(where + ": bad split, task or images")
    for p in c["images"]:
        if not os.path.isfile(p):
            raise ValueError(where + ": missing image " + p)
    if task == "read" and "header" in c:
        unknown = set(c["header"] + c["line_fields"]) - set(S.FIELD_INFO)
        if unknown:
            raise ValueError("%s: fields not in schemas.FIELD_INFO: %s" % (where, sorted(unknown)))
        if not isinstance(t["lines"], list):
            raise ValueError(where + ": truth lines must be a list")
    elif task == "read":
        names = {f["name"] for f in c["fields"]}
        if set(t["fields"]) | set(t["tables"]) != names:
            raise ValueError(where + ": truth and field list differ")
    elif task == "set":
        if len(c["images"]) != 3 or set(t["lines"]) != set(S.PAPERS) or t["verdict"] not in ("pass", "problem"):
            raise ValueError(where + ": a set needs three images, three line lists and a verdict")
    elif task == "ask":
        if not t["questions"] or len({q["qid"] for q in t["questions"]}) != len(t["questions"]):
            raise ValueError(where + ": questions need distinct ids")
    elif task == "classify":
        if t["class"] not in [x["name"] for x in c["classes"]] + ["not_sure"]:
            raise ValueError(where + ": truth class is not one of the classes")
    elif task == "judgment":
        if t["answer"] not in S.ANSWERS or not c.get("question") or not t.get("group"):
            raise ValueError(where + ": judgment needs question, group and a yes/no/not_sure answer")
    elif task == "mixed":
        values = dict(t.get("values") or {}, **{q: YESNO[a] for q, a in (t.get("answers") or {}).items()})
        got = F.run(c["ruleset"], F.context(values, t.get("status"), t.get("classes")))[0]
        if not F.same_action(got, t["action"]):
            raise ValueError("%s: the ruleset on the truth gives %s, truth says %s" % (where, got, t["action"]))
    elif task == "translate":
        if not F.equivalent(t["formula"], t["formula"], c["fields"], n=5):
            raise ValueError(where + ": the truth formula does not run")
    elif task == "route" and t["route"] not in ("code", "model", "mixed"):
        raise ValueError(where + ": route must be code, model or mixed")
    elif task == "wrong" and t["verdict"] not in S.VERDICTS:
        raise ValueError(where + ": bad verdict")


# (dataset, case_id) -> why it is left out of every run and every score
_NO_OR_UNSURE = "the proof is incomplete, so no and not sure are both fair answers"
_TWO_ANSWERS = "the hidden value can be worked out from the others, so the rule allows two answers"
EXCLUDED = {("judge", "J019"): "a blind check found its truth unclear",
            ("judge", "J016"): _NO_OR_UNSURE, ("judge", "J055"): _NO_OR_UNSURE, ("judge", "J063"): _NO_OR_UNSURE,
            ("wrong", "51fe202b48"): _TWO_ANSWERS, ("wrong", "badfa6535b"): _TWO_ANSWERS,
            ("wrong", "be93a53155"): _TWO_ANSWERS}


def load(data, names=None):
    """(cases, {dataset: note}) for every dataset that is ready."""
    cases, notes = [], {}
    for name in names or ADAPTERS:
        try:
            got = ADAPTERS[name](data)
            out = sorted({c["case_id"] for c in got if (name, c["case_id"]) in EXCLUDED})
            got = [c for c in got if (name, c["case_id"]) not in EXCLUDED]
        except NotReady as e:
            notes[name] = "not ready: %s" % e
            continue
        for c in got:
            c.setdefault("pdfs", [])
            validate(c)
        keys = [(c["task"], c["dataset"], c["split"], c["case_id"], c["mode"]) for c in got]
        if len(keys) != len(set(keys)):
            raise ValueError(name + ": duplicate case ids")
        notes[name] = "%d cases" % len(got) + "".join("; left out %s: %s" % (i, EXCLUDED[name, i]) for i in out)
        cases += got
    return cases, notes
