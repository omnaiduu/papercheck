"""Field lists and the JSON schemas sent as response_format. Every value is a cell {status, value}."""

STATUSES = ["found", "missing", "unreadable", "ambiguous"]

# name -> (type, plain description used by the 'desc' prompt variant)
FIELD_INFO = {
    "doc_number": ("code", "this paper's own number"),
    "date": ("date", "the date this paper was issued"),
    "buyer_name": ("text", "the organisation that is buying"),
    "buyer_address": ("address", "the buyer's address"),
    "supplier_name": ("text", "the organisation that is selling"),
    "supplier_address": ("address", "the supplier's address"),
    "delivery_date": ("date", "the date delivery is wanted by"),
    "payment_terms": ("text", "when or how payment is due, as worded on the paper"),
    "quote_ref": ("code", "number of the supplier's quotation this order follows"),
    "po_ref": ("code", "number of the purchase order this paper refers to"),
    "dn_ref": ("code", "number of the delivery note this paper refers to"),
    "due_date": ("date", "the date payment is due"),
    "vehicle_no": ("code", "registration number of the delivery vehicle"),
    "buyer_tax_no": ("code", "the buyer's tax registration number"),
    "supplier_tax_no": ("code", "the supplier's tax registration number"),
    "tax_rate": ("number", "tax rate as the percent number: 18 for 18%, not 0.18"),
    "subtotal": ("money", "total before tax"),
    "tax_amount": ("money", "tax amount in money"),
    "total": ("money", "final total including tax"),
    "signed": ("bool", "true or false: false when the signature space is empty"),
    "remark": ("text", "handwritten remark added to the paper, copied word for word"),
    "warranty_period": ("text", "warranty period offered for the goods"),
    "bank_account": ("code", "bank account number to pay into"),
    "item_code": ("code", "item or part code printed in the line"),
    "description": ("desc", "item description, copied as printed"),
    "qty": ("number", "quantity"),
    "unit": ("unit", "unit of the quantity"),
    "unit_price": ("money", "price for one unit"),
    "amount": ("money", "line amount"),
}
JSON_TYPE = {"money": "number", "number": "number", "bool": "boolean"}
LINE_FIELDS = ["item_code", "description", "qty", "unit", "unit_price", "amount"]
CHECK_LINE_FIELDS = ["description", "qty", "unit_price", "amount"]
# Asked for on every own-set paper although never printed: a found value here is made up.
DECOYS = ["warranty_period", "bank_account"]
HEADER = {
    "order": ["doc_number", "date", "buyer_name", "buyer_address", "supplier_name", "supplier_address", "delivery_date",
              "payment_terms", "quote_ref", "buyer_tax_no", "supplier_tax_no", "tax_rate", "subtotal", "tax_amount", "total"],
    "delivery_note": ["doc_number", "date", "buyer_name", "buyer_address", "supplier_name", "supplier_address", "po_ref",
                      "vehicle_no", "supplier_tax_no", "signed", "remark"],
    "invoice": ["doc_number", "date", "buyer_name", "buyer_address", "supplier_name", "supplier_address", "po_ref",
                "dn_ref", "due_date", "buyer_tax_no", "supplier_tax_no", "tax_rate", "subtotal", "tax_amount", "total"],
    "receipt": ["subtotal", "tax_amount", "total"],
}
PAPERS = ["order", "delivery_note", "invoice"]
PAPER_WORDS = {"order": "purchase order", "delivery_note": "delivery note", "invoice": "bill (invoice)", "receipt": "receipt"}


def obj(props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def cell(name, quoted=False):
    kind = FIELD_INFO[name][0]
    props = {"printed": {"type": ["string", "null"]}} if quoted else {}
    props["status"] = {"type": "string", "enum": STATUSES}
    props["value"] = {"type": [JSON_TYPE.get(kind, "string"), "null"]}
    return obj(props)


def lines(names, quoted=False):
    return {"type": "array", "items": obj({n: cell(n, quoted) for n in names})}


def read_schema(header, line_fields, quoted=False, transcript=False, lines_first=False):
    props = {"transcript": {"type": "string"}} if transcript else {}
    parts = [("fields", obj({n: cell(n, quoted) for n in header})), ("lines", lines(line_fields, quoted))]
    props.update(reversed(parts) if lines_first else parts)      # property order is the order it is written in
    return obj(props)


# minimum is enforced by xgrammar, vLLM's default structured-output backend (read in its source, not tried on 0.35)
_IDX = {"anyOf": [{"type": "integer", "minimum": 1}, {"type": "null"}]}


def match_row(sure=False, why=False):
    props = {"why": {"type": "string"}} if why else {}
    props.update({p: _IDX for p in PAPERS})
    if sure:
        props["sure"] = {"type": "boolean"}
    return obj(props)


def match_schema(why=False):
    return obj({"matches": {"type": "array", "items": match_row(why=why)}})


def full_schema(why=False):
    props = {p: obj({"lines": lines(CHECK_LINE_FIELDS)}) for p in PAPERS}
    props["matches"] = {"type": "array", "items": match_row(sure=True, why=why)}
    return obj(props)


VERDICTS = ["pass", "problem", "not_sure"]
ANSWERS = ["yes", "no", "not_sure"]
NULLABLE_STR = {"type": ["string", "null"]}
GEN_TYPES = {"money": "number", "integer": "number", "number": "number", "boolean": "boolean"}


def typed_cell(kind, quoted=False):
    props = {"printed": {"type": ["string", "null"]}} if quoted else {}
    props["status"] = {"type": "string", "enum": STATUSES}
    props["value"] = {"type": [GEN_TYPES.get(kind, "string"), "null"]}
    return obj(props)


def typed_read_schema(fields, quoted=False, lines_first=False):
    """Schema for a user-defined field list: [{name, type, columns?}]."""
    scalars = {f["name"]: typed_cell(f["type"], quoted) for f in fields if f["type"] != "table"}
    tables = {f["name"]: {"type": "array", "items": obj({c: typed_cell(t, quoted) for c, t in f["columns"].items()})}
              for f in fields if f["type"] == "table"}
    parts = [("fields", obj(scalars)), ("tables", obj(tables))]
    return obj(dict(reversed(parts) if lines_first else parts))


def ask_schema(questions, page=False, box=False, verdict=False, quoted=False):
    out = {}
    for q in questions:
        props = {"printed": NULLABLE_STR} if quoted else {}
        props["status"] = {"type": "string", "enum": STATUSES}
        props["value"] = NULLABLE_STR
        if page:
            props["page"] = {"type": ["integer", "null"]}
        if box:
            props["box"] = {"type": ["array", "null"], "items": {"type": "number"}}
        out[q["qid"]] = obj(props)
    top = {"answers": obj(out)}
    if verdict:
        top["verdict"] = {"type": "string", "enum": VERDICTS}
    return obj(top)


def judge_schema():
    return obj({"verdict": {"type": "string", "enum": VERDICTS}})


def classify_schema(names, before=()):
    props = {}
    if "cues" in before:
        props["cues"] = {"type": "array", "items": {"type": "string"}}
    if "reason" in before:
        props["reason"] = {"type": "string"}
    props["class"] = {"type": "string", "enum": list(names) + ["not_sure"]}
    return obj(props)


def judgment_schema(evidence_first=False, restate=False):
    answer = {"answer": {"type": "string", "enum": ANSWERS}}
    proof = {"evidence": {"type": "array", "items": {"type": "string"}}, "reason": {"type": "string"}}
    props = {"guidance_restated": {"type": "string"}} if restate else {}
    props.update(dict(proof, **answer) if evidence_first else dict(answer, **proof))
    return obj(props)


def mixed_schema(classes, fields, questions=()):
    props = {}
    if classes:
        names = [c["name"] for c in classes] + ["not_sure"]
        props["papers"] = {"type": "array", "items": obj({"class": {"type": "string", "enum": names}})}
    if questions:
        props["answers"] = obj({q["qid"]: {"type": "string", "enum": ANSWERS} for q in questions})
    props["values"] = obj({f["name"]: typed_cell(f["type"]) for f in fields})
    return obj(props)


def route_schema():
    return obj({"route": {"type": "string", "enum": ["code", "model", "mixed"]}, "reason": {"type": "string"}})


def vague_schema(missing):
    return obj({"needs_question": {"type": "boolean"}, "missing": {"type": "string", "enum": missing},
                "question": {"type": "string"}})
