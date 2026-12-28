"""Page layouts. A1/A2 are used only for set_a (practice), B1-B4 only for set_b (test)."""
import base64, html, pathlib, random

FONT = base64.b64encode((pathlib.Path(__file__).parent / "assets" / "caveat.woff2").read_bytes()).decode()
e = html.escape

# label synonyms per layout. check.py keeps its own independent list.
L = {
 "A1": dict(po="Order Number", dn="Challan No", inv="Bill No", date="Date", po_ref="Your Order No", dn_ref="Challan Ref",
            delivery_date="Required By", payment_terms="Payment Terms", quote_ref="Quotation No", vehicle_no="Vehicle No",
            due_date="Payment Due", supplier_tax_no="Supplier GSTIN", buyer_tax_no="Customer GSTIN", code="Item Code",
            t_order="PURCHASE ORDER", t_dn="DELIVERY CHALLAN", t_inv="TAX INVOICE", sub="Sub Total", total="Grand Total",
            sup="Supplier", buy="Buyer"),
 "A2": dict(po="PO Number", dn="Delivery Note No", inv="Invoice Number", date="Dated", po_ref="Against Order", dn_ref="Delivery Note Ref",
            delivery_date="Delivery Needed On", payment_terms="Terms of Payment", quote_ref="Your Quote", vehicle_no="Truck Reg.",
            due_date="Pay By", supplier_tax_no="Vendor Tax ID", buyer_tax_no="Client Tax ID", code="Code",
            t_order="Purchase Order", t_dn="Delivery Note", t_inv="Invoice", sub="Net Amount", total="Amount Payable",
            sup="Vendor", buy="Client"),
 "B1": dict(po="PO No", dn="DN No", inv="Invoice No", date="Date", po_ref="PO Ref", dn_ref="DN Ref",
            delivery_date="Deliver By", payment_terms="Payment Terms", quote_ref="Quote Ref", vehicle_no="Vehicle No",
            due_date="Due Date", supplier_tax_no="Supplier Tax No", buyer_tax_no="Buyer Tax No", code="Code",
            t_order="PURCHASE ORDER", t_dn="DELIVERY NOTE", t_inv="INVOICE", sub="Subtotal", total="Total",
            sup="Supplier", buy="Bill To"),
 "B2": dict(po="Order No.", dn="Challan Number", inv="Tax Invoice No.", date="Date of Issue", po_ref="Order Reference", dn_ref="Challan Reference",
            delivery_date="Expected Delivery", payment_terms="Credit Terms", quote_ref="Quotation Ref.", vehicle_no="Lorry No.",
            due_date="Due On", supplier_tax_no="Seller VAT ID", buyer_tax_no="Purchaser VAT ID", code="Part No.",
            t_order="Purchase Order", t_dn="Delivery Challan", t_inv="Tax Invoice", sub="Taxable Value", total="Grand Total",
            sup="Seller", buy="Purchaser"),
 "B3": dict(po="Order #", dn="Note #", inv="Invoice #", date="Issued", po_ref="Customer PO", dn_ref="Delivery Ref",
            delivery_date="Ship By", payment_terms="Terms", quote_ref="Per Quotation", vehicle_no="Van / Truck",
            due_date="Payable By", supplier_tax_no="Supplier Reg. No", buyer_tax_no="Customer Reg. No", code="SKU",
            t_order="Purchase Order", t_dn="Delivery Note", t_inv="Invoice", sub="Goods Value", total="Total Due",
            sup="From", buy="Customer"),
 "B4": dict(po="P.O. NUMBER", dn="D.C. NUMBER", inv="BILL NUMBER", date="DATE", po_ref="P.O. REFERENCE", dn_ref="D.C. REFERENCE",
            delivery_date="DELIVERY DATE", payment_terms="PAY TERMS", quote_ref="QUOTE NUMBER", vehicle_no="VEHICLE",
            due_date="DUE BY", supplier_tax_no="SUPPLIER TIN", buyer_tax_no="BUYER TIN", code="ITEM NO",
            t_order="PURCHASE ORDER", t_dn="DELIVERY CHALLAN", t_inv="BILL OF SUPPLY / INVOICE", sub="SUB TOTAL", total="NET PAYABLE",
            sup="SUPPLIER", buy="BUYER"),
}
HAS_CODE = {"A1": True, "A2": False, "B1": False, "B2": True, "B3": False, "B4": True}
DATE_FMT = {"A1": "%d-%b-%Y", "A2": "%B %d, %Y", "B1": "%d %b %Y", "B2": "%d-%b-%Y", "B3": "%B %d, %Y", "B4": "%Y-%m-%d"}
COLS = {"A1": ["sno","code","desc","qty","unit","rate","amount"], "A2": ["sno","desc","qty","unit","rate","amount"],
        "B1": ["sno","desc","qty","unit","rate","amount"], "B2": ["sno","code","desc","unit","qty","rate","amount"],
        "B3": ["sno","desc","qty","unit","rate","amount"], "B4": ["sno","desc","code","qty","unit","rate","amount"]}

BASE = """<!doctype html><html><head><meta charset="utf-8"><title>Document</title><style>
@font-face{font-family:Hand;src:url(data:font/woff2;base64,%s) format('woff2')}
@page{size:794px 1123px;margin:0}
*{box-sizing:border-box;margin:0;padding:0;font-variant-ligatures:none}
body{width:794px;height:1122px;overflow:hidden;position:relative;color:#151515;background:#fff;font-size:12px;line-height:1.45}
table{border-collapse:collapse;width:100%%}
th,td{padding:5px 5px;text-align:left;vertical-align:top;white-space:nowrap}
.r{text-align:right}
.k{color:#444}
.meta div{white-space:nowrap}
.hand{font-family:Hand;color:#1b2f8a;font-size:21px;line-height:1.1}
.sigbox{height:52px;position:relative}
%s
</style></head><body>%s</body></html>"""

CSS = {
"A1": """body{font-family:'Liberation Sans'}.band{background:#23343d;color:#fff;padding:22px 34px;display:flex;justify-content:space-between;align-items:center}
.band h1{font-size:21px}.band h2{font-size:17px;color:#cfe3ea}.wrap{padding:20px 34px}.top{display:flex;justify-content:space-between;gap:20px;margin-bottom:18px}
.items th{background:#dfe8ec;font-size:11px}.items td{border-bottom:1px solid #c4ced3}.tot{margin:14px 0 0 auto;width:290px}.tot td{padding:3px 6px}
.foot{display:flex;gap:30px;margin-top:40px}.foot>div{flex:1;border-top:1px solid #777;padding-top:5px;min-height:80px}""",
"A2": """body{font-family:'DejaVu Serif';font-size:11.5px}.wrap{padding:30px 36px}h1{text-align:center;font-size:20px}h2{text-align:center;font-size:14px;margin:3px 0 12px;font-weight:normal}
.mt td{border:1px solid #555;padding:4px 8px}.box{display:flex;gap:14px;margin:14px 0}.box>div{flex:1;border:1px solid #555;border-radius:8px;padding:8px 10px}
.items th,.items td{border:1px solid #333}.tot{margin:12px 0 0 auto;width:300px}.tot td{border:1px solid #333}
.foot{display:flex;gap:14px;margin-top:30px}.foot>div{flex:1;border:1px solid #555;border-radius:8px;padding:8px;min-height:92px}""",
"B1": """body{font-family:'Liberation Sans';font-size:12.5px}.wrap{padding:36px 40px}.top{display:flex;justify-content:space-between}
h1{font-size:19px;color:#173f6b}h2{font-size:24px;color:#173f6b;text-align:right}.meta{border:1.5px solid #173f6b;padding:7px 12px;margin-top:8px;width:270px;margin-left:auto}
.parties{display:flex;gap:30px;margin:20px 0}.parties>div{flex:1}.items th{border-bottom:2px solid #173f6b}.items tbody tr:nth-child(even){background:#eef3f8}
.tot{margin:14px 0 0 auto;width:280px}.tot tr:last-child{font-weight:bold;border-top:2px solid #173f6b}
.foot{display:flex;gap:24px;margin-top:36px}.foot>div{flex:1;border:1px solid #999;padding:8px;min-height:94px}""",
"B2": """body{font-family:'Liberation Serif';font-size:13px}.wrap{padding:28px 34px}h1{text-align:center;font-size:25px}.addr{text-align:center}
.rule{border-top:4px double #000;margin:8px 0}h2{text-align:center;font-size:16px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 18px;margin:10px 0;padding:8px 0;border-bottom:1px solid #000}
.parties{margin-bottom:10px}.items th,.items td{border:1px solid #000;font-size:12.5px;padding:4px 5px}.tot{margin:0 0 0 auto;width:290px}.tot td{border:1px solid #000}
.foot{display:flex;margin-top:34px}.foot>div{flex:1;border:1px solid #000;padding:8px;min-height:94px}""",
"B3": """body{font-family:'DejaVu Sans';font-size:11px}.side{position:absolute;left:0;top:0;width:196px;height:1122px;background:#f0ece3;padding:28px 14px}
.side h1{font-size:15px;line-height:1.25;margin-bottom:4px}.side .lab{margin-top:13px;font-size:9.5px;color:#666}.main{margin-left:196px;padding:30px 16px}
h2{font-size:26px;font-weight:normal;margin-bottom:22px;color:#6a4b16}.items th{border-bottom:1.5px solid #6a4b16;font-size:10px}.items td{border-bottom:1px solid #e3dccd;font-size:10.5px;padding:6px 4px}
.tot{margin:16px 0 0 auto;width:250px}.tot td{padding:3px 4px}.foot{margin-top:34px}.foot>div{border:1px dashed #8a7a58;padding:8px;margin-bottom:12px;min-height:76px}""",
"B4": """body{font-family:'DejaVu Sans Mono';font-size:10.5px}.wrap{padding:30px 28px}h1{font-size:15px}h2{font-size:13px;border-top:1px dashed #000;border-bottom:1px dashed #000;padding:4px 0;margin:10px 0;text-align:center}
.cols{display:flex;justify-content:space-between;gap:12px}.items th{border-bottom:1px dashed #000}.items td{padding:4px 4px}.items th{padding:4px}.items{border-bottom:1px dashed #000}
.tot{margin:10px 0 0 auto;width:280px}.tot td{padding:2px 4px}.foot{display:flex;gap:20px;margin-top:40px}.foot>div{flex:1;border-top:1px dashed #000;padding-top:6px;min-height:90px}""",
}

def signature(seed):
    r = random.Random(seed)
    x, pts = 8.0, "M8 %d" % r.randint(22, 34)
    for _ in range(r.randint(5, 8)):
        x1, x2, x3 = x + r.uniform(2, 14), x + r.uniform(-6, 16), x + r.uniform(12, 24)
        pts += f" C{x1:.1f} {r.uniform(0,20):.1f} {x2:.1f} {r.uniform(24,46):.1f} {x3:.1f} {r.uniform(14,34):.1f}"
        x = x3
    pts += f" q{r.uniform(10,30):.1f} {r.uniform(-8,8):.1f} {r.uniform(-60,-30):.1f} {r.uniform(6,14):.1f}"
    return f'<svg width="200" height="48" viewBox="0 0 200 48"><path d="{pts}" fill="none" stroke="#1b2f8a" stroke-width="1.6"/></svg>'

def render(layout, p):
    """p: dict(kind, head(name,addr), other(name,addr), meta[(key,value)], tax[(key,value)], rows[dict], tot[(label,value)], remark, signed, seed)"""
    lab = L[layout]; kind = p["kind"]
    title = lab[{"order":"t_order","delivery_note":"t_dn","invoice":"t_inv"}[kind]]
    meta = [(lab[k], v) for k, v in p["meta"] if v is not None]
    head_tax = [(lab[k], v) for k, v in p["head_tax"] if v is not None]
    other_tax = [(lab[k], v) for k, v in p["other_tax"] if v is not None]
    cols = COLS[layout]
    if kind == "delivery_note":
        cols = [c for c in cols if c not in ("rate", "amount")]
    names = dict(sno="S.No", code=lab["code"], desc="Description", qty="Qty", unit="Unit", rate="Rate", amount="Amount")
    num = {"qty", "rate", "amount"}
    th = "".join(f'<th class="{"r" if c in num else ""}">{e(names[c])}</th>' for c in cols)
    trs = "".join("<tr>" + "".join(f'<td class="{"r" if c in num else ""}">{e(str(r[c]))}</td>' for c in cols) + "</tr>" for r in p["rows"])
    items = f'<table class="items"><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table>'
    tot = ""
    if p["tot"]:
        tot = '<table class="tot">' + "".join(f'<tr><td>{e(a)}</td><td class="r">{e(b)}</td></tr>' for a, b in p["tot"]) + "</table>"
    hname, haddr = p["head"]; oname, oaddr = p["other"]
    # the company in the letterhead issued the paper; "other" is the counterparty
    olabel = lab["sup"] if kind == "order" else lab["buy"]
    kv = lambda pairs: "".join(f'<div><span class="k">{e(a)}:</span> {e(b)}</div>' for a, b in pairs)
    other = f'<div><b>{e(olabel)}</b></div><div>{e(oname)}</div><div>{e(oaddr)}</div>{kv(other_tax)}'
    foot = ""
    if kind == "delivery_note":
        rem = ""
        if p["remark"]:
            rng = random.Random(p["seed"] + 5)
            rem = f'<div class="hand" style="margin:{rng.randint(4,10)}px 0 0 {rng.randint(2,16)}px;white-space:normal">{e(p["remark"])}</div>'
        sig = signature(p["seed"]) if p["signed"] else ""
        foot = f'<div class="foot"><div><b>Remarks</b>{rem}</div><div><b>Receiver\'s signature</b><div class="sigbox">{sig}</div></div></div>'
    elif kind == "order":
        foot = f'<div class="foot"><div>Please supply the goods listed above and quote this order on your papers.</div><div><b>For {e(hname)}</b><div class="sigbox">{signature(p["seed"])}</div>Authorised signatory</div></div>'
    else:
        foot = f'<div class="foot"><div>Amounts are in INR. Goods once accepted are billed at the rates shown.</div><div><b>For {e(hname)}</b><div class="sigbox">{signature(p["seed"])}</div>Authorised signatory</div></div>'
    cur = "<div style='margin-top:6px'>All amounts in INR</div>" if kind == "order" else ""
    if layout == "A1":
        body = f'<div class="band"><div><h1>{e(hname)}</h1><div>{e(haddr)}</div></div><h2>{e(title)}</h2></div><div class="wrap"><div class="top"><div>{other}</div><div class="meta">{kv(meta+head_tax)}</div></div>{items}{tot}{cur}{foot}</div>'
    elif layout == "A2":
        cells = meta + head_tax
        rows = "".join("<tr>" + "".join(f'<td><span class="k">{e(a)}:</span> {e(b)}</td>' for a, b in cells[i:i+2]) + "</tr>" for i in range(0, len(cells), 2))
        body = f'<div class="wrap"><h1>{e(hname)}</h1><h2>{e(haddr)}</h2><h2><b>{e(title)}</b></h2><table class="mt">{rows}</table><div class="box"><div>{other}</div></div>{items}{tot}{cur}{foot}</div>'
    elif layout == "B1":
        body = f'<div class="wrap"><div class="top"><div><h1>{e(hname)}</h1><div>{e(haddr)}</div>{kv(head_tax)}</div><div><h2>{e(title)}</h2><div class="meta">{kv(meta)}</div></div></div><div class="parties"><div>{other}</div></div>{items}{tot}{cur}{foot}</div>'
    elif layout == "B2":
        body = f'<div class="wrap"><h1>{e(hname)}</h1><div class="addr">{e(haddr)}</div><div class="rule"></div><h2>{e(title)}</h2><div class="meta">{kv(meta+head_tax)}</div><div class="parties">{other}</div>{items}{tot}{cur}{foot}</div>'
    elif layout == "B3":
        side = "".join(f'<div class="lab">{e(a)}</div><div>{e(b)}</div>' for a, b in meta + head_tax)
        oside = "".join(f'<div class="lab">{e(a)}</div><div>{e(b)}</div>' for a, b in other_tax)
        short_addr = "".join(f"<div>{e(x.strip())}</div>" for x in haddr.split(","))
        oaddr_l = "".join(f"<div>{e(x.strip())}</div>" for x in oaddr.split(","))
        body = f'<div class="side"><h1>{e(hname)}</h1>{short_addr}{side}<div class="lab">{e(olabel)}</div><div>{e(oname)}</div>{oaddr_l}{oside}</div><div class="main"><h2>{e(title)}</h2>{items}{tot}{cur}{foot}</div>'
    else:
        body = f'<div class="wrap"><h1>{e(hname)}</h1><div>{e(haddr)}</div>{kv(head_tax)}<h2>{e(title)}</h2><div class="cols"><div>{other}</div><div class="meta">{kv(meta)}</div></div><br>{items}{tot}{cur}{foot}</div>'
    return BASE % (FONT, CSS[layout], body)
