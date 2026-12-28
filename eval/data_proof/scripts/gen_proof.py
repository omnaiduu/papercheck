"""SET 1: point to the proof. usage: gen_proof.py OUT_DIR"""
import collections, datetime as dt, random, re, shutil, sys, pathlib
from concurrent.futures import ProcessPoolExecutor
from common import *

SEED = 41001
COUNT = {"practice": 20, "test": 120}
KINDS = ["invoice", "delivery_note", "fee_receipt", "job_card", "test_report", "leave_form"]
DATE_FMT = {"P1": "%d/%m/%Y", "P2": "%d.%m.%Y", "T1": "%d-%b-%Y", "T2": "%d %B %Y", "T3": "%b %d, %Y", "T4": "%Y-%m-%d"}

WORLD = {
 "practice": dict(cat=catalog.PRACTICE, buyers=catalog.PRACTICE_BUYERS, suppliers=catalog.PRACTICE_SUPPLIERS,
   people=["Meena Sorrel", "Arjun Pellow", "Tara Quennell", "Devan Ashby", "Ishita Varley", "Kabir Nollet", "Leela Droum", "Nikhil Arvane"],
   schools=[("Fernhollow Learning Circle", "4 Quarry Walk, Dunsmere 410 221"), ("Kite Meadow Academy", "88 Orchard Bend, Pellam 410 332")],
   garages=[("Tallow Street Service Works", "17 Tallow Street, Dunsmere 410 225"), ("Orrin & Daughters Repair Bay", "5 Sluice Lane, Pellam 410 340")],
   labs=[("Greyfin Materials Laboratory", "Unit 3, Brickfield Estate, Dunsmere 410 219")],
   firms=[("Morrowgate Fittings Cooperative", "61 Canal Terrace, Pellam 410 301"), ("Saltbush Packaging Works", "2 Depot Road, Dunsmere 410 230")]),
 "test": dict(cat=catalog.TEST, buyers=catalog.TEST_BUYERS, suppliers=catalog.TEST_SUPPLIERS,
   people=["Ravi Elstow", "Sunita Marrable", "Farhan Odell", "Priya Tennick", "Manoj Caskey", "Anita Vellacott", "Joseph Rendle", "Kavya Hartnoll",
           "Imran Stavely", "Deepa Kinnard", "Sanjay Merriot", "Neha Pardoe"],
   schools=[("Quillbrook Study Centre", "23 Beacon Rise, Harrowfield 562 104"), ("Cedar Lantern School of Music", "7 Weaver Court, Ostley 562 118"),
            ("Ninepenny Hill Tuition House", "310 Ninepenny Hill, Marrow 562 131")],
   garages=[("Coppervale Appliance Care", "41 Foundry Row, Harrowfield 562 109"), ("Pinfold Motor & Pump Services", "9 Pinfold Yard, Ostley 562 120"),
            ("Larkspur Cooling Workshop", "14 Rookery Road, Marrow 562 135")],
   labs=[("Stonewick Testing Laboratory", "Plot 56, Kiln Park, Harrowfield 562 111"), ("Amberline Materials Lab", "3 Assay Street, Ostley 562 122")],
   firms=[("Windlass Agro Processing Pvt Ltd", "12 Granary Road, Marrow 562 138"), ("Tidemark Office Systems LLP", "66 Harbour Steps, Ostley 562 127"),
          ("Juniper Arc Engineering", "28 Lathe Lane, Harrowfield 562 114")]),
}

class Page:
    """Collects blocks and the things that can be asked about them."""
    def __init__(s): s.blocks, s.qs, s.n = [], [], 0
    def vid(s, sig=False):
        s.n += 1; return f"{'sig' if sig else 'v'}{s.n}"
    def ask(s, q, value, spots, *tags, key=None):
        """spots: list of (vid, anchor). Empty list = the honest answer is 'no box'."""
        s.qs.append(dict(ask=q, value=value, spots=spots, tags=list(tags), key=key or q))
    def fields(s, items):
        """items: (label, value, question or None, tags...)"""
        out = []
        for lab, val, q, *tags in items:
            i = s.vid(); out.append((lab, val, i))
            if q: s.ask(q, val, [(i, dict(type="label", label=lab))], "field", *tags, key=lab)
        s.blocks.append(dict(type="fields", items=out))
        return {a: c for a, b, c in out}
    def table(s, cols, rows, asks):
        """cols: (header, right?); rows: list of lists of str; asks: (row, col, question, tags...)."""
        cells = [[(c, s.vid()) for c in row] for row in rows]
        s.blocks.append(dict(type="table", cols=cols, rows=cells))
        for ri, ci, q, *tags in asks:
            key_col = 1 if re.fullmatch(r"\d{1,2}", rows[ri][0]) else 0
            s.ask(q, rows[ri][ci], [(cells[ri][ci][1], dict(type="cell", row=rows[ri][key_col], col=cols[ci][0]))], "table_cell", *tags)
        return cells
    def remark(s, label, text, q):
        i = s.vid()
        s.blocks.append(dict(type="remark", label=label, text=text, vid=i))
        s.ask(q, text, [(i, dict(type="below", label=label))] if text else [], "handwritten", *([] if text else ["absent"]))
        if not text: s.qs[-1]["empty_label"] = label
    def sign(s, label, signed, seed, q):
        i = s.vid(sig=True)
        s.blocks.append(dict(type="sign", label=label, signed=signed, seed=seed, vid=i))
        s.ask(q, "signed" if signed else None, [(i, dict(type="below", label=label))] if signed else [], "signature", *([] if signed else ["absent"]))
        if not signed: s.qs[-1]["empty_label"] = label
    def tiny(s, label, value, q):
        i = s.vid()
        s.blocks.append(dict(type="tiny", label=label, value=value, vid=i))
        s.ask(q, value, [(i, dict(type="label", label=label))], "tiny")

def rdate(r, base, lo, hi): return base + dt.timedelta(days=r.randint(lo, hi))
def goods(r, w, n):
    trade = r.choice(list(w["cat"]))
    fams = r.sample(list(w["cat"][trade]), min(n, len(w["cat"][trade])))
    out = []
    for f in fams:
        v = r.choice(list(w["cat"][trade][f]["variants"])); x = w["cat"][trade][f]["variants"][v]
        out.append((x["names"][0], w["cat"][trade][f]["unit"], round(x["price"] * r.uniform(.94, 1.06)) or 1))
    return trade, out

def invoice(p, r, w, fd, base):
    trade, items = goods(r, w, r.randint(3, 6))
    sup = r.choice(w["suppliers"][trade]); buy = r.choice(w["buyers"])
    num = f"INV/{r.randint(2000, 9999)}-{r.randint(10, 99)}"; order = f"PO-{r.randint(10000, 99999)}"
    d = base; due = d + dt.timedelta(days=r.choice([15, 30, 45]))
    f = p.fields([("Invoice No", num, "What is the invoice number?"), ("Invoice Date", fd(d), "On what date was the invoice issued?"),
                  ("Due Date", fd(due), "By what date must the bill be paid?"), ("Order Ref", order, "Which purchase order number does this bill refer to?"),
                  ("Order Date", fd(d - dt.timedelta(days=r.randint(6, 20))), "What is the date of the order being billed?")])
    p.blocks.append(dict(type="party", heading="Bill To", lines=[(buy[0], None), (buy[1], None)]))
    rows = []; total = 0
    qty = r.randint(4, 60)
    for k, (desc, unit, price) in enumerate(items):
        q = qty if k < 2 else r.randint(4, 60)      # two rows with the same quantity
        rows.append([str(k + 1), desc, str(q), unit, money(price), money(q * price)]); total += q * price
    tax = round(total * .18, 2); grand = total + tax
    asks = [(0, 2, f"What quantity of {items[0][0]} is billed?"), (1, 2, f"What quantity of {items[1][0]} is billed?"),
            (r.randrange(len(items)), 4, None), (len(items) - 1, 5, f"What is the line amount for {items[-1][0]}?")]
    asks = [(a, b, q or f"What unit rate is charged for {items[a][0]}?") for a, b, q in asks]
    p.table([("S.No", False), ("Description", False), ("Qty", True), ("Unit", False), ("Rate", True), ("Amount", True)], rows, asks)
    ids = [p.vid(), p.vid(), p.vid()]
    p.blocks.append(dict(type="totals", items=[("Subtotal", money(total), ids[0]), ("Tax at 18%", money(tax), ids[1]), ("Grand Total", money(grand), ids[2])]))
    s1, s2 = p.vid(), p.vid()
    p.blocks.append(dict(type="stub", heading="Payment slip - return with payment", items=[("Bill number", num, s1), ("Amount enclosed for", money(grand), s2)]))
    p.ask("What is the total amount to be paid, including tax?", money(grand), [(ids[2], dict(type="label", label="Grand Total")), (s2, dict(type="label", label="Amount enclosed for"))], "two_right_places")
    p.ask("What is the amount before tax?", money(total), [(ids[0], dict(type="label", label="Subtotal"))], "field")
    p.ask("How much tax is charged?", money(tax), [(ids[1], dict(type="label", label="Tax at 18%"))], "field")
    q = p.qs[[x["key"] for x in p.qs].index("Invoice No")]
    q["spots"].append((s1, dict(type="label", label="Bill number"))); q["tags"].append("two_right_places")
    p.tiny("Print batch", f"PB-{r.randint(1000, 9999)}", "What is the print batch code in the small print?")
    p.remark("Office note", r.choice([None, f"Paid part by cheque {r.randint(100000, 999999)}", "Hold till goods are counted", f"Entered in register page {r.randint(12, 180)}"]), "What does the handwritten office note say?")
    p.sign("Authorised signatory", r.random() < .8, r.randrange(10**9), "Where is the authorised signatory's signature?")
    absent = [("What discount is given on this bill?", ["discount"]), ("What is the vehicle number on this bill?", ["vehicle"]),
              ("What bank account number should payment go to?", ["account", "bank", "IFSC"])]
    return "TAX INVOICE" if r.random() < .5 else "INVOICE", sup, absent

def delivery_note(p, r, w, fd, base):
    trade, items = goods(r, w, r.randint(3, 6))
    sup = r.choice(w["suppliers"][trade]); buy = r.choice(w["buyers"])
    num = f"DN-{r.randint(20000, 99999)}"; order = f"PO-{r.randint(10000, 99999)}"
    same = r.random() < .5
    p.fields([("Note No", num, "What is the delivery note number?"), ("Dispatch Date", fd(base), "On what date were the goods dispatched?"),
              ("Received Date", fd(base if same else rdate(r, base, 1, 4)), "On what date were the goods received?"),
              ("Order Ref", order, "Which purchase order is this delivery against?"),
              ("Vehicle No", f"ZT {r.randint(1, 40):02d} {''.join(r.sample('ABCDEFGHJKLMNPRSTUV', 2))} {r.randint(1000, 9999)}", "What is the number of the delivery vehicle?")])
    p.blocks.append(dict(type="party", heading="Delivered To", lines=[(buy[0], None), (buy[1], None)]))
    rows = []
    for k, (desc, unit, price) in enumerate(items):
        o = r.randint(8, 90); got = o if k % 2 == 0 else max(1, o - r.randint(1, 7))
        rows.append([str(k + 1), desc, str(o), str(got), unit])
    asks = [(0, 3, f"How many of {items[0][0]} were actually delivered?", "ordered_vs_delivered"), (0, 2, f"How many of {items[0][0]} were ordered?", "ordered_vs_delivered"),
            (1, 3, f"What quantity of {items[1][0]} was delivered?"), (len(items) - 1, 2, f"What quantity of {items[-1][0]} was ordered?")]
    p.table([("S.No", False), ("Description", False), ("Ordered", True), ("Delivered", True), ("Unit", False)], rows, asks)
    pk = str(r.randint(3, 40))
    p.fields([("Packages", pk, "How many packages were sent?"), ("Gross Weight", f"{r.randint(120, 4800)} kg", "What is the gross weight?")])
    p.tiny("Form issue", f"F{r.randint(10, 99)}.{r.randint(1, 9)}", "What is the form issue number in the small print?")
    p.remark("Remarks", r.choice([None, "One bundle wet, kept aside", f"Gate entry {r.randint(200, 990)} at back gate", "Count checked twice, all fine", "Driver will bring balance Friday"]), "What does the handwritten remark say?")
    p.sign("Received by", r.random() < .7, r.randrange(10**9), "Where is the receiver's signature?")
    p.sign("Dispatched by", True, r.randrange(10**9), "Where is the signature of the person who dispatched the goods?")
    return "DELIVERY NOTE", sup, [("What is the price of the goods on this note?", ["rate", "price", "amount"]), ("What is the driver's phone number?", ["phone", "mobile"]),
                                   ("What is the expected payment due date?", ["due", "payment"])]

def fee_receipt(p, r, w, fd, base):
    org = r.choice(w["schools"]); stu = r.choice(w["people"])
    fees = r.sample(["Tuition fee", "Library fee", "Laboratory fee", "Activity fee", "Transport fee", "Examination fee", "Material charge"], r.randint(3, 6))
    amts = [r.randrange(300, 9000, 50) for _ in fees]; total = sum(amts)
    prev = r.choice([amts[0], amts[1], r.randrange(300, 3000, 50)])
    p.fields([("Receipt No", f"R-{r.randint(1000, 99999)}", "What is the receipt number?"), ("Receipt Date", fd(base), "What is the date of the receipt?"),
              ("Student", stu, "What is the student's name?"), ("Class", f"{r.randint(3, 12)}-{r.choice('ABCD')}", "Which class is the student in?"),
              ("Roll No", str(r.randint(11, 980)), "What is the student's roll number?"),
              ("Term Ends", fd(rdate(r, base, 40, 120)), "When does the term end?")])
    rows = [[str(k + 1), f, money(a)] for k, (f, a) in enumerate(zip(fees, amts))]
    p.table([("S.No", False), ("Particulars", False), ("Amount", True)], rows,
            [(k, 2, f"How much was charged as {fees[k].lower()}?") for k in range(len(fees))][:4])
    a, b, c = p.vid(), p.vid(), p.vid()
    p.blocks.append(dict(type="totals", items=[("Total Paid", money(total), a), ("Previous Balance", money(prev), b), ("Late Fine", "0.00", c)]))
    p.ask("How much was paid in total on this receipt?", money(total), [(a, dict(type="label", label="Total Paid"))], "field")
    p.ask("What was the previous balance?", money(prev), [(b, dict(type="label", label="Previous Balance"))], "field")
    p.fields([("Payment Mode", r.choice(["Cash", "Cheque", "Online transfer", "Demand draft"]), "How was the fee paid?")])
    p.tiny("Ledger folio", f"LF/{r.randint(100, 999)}", "What is the ledger folio in the small print?")
    p.remark("Note", r.choice([None, f"Balance to be paid by {r.randint(5, 25)}th", "Receipt copy given to parent", f"Concession form {r.randint(100, 999)} attached"]), "What is written by hand in the note space?")
    p.sign("Cashier", r.random() < .8, r.randrange(10**9), "Where is the cashier's signature?")
    return "FEE RECEIPT", org, [("What is the student's date of birth?", ["birth", "DOB"]), ("How much scholarship was given?", ["scholarship"]), ("What is the parent's name?", ["parent name", "father", "mother"])]

def job_card(p, r, w, fd, base):
    org = r.choice(w["garages"]); cust = r.choice(w["people"])
    quick = r.random() < .5
    p.fields([("Job Card No", f"JC-{r.randint(3000, 99999)}", "What is the job card number?"), ("Date In", fd(base), "When was the item brought in?"),
              ("Date Out", fd(base if quick else rdate(r, base, 1, 9)), "When was the item handed back?"), ("Customer", cust, "Who is the customer?"),
              ("Item", r.choice(["Water pump 1 HP", "Split AC 1.5 ton", "Mixer grinder", "Inverter 900 VA", "Washing machine 7 kg"]), "Which item was serviced?"),
              ("Serial No", f"{r.choice('KMNPR')}{r.choice('KMNPR')}{r.randint(100000, 999999)}", "What is the serial number of the item?"),
              ("Warranty Till", fd(rdate(r, base, 30, 300)), "Until what date is the repair under warranty?")])
    parts = r.sample(["Capacitor", "Drive belt", "Bearing set", "Seal kit", "Thermostat", "Carbon brush pair", "Control board", "Inlet valve"], r.randint(3, 5))
    rows = []; total = 0
    for k, x in enumerate(parts):
        q = r.choice([1, 1, 2, 2, 3]); c = r.randrange(60, 2400, 20)
        rows.append([x, str(q), money(c), money(q * c)]); total += q * c
    p.table([("Part", False), ("Qty", True), ("Cost", True), ("Value", True)], rows,
            [(0, 1, f"How many of the {parts[0].lower()} were used?"), (1, 2, f"What is the unit cost of the {parts[1].lower()}?"), (len(parts) - 1, 3, f"What is the value of the {parts[-1].lower()} line?")])
    lab = r.randrange(200, 1500, 50)
    a, b, c = p.vid(), p.vid(), p.vid()
    p.blocks.append(dict(type="totals", items=[("Parts Total", money(total), a), ("Labour", money(lab), b), ("To Pay", money(total + lab), c)]))
    p.ask("How much is the labour charge?", money(lab), [(b, dict(type="label", label="Labour"))], "field")
    p.ask("What is the final amount the customer has to pay?", money(total + lab), [(c, dict(type="label", label="To Pay"))], "field")
    p.tiny("Bench ref", f"B{r.randint(1, 9)}-{r.randint(1000, 9999)}", "What is the bench reference in the small print?")
    p.remark("Technician notes", r.choice([None, "Old part returned to customer", "Noise gone after bearing change", f"Call customer again on {r.randint(2, 27)}th", "Body has a scratch on left side"]), "What did the technician write by hand?")
    p.sign("Technician", True, r.randrange(10**9), "Where is the technician's signature?")
    p.sign("Customer signature", r.random() < .6, r.randrange(10**9), "Where did the customer sign?")
    return "SERVICE JOB CARD", org, [("What is the customer's email address?", ["email", "@"]), ("What is the gas pressure reading?", ["pressure"]), ("What advance was paid?", ["advance"])]

def test_report(p, r, w, fd, base):
    org = r.choice(w["labs"]); cli = r.choice(w["buyers"])
    req = r.choice([20, 25, 30, 35])
    p.fields([("Report No", f"TR/{r.randint(100, 9999)}", "What is the report number?"), ("Sample ID", f"S-{r.randint(10000, 99999)}", "What is the sample ID?"),
              ("Cast On", fd(base), "On what date were the cubes cast?"), ("Tested On", fd(base + dt.timedelta(days=28)), "On what date were the cubes tested?"),
              ("Report Date", fd(base + dt.timedelta(days=28)), "What is the date of the report?"), ("Client", cli[0], "Who is the client?"),
              ("Site Block", f"Block {r.choice('ABCDE')}", "Which site block was the sample taken from?")])
    rows = []; st = []
    for k in range(3):
        v = round(r.uniform(req - 3, req + 9), 1); st.append(v)
        rows.append([f"Cube {k + 1}", "28", str(round(v * 22.5)), f"{v:.1f}", f"{r.uniform(8.0, 8.6):.2f}"])
    p.table([("Specimen", False), ("Age days", True), ("Load kN", True), ("Strength MPa", True), ("Mass kg", True)], rows,
            [(0, 3, "What strength did Cube 1 reach?"), (1, 3, "What strength did Cube 2 reach?"), (2, 2, "What load did Cube 3 fail at?"), (1, 4, "What is the mass of Cube 2?")])
    avg = f"{sum(st) / 3:.1f}"
    p.fields([("Required Strength", f"{req}.0", "What is the required strength?"), ("Average Strength", avg, "What is the average strength?")])
    p.tiny("Press calibration ref", f"CAL-{r.randint(1000, 9999)}", "What is the press calibration reference in the small print?")
    p.remark("Observation", r.choice([None, "Cube 2 had a chipped corner", "Surface slightly uneven, capped", "Samples received in wet sack"]), "What observation was written by hand?")
    p.sign("Tested by", True, r.randrange(10**9), "Where is the signature of the tester?")
    p.sign("Checked by", r.random() < .7, r.randrange(10**9), "Where is the signature of the person who checked the report?")
    return "CUBE COMPRESSION TEST REPORT", org, [("What was the slump value of the concrete?", ["slump"]), ("What is the water cement ratio?", ["water", "ratio"]), ("How much was charged for this test?", ["charge", "fee", "amount"])]

def leave_form(p, r, w, fd, base):
    org = r.choice(w["firms"]); who, boss = r.sample(w["people"], 2)
    days = r.randint(2, 6)
    p.fields([("Form No", f"LV-{r.randint(100, 9999)}", "What is the form number?"), ("Applied On", fd(base), "On what date was leave applied for?"),
              ("Applicant", who, "Who is applying for leave?"), ("Employee Code", f"E{r.randint(1000, 9999)}", "What is the employee code?"),
              ("Department", r.choice(["Stores", "Dispatch", "Accounts", "Maintenance", "Quality"]), "Which department does the applicant work in?"),
              ("Leave From", fd(base + dt.timedelta(days=9)), "What is the first day of leave?"), ("Leave To", fd(base + dt.timedelta(days=8 + days)), "What is the last day of leave?"),
              ("Days Asked", str(days), "How many days of leave are asked for?"), ("Stand In", boss, "Who will cover the work during the leave?")])
    rows = []
    for name in ["Casual", "Sick", "Earned"]:
        ent = r.choice([8, 10, 12, 18]); used = r.randint(1, 7)
        rows.append([name, str(ent), str(used), str(ent - used)])
    p.table([("Leave Type", False), ("Entitled", True), ("Used", True), ("Balance", True)], rows,
            [(0, 3, "What is the casual leave balance?"), (1, 2, "How many days of sick leave have been used?"), (2, 1, "How many days of earned leave is the applicant entitled to?"), (2, 3, "What is the earned leave balance?")])
    p.blocks.append(dict(type="text", text="Leave is subject to approval by the department head."))
    p.tiny("Register slot", f"RS-{r.randint(100, 999)}/{r.randint(1, 9)}", "What is the register slot code in the small print?")
    p.remark("Reason", r.choice(["Sister's wedding at home town", "Fever, doctor advised rest", "House shifting to new flat", "School admission work for child"]), "What reason for leave is written by hand?")
    p.sign("Applicant signature", True, r.randrange(10**9), "Where is the applicant's signature?")
    p.sign("Approved by", r.random() < .5, r.randrange(10**9), "Where is the approver's signature?")
    return "LEAVE APPLICATION", org, [("What is the applicant's home address?", ["home address"]), ("What phone number can the applicant be reached on?", ["phone", "mobile"]), ("How many days of maternity leave are available?", ["maternity"])]

BUILD = dict(invoice=invoice, delivery_note=delivery_note, fee_receipt=fee_receipt, job_card=job_card, test_report=test_report, leave_form=leave_form)

def plan(split):
    """kind, design, version: every kind on every design, half photos, balanced."""
    designs = PRACTICE_DESIGNS if split == "practice" else TEST_DESIGNS
    r = random.Random(f"{SEED}-plan-{split}")
    out = []
    for i in range(COUNT[split]):
        out.append([KINDS[i % 6], designs[(i // 6 + i) % len(designs)]])
    out.sort()
    for i, x in enumerate(out): x.append("photo" if i % 2 else "clean")
    r.shuffle(out)
    return out

def pick(r, p):
    """4-7 present questions, favouring the hard kinds."""
    present = [q for q in p.qs if q["spots"]]
    want = r.choice([4, 5, 5, 6, 6, 7])
    chosen = []
    for tag, n in (("tiny", 1), ("handwritten", 1), ("signature", 1), ("table_cell", 2), ("two_right_places", 1), ("ordered_vs_delivered", 1)):
        pool = [q for q in present if tag in q["tags"] and q not in chosen]
        if pool and r.random() < (.75 if tag != "table_cell" else 1): chosen += r.sample(pool, min(n, len(pool)))
    rest = [q for q in present if q not in chosen]; r.shuffle(rest)
    values = collections.Counter(q["value"] for q in present)
    rest.sort(key=lambda q: values[q["value"]] == 1)     # repeated values first
    chosen = (chosen + rest)[:max(want, 4)]
    return chosen

def find_value(words, value):
    """Every run of words on one line that spells the value."""
    target = re.sub(r"\s", "", value)
    hits = []
    for i in range(len(words)):
        acc, bs = "", []
        for t, b in words[i:]:
            if bs and abs((b[1] + b[3]) - (bs[0][1] + bs[0][3])) > 8: break
            acc += t; bs.append(b)
            if acc.rstrip(":,") == target: hits.append(union(bs)); break
            if not target.startswith(acc): break
    return hits

def overlaps(a, b): return min(a[2], b[2]) > max(a[0], b[0]) and min(a[3], b[3]) > max(a[1], b[1])

def build_split(out, split):
    r = random.Random(f"{SEED}-{split}"); w = WORLD[split]; name = Namer(f"{SEED}-{split}-names")
    specs, meta = [], []
    for i, (kind, design, version) in enumerate(plan(split)):
        rr = random.Random(f"{SEED}-{split}-{i}")
        p = Page()
        fd = lambda d, f=DATE_FMT[design]: d.strftime(f)
        base = dt.date(2026, 1, 12) + dt.timedelta(days=rr.randrange(0, 300))
        title, issuer, absent = BUILD[kind](p, rr, w, fd, base)
        n = name()
        specs.append(dict(name=n, design=design, page=dict(title=title, issuer=issuer, blocks=p.blocks)))
        chosen = pick(rr, p)
        meta.append(dict(name=n, kind=kind, design=design, version=version, p=p, chosen=chosen, absent=absent, r=rr))
    # about one asked value in ten is absent (includes empty signature boxes / note spaces)
    total = sum(len(m["chosen"]) for m in meta)
    want = round(total / 9)
    empties = [(m, q) for m in meta for q in m["p"].qs if not q["spots"] and len(m["chosen"]) < 8]
    r.shuffle(empties)
    for m, q in empties[:want // 3]:
        m["chosen"].append(q)
    left = want - sum(1 for m in meta for q in m["chosen"] if not q["spots"])
    order = [m for m in meta if len(m["chosen"]) < 8 and all(q["spots"] for q in m["chosen"])]
    r.shuffle(order)
    for m in order[:left]:
        ask, terms = m["r"].choice(m["absent"])
        m["chosen"].append(dict(ask=ask, value=None, spots=[], tags=["absent"], terms=terms))
    rendered = render_pages(out / "work", specs)
    for m in meta:
        n = m["name"]; got = rendered[n]; d = out / split
        if m["version"] == "photo":
            img = d / "images" / f"{n}.jpg"; H = take_photo(got["png"], str(img), n)
        else:
            img = d / "images" / f"{n}.png"; shutil.copy(got["png"], img); H = None
        shutil.copy(got["pdf"], d / "pdf" / f"{n}.pdf")
        W, Hh = Image.open(img).size
        tr = (lambda b: warp_box(H, b)) if H else (lambda b: b)
        qs = []
        chosen = m["chosen"]; m["r"].shuffle(chosen)
        for k, q in enumerate(chosen):
            boxes = [got["boxes"][v] for v, _ in q["spots"]]
            for (v, _), b in zip(q["spots"], boxes):
                if not v.startswith("sig"):
                    assert re.sub(r"\s", "", got["texts"][v]) == re.sub(r"\s", "", q["value"]), (n, q["value"], got["texts"][v])
            decoys = []
            if q["value"] and not v_is_sig(q):
                decoys = [h for h in find_value(got["words"], q["value"]) if not any(overlaps(h, b) for b in boxes)]
            tags = sorted(set(q["tags"]) | ({"appears_twice_one_right"} if decoys else set()))
            item = dict(qid=f"q{k + 1}", ask=q["ask"], value=q["value"], present=bool(q["spots"]),
                        boxes=[tr(b) for b in boxes], anchors=[a for _, a in q["spots"]], decoy_boxes=[tr(b) for b in decoys], tags=tags)
            if "terms" in q: item["absent_terms"] = q["terms"]
            if "empty_label" in q: item["empty_label"] = q["empty_label"]
            qs.append(item)
        dump(d / "truth" / f"{n}.json", dict(case=n, image=f"images/{img.name}", pdf=f"pdf/{n}.pdf", width=W, height=Hh,
             version=m["version"], kind=m["kind"], design=m["design"], page_to_image=H, questions=qs))
    print(split, len(meta), "pages,", sum(len(m["chosen"]) for m in meta), "asked values")

def v_is_sig(q): return "signature" in q["tags"]

def main(out):
    out = fresh(out, "images", "pdf", "truth")
    for split in ("practice", "test"): build_split(out, split)
    shutil.rmtree(out / "work")

if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve())
