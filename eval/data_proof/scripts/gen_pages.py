"""SET 2: many pages at once. usage: gen_pages.py OUT_DIR"""
import datetime as dt, json, pathlib, random, shutil, sys
from common import *
from gen_proof import WORLD

SEED = 52002
SIZES = [3, 6, 10, 15]
RULE = ("This is one supply account. Check that the total billed on the last account sheet equals the sum, over every row on every "
        "account sheet, of quantity times the rate that applied on that row's date. The rate on account sheet 1 applies until the "
        "effective date of a rate amendment; from that date the newest amendment counts. Quotations and other papers do not change "
        "the rate. Answer pass if the billed total is right, problem if it is not.")
RULE += (" Pages are numbered from 1 in the order the images are given; 'account sheet 1, 2, 3' means the number "
         "printed on the sheet, not the page number.")
FD = lambda d: d.strftime("%d %b %Y")

def family(split, k, problem, design, version, r, w):
    """Returns core sheets, twelve related papers and the questions."""
    trade = r.choice(list(w["cat"])); sup = r.choice(w["suppliers"][trade]); buy = r.choice(w["buyers"])
    fa, fb = r.sample(list(w["cat"][trade]), 2)
    def item(f):
        v = r.choice(list(w["cat"][trade][f]["variants"])); x = w["cat"][trade][f]["variants"][v]
        return x["names"][0], w["cat"][trade][f]["unit"], max(10, round(x["price"] * r.uniform(.95, 1.05)))
    A, ua, rate_a = item(fa); B, ub, rate_b = item(fb)
    new_a = rate_a + max(2, round(rate_a * r.uniform(.03, .09)))
    quote_a = rate_a - max(1, round(rate_a * r.uniform(.04, .1)))
    start = dt.date(2026, 2, 2) + dt.timedelta(days=r.randrange(0, 200))
    acct = f"AC-{r.randint(1000, 9999)}"; order = f"PO-{r.randint(10000, 99999)}"; limit = r.randrange(200, 900, 25) * 1000
    d = start; rows = [[], [], []]; slip = r.randint(1000, 7000) + (7000 if split == "practice" else 0)   # practice numbers never occur in test
    for s in range(3):
        for i in range(r.randint(5, 7)):
            d += dt.timedelta(days=r.randint(1, 4)); slip += r.randint(2, 9)
            rows[s].append(dict(date=d, slip=f"DS-{slip}", item=A if (i % 2 == 0) else B, qty=r.randint(5, 90)))
    mid_a = [x for x in rows[1] if x["item"] == A]
    eff = mid_a[1]["date"]                      # amendment starts part-way through sheet 2
    allrows = rows[0] + rows[1] + rows[2]
    for x in allrows:
        x["rate"] = (new_a if x["date"] >= eff else rate_a) if x["item"] == A else rate_b
    kind = None
    if problem:
        kind = ["old_rate_used", "total_wrong"][k % 2]
        if kind == "old_rate_used":
            r.choice([x for x in rows[2] if x["item"] == A])["rate"] = rate_a
    for x in allrows: x["amount"] = x["qty"] * x["rate"]
    billed = sum(x["amount"] for x in allrows)
    if kind == "total_wrong":
        billed += r.choice([1, -1]) * r.choice(allrows)["amount"]
    expected = sum(x["qty"] * (rate_b if x["item"] == B else (new_a if x["date"] >= eff else rate_a)) for x in allrows)
    qslip = r.choice([x for x in rows[1] if x["item"] == B])
    sheets = []
    for s in range(3):
        blocks = []
        head = [("Account", acct), ("Order Ref", order), ("Sheet", f"{s + 1} of 3"), ("Customer", buy[0])]
        if s == 0: head += [("Account Opened", FD(start)), ("Credit Limit", money(limit))]
        blocks.append(dict(type="fields", items=[(a, b, None) for a, b in head]))
        if s == 0:
            blocks.append(dict(type="text", text=f"Agreed rate: {A} - {money(rate_a)} per {ua}."))
            blocks.append(dict(type="text", text=f"Agreed rate: {B} - {money(rate_b)} per {ub}."))
        if s == 1:
            blocks.append(dict(type="text", text=f"Rate amendment effective {FD(eff)}: {A} - {money(new_a)} per {ua}."))
            blocks.append(dict(type="text", text="This replaces the earlier rate for supplies from that date."))
        blocks.append(dict(type="table", cols=[("Date", False), ("Slip No", False), ("Item", False), ("Qty", True), ("Rate", True), ("Amount", True)],
                           rows=[[(FD(x["date"]), None), (x["slip"], None), (x["item"], None), (str(x["qty"]), None), (money(x["rate"]), None), (money(x["amount"]), None)] for x in rows[s]]))
        if s == 2:
            blocks.append(dict(type="totals", items=[("Total billed for the account", money(billed), None)]))
            blocks.append(dict(type="sign", label="Authorised signatory", signed=True, seed=r.randrange(10**9)))
        else:
            blocks.append(dict(type="text", text="Entries continue on the next account sheet."))
        sheets.append(dict(title="SUPPLY ACCOUNT SHEET", issuer=sup, blocks=blocks))
    # ---- related papers that change no answer
    people = w["people"]
    def paper(i, gap):
        day = rows[gap][r.randrange(len(rows[gap]))]["date"]
        t = ["trip", "quote", "quality", "minutes", "safety", "gate", "letter", "storage"][i % 8]
        if t == "quote" and i > 7: t = "complaint"
        f = lambda *items: dict(type="fields", items=[(a, b, None) for a, b in items])
        tx = lambda s: dict(type="text", text=s)
        tb = lambda cols, rws: dict(type="table", cols=[(c, False) for c in cols], rows=[[(c, None) for c in row] for row in rws])
        ref = f"{r.randint(100, 9999)}/{i}"
        if t == "trip":
            title, blocks = "TRANSPORTER TRIP NOTE", [f(("Trip Ref", "TN-" + ref), ("Date", FD(day)), ("Account", acct), ("Driver", r.choice(people)), ("Vehicle", f"ZT {r.randint(1,40):02d} KM {r.randint(1000,9999)}")),
                tb(["Stop", "Arrived", "Left"], [["Supplier yard", "08:10", "09:05"], ["Weigh point", "09:40", "09:55"], ["Customer site", f"1{r.randint(0,2)}:{r.randint(10,59)}", f"1{r.randint(3,5)}:{r.randint(10,59)}"]])]
        elif t == "quote":
            title, blocks = "QUOTATION", [f(("Quotation Ref", "QT-" + ref), ("Date", FD(start - dt.timedelta(days=21))), ("To", buy[0])),
                tx(f"Offered rate: {A} - {money(quote_a)} per {ua}."), tx("This quotation is valid for ten days and is not an order."), tx("Delivery charges extra at actuals.")]
        elif t == "quality":
            title, blocks = "MATERIAL QUALITY CERTIFICATE", [f(("Certificate", "QC-" + ref), ("Date", FD(day)), ("Account", acct), ("Batch", f"B{r.randint(1000,9999)}")),
                tb(["Property", "Required", "Found"], [["Visual finish", "Acceptable", "Acceptable"], ["Moisture %", "below 2.0", f"{r.uniform(.4,1.8):.1f}"], ["Size variation mm", "below 3", f"{r.uniform(.5,2.6):.1f}"]]),
                tx("Material in this batch meets the stated requirement.")]
        elif t == "minutes":
            title, blocks = "SITE COORDINATION NOTES", [f(("Note Ref", "SN-" + ref), ("Date", FD(day)), ("Account", acct), ("Present", f"{r.choice(people)}, {r.choice(people)}")),
                tx("1. Unloading area near the east gate is to be kept clear."), tx("2. Supplier to call one hour before arrival."), tx(f"3. Next review meeting after {r.randint(2,4)} weeks."), tx("4. No change to commercial terms was discussed.")]
        elif t == "safety":
            title, blocks = "UNLOADING SAFETY CHECKLIST", [f(("Checklist", "SC-" + ref), ("Date", FD(day)), ("Account", acct), ("Supervisor", r.choice(people))),
                tb(["Check", "Result"], [["Helmets worn", "Yes"], ["Vehicle wheels chocked", "Yes"], ["Area barricaded", r.choice(["Yes", "Not needed"])], ["First aid kit present", "Yes"]])]
        elif t == "gate":
            title, blocks = "GATE PASS", [f(("Pass No", "GP-" + ref), ("Date", FD(day)), ("Account", acct), ("Guard", r.choice(people)), ("In Time", f"0{r.randint(7,9)}:{r.randint(10,59)}"), ("Out Time", f"1{r.randint(1,6)}:{r.randint(10,59)}")),
                tx(f"Visitor from {sup[0]} allowed entry for unloading."), tx("Vehicle checked at exit. Nothing carried out.")]
        elif t == "letter":
            title, blocks = "LETTER", [f(("Letter Ref", "L-" + ref), ("Date", FD(day)), ("Account", acct), ("To", buy[0])),
                tx("Dear Sir or Madam,"), tx("Our loading bay will work from 7 in the morning to 4 in the afternoon this month."), tx("Please send collection requests a day in advance."), tx("All other arrangements stay as before.")]
        elif t == "storage":
            title, blocks = "STORAGE INSPECTION NOTE", [f(("Inspection", "SI-" + ref), ("Date", FD(day)), ("Account", acct), ("Inspector", r.choice(people))),
                tb(["Area", "Condition"], [["Covered shed", "Dry"], ["Open yard", r.choice(["Dry", "Some water standing"])], ["Racking", "Sound"]]), tx("Stacks to be kept off the floor on pallets.")]
        else:
            title, blocks = "PACKING FEEDBACK", [f(("Ref", "PF-" + ref), ("Date", FD(day)), ("Account", acct), ("From", buy[0])),
                tx("Outer wrapping on the last visit was thin in places."), tx("Please use stronger wrapping in the rainy months."), tx("No claim is being raised.")]
        issuer = sup if t in ("quote", "quality", "letter", "trip") else buy
        return dict(title=title, issuer=issuer, blocks=blocks)
    extras = [paper(i, i % 2) for i in range(12)]
    last = rows[2][-1]["date"]
    Q = [dict(ask="What is the credit limit agreed for this account?", answer=money(limit), facts=["s1"]),
         dict(ask=f"What rate per {ua} applies to {A} supplied on {FD(last)}?", answer=money(new_a), facts=["s2"], note="same item has other rates on sheet 1 and on any quotation"),
         dict(ask=f"What quantity is entered against slip {qslip['slip']}?", answer=str(qslip["qty"]), facts=["s2"]),
         dict(ask="What total is billed for the account?", answer=money(billed), facts=["s3"]),
         dict(ask=f"What is the total quantity of {B} over all account sheets?", answer=str(sum(x["qty"] for x in allrows if x["item"] == B)), facts=["s1", "s2", "s3"]),
         dict(ask="What late payment penalty rate is agreed?", answer=None, facts=[])]
    for i, q in enumerate(Q): q["qid"] = f"q{i + 1}"
    verdict = "problem" if billed != expected else "pass"
    assert (verdict == "problem") == problem
    return dict(sheets=sheets, extras=extras, questions=Q, verdict=verdict, problem_kind=kind, billed=billed, expected=expected,
                design=design, version=version)

def build_split(out, split):
    w = WORLD[split]; name = Namer(f"{SEED}-{split}-names")
    n_fam = 3 if split == "practice" else 20
    designs = PRACTICE_DESIGNS if split == "practice" else TEST_DESIGNS
    fams, specs = [], []
    for k in range(n_fam):
        r = random.Random(f"{SEED}-{split}-{k}")
        design = designs[k % len(designs)]
        fam = family(split, k // 2, k % 2 == 1, design, "photo" if (k // 2) % 2 else "clean", r, w)
        fam["id"] = name()
        fam["sheet_names"] = [name() for _ in range(3)]; fam["extra_names"] = [name() for _ in range(12)]
        for n, page in zip(fam["sheet_names"] + fam["extra_names"], fam["sheets"] + fam["extras"]):
            specs.append(dict(name=n, design=design, page=page))
        fams.append(fam)
    rendered = render_pages(out / "work", specs)
    d = out / split
    files = {}
    for fam in fams:
        for n in fam["sheet_names"] + fam["extra_names"]:
            got = rendered[n]
            if fam["version"] == "photo":
                p = d / "images" / f"{n}.jpg"; take_photo(got["png"], str(p), n)
            else:
                p = d / "images" / f"{n}.png"; shutil.copy(got["png"], p)
            shutil.copy(got["pdf"], d / "pdf" / f"{n}.pdf")
            im = Image.open(p); files[n] = (f"images/{p.name}", im.size)
    count = 0
    for k, fam in enumerate(fams):
        for size in SIZES:
            if split == "practice" and k == 2 and size > 6: continue
            extra = fam["extra_names"][:size - 3]
            seq = [fam["sheet_names"][0]] + extra[0::2] + [fam["sheet_names"][1]] + extra[1::2] + [fam["sheet_names"][2]]
            # N-3 papers split over the two gaps; the middle sheet stays in the middle
            pos = {f"s{i + 1}": seq.index(fam["sheet_names"][i]) + 1 for i in range(3)}
            assert len(seq) == size and pos["s1"] == 1 and pos["s3"] == size
            imgs = [files[n][0] for n in seq]
            px = sum(files[n][1][0] * files[n][1][1] for n in seq)
            tk = sum(tokens(*files[n][1]) for n in seq)
            qs = [dict(qid=q["qid"], ask=q["ask"], answer=q["answer"], present=q["answer"] is not None,
                       pages=[pos[x] for x in q["facts"]]) for q in fam["questions"]]
            case = name()
            dump(d / "truth" / f"{case}.json", dict(case=case, family=fam["id"], size=size, version=fam["version"], design=fam["design"],
                 rule=RULE, images=imgs, pdfs=[f"pdf/{n}.pdf" for n in seq], image_sizes=[list(files[n][1]) for n in seq],
                 total_pixels=px, estimated_image_tokens=tk, questions=qs, verdict=fam["verdict"], problem_kind=fam["problem_kind"],
                 verdict_pages=[pos["s1"], pos["s2"], pos["s3"]], billed=money(fam["billed"]), expected=money(fam["expected"])))
            count += 1
    used = {i for t in (d / "truth").glob("*.json") for i in json.loads(t.read_text())["images"]}
    for p in (d / "images").iterdir():
        if f"images/{p.name}" not in used:
            p.unlink(); (d / "pdf" / f"{p.stem}.pdf").unlink()
    print(split, count, "cases,", len(used), "page images")

def main(out):
    out = fresh(out, "images", "pdf", "truth")
    for split in ("practice", "test"): build_split(out, split)
    shutil.rmtree(out / "work")

if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]).resolve())
