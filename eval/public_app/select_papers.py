"""Picks the test papers with a fixed seed and writes selection.json and truth.json. Looks at the answer files only,
never at a model result. usage: python -I select_papers.py WORK_DIR   (WORK_DIR as made by prepare.py download)"""
import collections, json, pathlib, random, re, sys

SEED = 20261229
# Good and bad order sets. "edited" sets: see NEUTRAL in prepare.py.
ORDERS = {"exact_match": 8, "within_tolerance_match": 6, "short_shipment_properly_billed": 6,
          "short_shipment_overbilled": 8, "unit_price_hike": 5, "unapproved_freight_or_surcharge": 4,
          "invoice_math_or_tax_error": 5, "unordered_line_item": 4, "wrong_po_or_vendor_mismatch": 4}
EDITED = {"short_shipment_properly_billed", "short_shipment_overbilled"}
LEFT_OUT = {"over_shipment_billed": "delivery note stamped OVERAGE FLAGGED", "damaged_rejected_goods":
            "delivery note stamped DAMAGED GOODS REJECTED", "duplicate_invoice": "second bill stamped SECOND SUBMISSION / COPY",
            "missing_warehouse_receipt": "no delivery note at all: too easy to tell us anything"}
GATE_CASE = "CASE_0007"      # from the train split: checks the machine, is never scored
RECEIPTS = {"pass": 15, "problem": 15}
CORD_USED_SEED = 20261228    # eval/data/scripts/ready.py read 50 of the 100 receipts; those are not used again
HERE = pathlib.Path(__file__).resolve().parent


def jsonl(path):
    return [json.loads(l) for l in open(path, encoding="utf-8")]


def order_truth(c):
    t = json.loads(c["ground_truth_json"])
    po, note, bill = t["purchase_order"], t["warehouse_receipt"], t["invoice"]
    row = lambda names: lambda l: {new: l[old] for new, old in names.items()}
    return {
        "cells": {"order.number": po["po_number"], "order.supplier": po["vendor"]["name"], "order.freight": po["freight"],
                  "note.order_number": note["po_number"], "bill.order_number": bill["po_number"],
                  "bill.supplier": bill["vendor"]["name"], "bill.subtotal": bill["subtotal"], "bill.tax": bill["tax"],
                  "bill.freight": bill["freight"], "bill.total": bill["total"]},
        "tables": {"order.items": list(map(row({"item": "description", "qty": "qty", "price": "unit_price"}), po["lines"])),
                   "note.items": list(map(row({"item": "description", "accepted": "qty_accepted"}), note["lines"])),
                   "bill.items": list(map(row({"item": "description", "qty": "qty", "price": "unit_price",
                                               "amount": "line_total"}), bill["lines"]))},
        # Row numbers of the same item. The codes are the same on all papers, the wording is not.
        "matches": {k: [[i for i, o in enumerate(p["lines"]) if o["sku"] == l["sku"]] for l in bill["lines"]]
                    for k, p in (("order.items", po), ("note.items", note))},
        "order_total": po["total"]}


def order_set(c, scenario):
    files = {"order": c["po_file"], "note": c["grn_file"], "bill": c["invoice_file"]}
    return {"id": c["case_id"], "workflow": "orders", "scenario": scenario, "edited": scenario in EDITED,
            "expected": "pass" if c["tolerance_verdict"].startswith("APPROVED") else "problem", "files": files}


def number(text):
    """A printed Indonesian amount as a number, or None. A last group of two digits is cents."""
    t = re.sub(r"[^\d.,-]", "", str(text)).strip(".,")
    if not re.fullmatch(r"-?\d+([.,]\d{3})*([.,]\d{2})?|-?\d{1,3}([.,]\d{3})+", t):
        return None
    cents = re.search(r"[.,](\d{2})$", t)
    whole = re.sub(r"[.,]", "", t[:cents.start()] if cents else t)
    return int(whole) + (int(cents[1]) / 100 if cents else 0)


def receipt(gt):
    """(truth, None) or (None, why it cannot be used). The rule looks at the item amounts and the total only."""
    menu, total = gt.get("menu") or [], (gt.get("total") or {}).get("total_price")
    menu = [menu] if isinstance(menu, dict) else menu
    if not isinstance(total, str) or number(total) is None:
        return None, "no single total in the answers"
    rows = []
    for m in menu:
        subs = m.get("sub") or []
        if any(number(s.get("price") or "0") != 0 for s in ([subs] if isinstance(subs, dict) else subs)):
            return None, "extras with a price of their own"
        if m.get("discountprice"):
            return None, "a discount on one item"
        if not isinstance(m.get("nm"), str) or not isinstance(m.get("price"), str) or number(m["price"]) is None:
            return None, "an item without a name or a price"
        if number(m["price"]) == 0:
            return None, "an item of 0: the papers and the answers do not agree on whether it is an item"
        rows.append({"item": m["nm"], "amount": number(m["price"])})
    if not rows:
        return None, "no items"
    return {"cells": {"receipt.total": number(total)}, "tables": {"receipt.items": rows},
            "printed": [total] + [m["price"] for m in menu]}, None


def main(work):
    import pyarrow.parquet as pq
    r = random.Random(SEED)
    cases = collections.defaultdict(list)
    for c in jsonl(work / "twm/data/cases_test.jsonl"):
        if c["scenario"] not in EDITED or c["grn_file"].endswith(".docx"):   # only a Word file can be edited cleanly
            cases[c["scenario"]].append(c)
    sets, truth = [], {}
    for scenario, n in ORDERS.items():
        for c in r.sample(sorted(cases[scenario], key=lambda c: c["case_id"]), n):
            sets.append(order_set(c, scenario)); truth[c["case_id"]] = order_truth(c)
    gate = next(c for c in jsonl(work / "twm/data/cases_train.jsonl") if c["case_id"] == GATE_CASE)
    truth[GATE_CASE] = order_truth(gate)

    table = pq.read_table(work / "cord/test.parquet", columns=["ground_truth"]).column("ground_truth")
    used = set(random.Random(CORD_USED_SEED).sample(range(100), 50))
    usable, refused = {"pass": [], "problem": []}, {}
    for i in sorted(set(range(100)) - used):
        t, why = receipt(json.loads(table[i].as_py())["gt_parse"])
        if why:
            refused[i] = why
        else:
            same = abs(sum(x["amount"] for x in t["tables"]["receipt.items"]) - t["cells"]["receipt.total"]) < 1e-6
            usable["pass" if same else "problem"].append((i, t))
    for expected, n in RECEIPTS.items():
        for i, t in sorted(r.sample(usable[expected], n)):
            sets.append({"id": f"CORD_{i:03}", "workflow": "receipts", "scenario": "items add up" if expected == "pass" else
                         "items do not add up", "edited": False, "expected": expected, "files": {"receipt": f"row {i}"}})
            truth[f"CORD_{i:03}"] = t
    out = {"seed": SEED, "gate": order_set(gate, gate["scenario"]), "sets": sets, "left_out_scenarios": LEFT_OUT,
           "receipts_that_could_be_used": {k: len(v) for k, v in usable.items()},
           "receipts_refused": {str(k): v for k, v in refused.items()}}
    (HERE / "selection.json").write_text(json.dumps(out, indent=1) + "\n")
    (HERE / "truth.json").write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in truth.items()) + "\n}\n")
    print(collections.Counter((s["workflow"], s["expected"]) for s in sets), out["receipts_that_could_be_used"], refused)


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve())
