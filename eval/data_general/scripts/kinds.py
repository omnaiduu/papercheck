"""Six kinds of paper. Each builder makes a clean scenario (every rule holds), then the chosen rule
moves values so its formula comes out True (pass), False (problem) or None (not sure)."""
import copy, datetime as dt, random
from common import DATE_FMTS, WORLD, money

F = lambda k: {"field": k}
K = lambda v: {"const": v}
def cmp(op, a, b, **allow): return {op: [a, b], **({"allow": allow} if allow else {})}
def AND(*a): return {"and": list(a)}
def OR(*a): return {"or": list(a)}
def IF(c, t): return {"if": [c, t]}
def TRUE(k): return {"is_true": F(k)}

def iso(d): return d.isoformat()
def day(s, n): return iso(dt.date.fromisoformat(s) + dt.timedelta(days=n))

class Case:
    def __init__(self, r, split):
        self.r, self.split, self.w = r, split, WORLD[split]
        self.values, self.types, self.status, self.rows, self.papers, self.tags, self.fix = {}, {}, {}, {}, [], [], None
        self.referral = r.choice(["as per current schedule", "see separate notice", "as circulated separately", "refer to latest circular"])
        self.org = r.choice(self.w["orgs"]); self.addr = f"{r.randint(2, 96)} {r.choice(self.w['streets'])}, {r.choice(self.w['towns'])}"
        self.base = dt.date(2026, 2, 2) + dt.timedelta(days=r.randrange(0, 300))
        self.mstyle = r.randrange(3)
        self.li = r.randrange(3)          # label synonym index
    def person(self): return f"{self.r.choice(self.w['first'])} {self.r.choice(self.w['last'])}"
    def ref(self, tag): return f"ZZ-{tag}-{self.r.randint(10000, 99999)}"
    def set(self, key, value, type=None):
        self.values[key] = value
        if type: self.types[key] = type
        return key
    def get(self, key): return self.values[key]
    def table(self, key, coltypes, rows):
        self.rows[key] = len(rows); self.types[key] = "table:" + ",".join(f"{c}={t}" for c, t in coltypes)
        for i, row in enumerate(rows):
            for c, t in coltypes: self.set(f"{key}.{i}.{c}", row[c], t)
    def lab(self, *syn): return syn[self.li % len(syn)]
    def unknown(self, key, how="unreadable"):
        """A needed value is printed over by a blot, or only referred to elsewhere."""
        self.values[key] = None; self.status[key] = how
        self.tags.append("value_" + how)
    def paper(self, pid, title, blocks, org=None, addr=None, fill=False):
        self.papers.append(dict(pid=pid, title=title, org=org or self.org, addr=addr or self.addr, blocks=blocks, fill=fill, datefmt=self.r.choice(DATE_FMTS)))
    def other_addr(self): return f"{self.r.randint(2, 96)} {self.r.choice(self.w['streets'])}, {self.r.choice(self.w['towns'])}"
    def texts(self):
        out, fmts = {}, {p["pid"]: p["datefmt"] for p in self.papers}
        for k, v in self.values.items():
            t = self.types.get(k, "string")
            if v is None: out[k] = ""
            elif t == "date": out[k] = dt.date.fromisoformat(v).strftime(fmts.get(k.split(".")[0], "%d %B %Y"))
            elif t == "money": out[k] = money(v, self.mstyle)
            else: out[k] = str(v)
        return out

def near(c): return c.r.random() < 0.65

# ------------------------------------------------------------------ 1 leave request
def leave(c, rule, want):
    r = c.r; S = c.set
    notice = r.choice([7, 10, 14]); note_after = r.choice([2, 3]); maxrun = r.choice([10, 12, 15]); cover_after = r.choice([3, 4])
    days = r.randint(2, 6); sub = iso(c.base); frm = day(sub, notice + r.randint(4, 20))
    typ = r.choice(["Annual", "Casual"])
    if rule in ("note", "note_dates"):          # sickness is reported after it starts, not booked ahead
        typ = "Sick"; days = r.randint(note_after + 1, note_after + 4); frm = sub; sub = day(frm, days + r.randint(0, 3))
    name = c.person()
    S("form.employee", name, "string"); S("form.emp_ref", c.ref("EMP"), "string"); S("form.department", r.choice(["Stores", "Accounts", "Dispatch", "Workshop", "Front Desk", "Quality"]), "string")
    S("form.submitted", sub, "date"); S("form.from", frm, "date"); S("form.to", day(frm, days - 1), "date"); S("form.days", days, "integer")
    S("form.balance", days + r.randint(2, 12), "integer"); S("form.leave_type", typ, "choice"); S("form.cover", c.person(), "string")
    S("form.employee_signed", True, "boolean"); S("form.manager_signed", True, "boolean"); S("form.decision", "Approved", "choice")
    S("policy.notice_days", notice, "integer"); S("policy.note_after_days", note_after, "integer"); S("policy.max_days", maxrun, "integer"); S("policy.cover_after_days", cover_after, "integer")
    has_note = typ == "Sick"
    if has_note:
        S("note.patient", name, "string"); S("note.from", frm, "date"); S("note.to", day(frm, days - 1), "date")
        S("note.issued", frm, "date"); S("note.doctor_signed", True, "boolean")
    def span(n): S("form.days", n, "integer"); S("form.to", day(c.get("form.from"), n - 1), "date")
    if rule == "balance":
        text = "The number of leave days asked for must not be more than the leave balance shown on the form."
        fm = cmp("le", F("form.days"), F("form.balance"))
        if want: S("form.balance", days if near(c) else days + 5, "integer")
        else: c.fix = ("form.balance", days + 3); S("form.balance", days - (1 if near(c) else r.randint(1, days)), "integer")
        if want is None: c.unknown("form.balance")
    elif rule == "notice":
        text = "The request must be submitted at least the number of days before the first day of leave that the leave policy asks for (count calendar days from the date submitted to the first day of leave)."
        fm = cmp("ge", {"days": [F("form.submitted"), F("form.from")]}, F("policy.notice_days"))
        gap = (notice + (0 if near(c) else 9)) if want else notice - (1 if near(c) else r.randint(2, notice - 1))
        S("form.from", day(sub, gap), "date"); span(days)
        if want is False: c.fix = ("form.submitted", day(c.get("form.from"), -notice - 4))
        if want is None: c.unknown("policy.notice_days", "referred")
    elif rule == "note":
        text = "If the leave is Sick leave for more days than the policy allows without a medical note, a medical note for the employee must be attached and signed by the doctor."
        fm = IF(AND(cmp("eq", F("form.leave_type"), K("Sick")), cmp("gt", F("form.days"), F("policy.note_after_days"))), AND({"present": F("note.patient")}, TRUE("note.doctor_signed")))
        if want:
            if near(c):
                span(note_after); has_note = False; c.tags.append("looks_wrong_passes")
        elif want is False:
            c.fix = ("note.doctor_signed", True)
            if r.random() < .5: has_note = False
            else: S("note.doctor_signed", False)
        else: has_note = False; c.unknown("policy.note_after_days", "referred")
    elif rule == "note_dates":
        text = "The medical note must cover the whole leave: it must start on or before the first day of leave and end on or after the last day."
        fm = AND(cmp("le", F("note.from"), F("form.from")), cmp("ge", F("note.to"), F("form.to")))
        if want:
            if not near(c): S("note.from", day(frm, -1)); S("note.to", day(frm, days + 1))
        elif want is False:
            c.fix = ("note.to", c.get("form.to"))
            if r.random() < .6: S("note.to", day(c.get("form.to"), -1))
            else: S("note.from", day(frm, 1))
        else: c.unknown("note.to")
    elif rule == "day_count":
        text = "The number of days written on the form must equal the number of calendar days from the first to the last day of leave, counting both."
        fm = cmp("eq", F("form.days"), {"add": [{"days": [F("form.from"), F("form.to")]}, K(1)]})
        if want:
            if near(c):
                S("form.from", iso(dt.date(2026, r.randint(4, 9), 29))); span(r.randint(4, 6)); S("form.balance", 15); c.tags.append("looks_wrong_passes")
        elif want is False:
            c.fix = ("form.days", days); S("form.days", days + r.choice([-1, 1]))
        else: c.unknown("form.to")
    elif rule == "signed":
        text = "The request must be signed by the employee, have the 'Approved' box ticked and be signed by the manager."
        fm = AND(TRUE("form.employee_signed"), cmp("eq", F("form.decision"), K("Approved")), TRUE("form.manager_signed"))
        if want is False:
            w = r.choice(["form.employee_signed", "form.manager_signed", "form.decision"])
            c.fix = (w, c.get(w))
            S(w, "Not approved" if w == "form.decision" else False)
        elif want is None: c.unknown("form.decision")
    elif rule == "max_run":
        text = "A single request must not be for more consecutive days than the maximum in the leave policy."
        fm = cmp("le", F("form.days"), F("policy.max_days"))
        n = (maxrun if near(c) else days) if want else maxrun + (1 if near(c) else r.randint(2, 6))
        span(n); S("form.balance", n + r.randint(1, 6))
        if want is False: c.fix = ("form.days", maxrun - 1)
        if want is None: c.unknown("policy.max_days", "referred")
    elif rule == "cover":
        text = "If the leave is longer than the number of days the policy gives, a covering colleague must be named on the form."
        fm = IF(cmp("gt", F("form.days"), F("policy.cover_after_days")), {"present": F("form.cover")})
        if want:
            if near(c): span(r.randint(2, cover_after)); S("form.cover", ""); c.tags.append("looks_wrong_passes")
            else: span(cover_after + 2)
        else:
            span(cover_after + (1 if near(c) else 3)); S("form.balance", c.get("form.days") + 4)
            if want is False: c.fix = ("form.cover", c.get("form.cover")); S("form.cover", "")
            else: S("form.cover", ""); c.unknown("policy.cover_after_days", "referred")
    types = ["Annual", "Sick", "Casual", "Unpaid"]
    L = c.lab
    c.paper("form", L("Leave Request", "Application for Leave", "Time Off Request"), [
        ("fields", L("Employee", "Applicant details", "Your details"), [(L("Name of employee", "Employee", "Staff member"), "form.employee"), (L("Employee no.", "Staff ref", "Personnel ref"), "form.emp_ref"),
            (L("Department", "Team", "Section"), "form.department"), (L("Date submitted", "Applied on", "Request date"), "form.submitted")]),
        ("choice", L("Leave asked for", "Type of absence", "Request"), [(L("Leave type", "Kind of leave", "Category"), "form.leave_type", types)]),
        ("fields", "", [(L("First day of leave", "From", "Leave starts"), "form.from"), (L("Last day of leave", "To (inclusive)", "Leave ends"), "form.to"),
            (L("Number of days", "Days requested", "Total days"), "form.days"), (L("Leave balance available (days)", "Days in hand", "Current balance (days)"), "form.balance"),
            (L("Covering colleague", "Work handed to", "Cover during absence"), "form.cover", 2)]),
        ("sign", "", [(L("Employee signature", "Signature of applicant", "Signed (employee)"), "form.employee_signed")]),
        ("choice", L("For the manager", "Decision", "Manager's decision"), [(L("Decision", "Outcome", "Manager marks one"), "form.decision", ["Approved", "Not approved"])]),
        ("sign", "", [(L("Manager signature", "Signature of line manager", "Signed (manager)"), "form.manager_signed")]),
    ], fill=True)
    c.paper("policy", L("Leave Policy", "Rules for Leave", "Absence Policy"), [("text", L("Extract from staff handbook", "Section 7: Leave", "What applies to all staff"), [
        f"{L('Notice for planned leave (days before the first day)', 'Requests must reach the manager this many days ahead', 'Minimum notice in days')}: <b>{{policy.notice_days}}</b>.",
        f"{L('Sick leave without a medical note is allowed for up to this many days', 'A medical note is needed for sickness longer than (days)', 'Days of sickness before a doctor note is required')}: <b>{{policy.note_after_days}}</b>.",
        f"{L('Longest single block of leave (consecutive days)', 'Maximum consecutive days per request', 'No request may run longer than (days)')}: <b>{{policy.max_days}}</b>.",
        f"{L('A covering colleague must be named for leave longer than (days)', 'Name a stand-in when away for more than (days)', 'Cover is required above this many days')}: <b>{{policy.cover_after_days}}</b>.",
        "Unused casual leave does not carry into the next year. Public holidays falling inside a block of leave are counted as leave days.",
        "Keep your manager informed of any change to your dates."], ["policy.notice_days", "policy.note_after_days", "policy.max_days", "policy.cover_after_days"])])
    if has_note:
        c.paper("note", L("Medical Note", "Certificate of Sickness", "Doctor's Note"), [
            ("fields", "", [(L("Patient", "Name of patient", "This is to record that"), "note.patient", 2), (L("Unfit for work from", "Rest advised from", "Off work from"), "note.from"),
                (L("Until and including", "Up to and including", "Last day unfit"), "note.to"), (L("Issued on", "Date of note", "Written"), "note.issued")]),
            ("text", "", ["The patient was seen at this clinic. Rest and fluids advised. No further detail is given to protect privacy."]),
            ("sign", "", [(L("Doctor's signature", "Signed by practitioner", "Practitioner"), "note.doctor_signed")])],
            org=r.choice(["Meadowgate", "Riverbend", "Hollyfield", "Stonebridge"] if c.split == "test" else ["Appletree", "Kestrelmoor"]) + " Family Clinic", addr=c.other_addr())
    else:
        for k in [k for k in c.values if k.startswith("note.")]: c.values[k] = None; c.status[k] = "blank"
    return text, fm

# ------------------------------------------------------------------ 2 expense claim with receipts
CATS = ["Travel", "Meals", "Lodging", "Parking"]
def expense(c, rule, want):
    r = c.r; S = c.set
    start = iso(c.base); length = r.randint(2, 4); end = day(start, length); within = r.choice([10, 14, 30]); meal_limit = r.choice([600, 800, 1200]); approve_over = r.choice([5000, 8000, 10000])
    n = r.choice([2, 3, 3])
    cats = r.sample(CATS, n)
    if rule == "meal" and "Meals" not in cats: cats[0] = "Meals"
    amounts = [r.randrange(40, 900) * 5 / 2 for _ in range(n)]
    if "Meals" in cats: amounts[cats.index("Meals")] = r.randrange(200, meal_limit - 100, 5)
    dates = [day(start, r.randint(0, length)) for _ in range(n)]
    S("claim.claimant", c.person(), "string"); S("claim.claim_ref", c.ref("EXP"), "string"); S("claim.trip_from", start, "date"); S("claim.trip_to", end, "date")
    S("claim.submitted", day(end, r.randint(2, within - 3)), "date"); S("claim.purpose", r.choice(["Site visit", "Supplier meeting", "Staff training day", "Trade fair", "Client handover"]), "string")
    S("claim.claimant_signed", True, "boolean"); S("claim.approver_signed", True, "boolean")
    S("claim.submit_within_days", within, "integer"); S("claim.meal_limit", meal_limit, "money"); S("claim.approval_above", approve_over, "money")
    numbers = [f"R-{r.randint(1000, 99999)}" for _ in range(n)]
    def sync():
        c.table("claim.lines", [("receipt_no", "string"), ("date", "date"), ("category", "string"), ("amount", "money")],
                [dict(receipt_no=numbers[i], date=dates[i], category=cats[i], amount=amounts[i]) for i in range(len(cats))])
    sync(); S("claim.total", sum(amounts), "money")
    attached = n
    total = sum(amounts)
    lim_in_rule = None
    if rule == "sum_receipts":
        text = "The total claimed must equal the sum of the totals on the attached receipts. A difference of up to 1.00 for rounding is accepted."
        fm = cmp("eq", F("claim.total"), {"add": [F(f"receipt{i+1}.total") for i in range(n)]}, abs=1)
        if want:
            if near(c): S("claim.total", total + r.choice([1, -1, 0.5])); c.tags.append("near_limit")
        else:
            c.fix = ("claim.total", total); S("claim.total", total + (r.choice([1.5, 2, -2]) if near(c) else r.choice([100, 250, -90, 900])))
    elif rule == "sum_lines":
        text = "The total claimed must be exactly the sum of the amounts in the claim's own table of expenses."
        fm = cmp("eq", F("claim.total"), {"sum": {"table": "claim.lines", "col": "amount"}})
        if want is False: c.fix = ("claim.total", total); S("claim.total", total + r.choice([10, -10, 100, 1, 90]))
    elif rule == "in_trip":
        text = "Every receipt must be dated within the trip, from the first to the last day of the trip shown on the claim (both days included)."
        fm = AND(*[AND(cmp("ge", F(f"receipt{i+1}.date"), F("claim.trip_from")), cmp("le", F(f"receipt{i+1}.date"), F("claim.trip_to"))) for i in range(n)])
        j = r.randrange(n)
        if want: dates[j] = r.choice([start, end]) if near(c) else dates[j]
        elif want is False: c.fix = (f"receipt{j+1}.date", dates[j]); dates[j] = r.choice([day(start, -1), day(end, 1)]) if near(c) else day(end, r.randint(5, 40))
        sync()
    elif rule == "deadline":
        text = f"The claim must be submitted no later than {within} days after the last day of the trip."
        fm = cmp("le", {"days": [F("claim.trip_to"), F("claim.submitted")]}, K(within))
        gap = (within if near(c) else within - 6) if want else within + (1 if near(c) else r.randint(5, 30))
        if want is False: c.fix = ("claim.submitted", day(end, 3))
        S("claim.submitted", day(end, gap))
    elif rule == "approval":
        lim = approve_over
        text = f"If the total claimed is more than {lim:,}, the approver must have signed the claim."
        fm = IF(cmp("gt", F("claim.total"), K(lim)), TRUE("claim.approver_signed"))
        over = want is not True or r.random() < .5
        target = (lim + r.choice([5, 250, 2000])) if over else (lim if near(c) else lim - 500)
        k = r.randrange(n); rest = total - amounts[k]
        if target - rest < 50: amounts = [50.0] * n; rest = total = 50.0 * n - 50; rest = 50.0 * (n - 1)
        amounts[k] = target - rest; sync(); S("claim.total", target)
        if not over: S("claim.approver_signed", False); c.tags.append("looks_wrong_passes")
        if want is False: c.fix = ("claim.approver_signed", True); S("claim.approver_signed", False)
        if want is None: S("claim.approver_signed", False)
    elif rule == "meal":
        j = cats.index("Meals")
        text = "The meal receipt must not be more than the daily meal limit given in the travel policy note on the claim."
        fm = cmp("le", F(f"receipt{j+1}.total"), F("claim.meal_limit"))
        a = (meal_limit if near(c) else meal_limit - 150) if want else meal_limit + (r.choice([5, 10]) if near(c) else r.randint(100, 700))
        if want is False: c.fix = (f"receipt{j+1}.total", meal_limit - 60)
        amounts[j] = float(a); sync(); S("claim.total", sum(amounts))
    elif rule == "all_attached":
        text = "There must be a receipt attached for every line in the claim's table of expenses (compare the receipt numbers)."
        fm = AND(*[{"present": F(f"receipt{i+1}.receipt_no")} for i in range(n)])
        if want is False:
            attached = n - 1; c.fix = ("claim.lines", "all receipts are on file")
    elif rule == "categories":
        text = "Only Travel, Meals, Lodging and Parking may be claimed: every receipt's category must be one of these."
        fm = AND(*[{"in": [F(f"receipt{i+1}.category"), K(CATS)]} for i in range(n)])
        if want is False:
            j = r.randrange(n); c.fix = (f"receipt{j+1}.category", cats[j]); cats[j] = r.choice(["Entertainment", "Personal shopping", "Gifts", "Fines"]); sync()
        elif want and near(c): c.tags.append("looks_wrong_passes"); S("claim.purpose", "Gift trade fair")
    L = c.lab
    total = c.get("claim.total")
    for i in range(n):
        p = f"receipt{i+1}"
        amt = amounts[i]
        tax = round(amt * 5 / 105, 2)
        S(f"{p}.receipt_no", numbers[i], "string"); S(f"{p}.date", dates[i], "date"); S(f"{p}.category", cats[i], "string")
        S(f"{p}.total", amt, "money"); S(f"{p}.net", round(amt - tax, 2), "money"); S(f"{p}.tax", tax, "money")
    if want is None:
        if rule == "sum_receipts": c.unknown(f"receipt{r.randrange(n)+1}.total")
        elif rule == "sum_lines": c.unknown(f"claim.lines.{r.randrange(n)}.amount")
        elif rule == "in_trip": c.unknown(f"receipt{r.randrange(n)+1}.date")
        elif rule == "deadline": c.unknown("claim.submitted")
        elif rule == "approval": c.unknown("claim.total")
        elif rule == "meal": c.unknown("claim.meal_limit", "referred")
        elif rule == "all_attached": c.unknown("receipt1.receipt_no")
        elif rule == "categories": c.unknown(f"receipt{r.randrange(n)+1}.category")
    k = c.r.random()
    c.paper("claim", L("Expense Claim", "Reimbursement Request", "Travel Expense Claim"), [
        ("fields", L("Claimant", "Who is claiming", "Claim details"), [(L("Claimant", "Employee name", "Name"), "claim.claimant"), (L("Claim ref", "Claim no.", "Voucher"), "claim.claim_ref"),
            (L("Purpose of trip", "Reason for travel", "Business purpose"), "claim.purpose"), (L("Trip from", "Travel start", "Left on"), "claim.trip_from"),
            (L("Trip to", "Travel end", "Returned on"), "claim.trip_to"), (L("Date submitted", "Handed in on", "Claim date"), "claim.submitted")]),
        ("table", L("Expenses", "What was spent", "Items claimed"), "claim.lines", [("receipt_no", L("Receipt no.", "Voucher ref", "Slip no."), "text", None), ("date", "Date", "text", None),
            ("category", L("Category", "Type", "Head"), "text", None), ("amount", L("Amount (INR)", "INR", "Value (INR)"), "text", None)], len(cats)),
        ("fields", "", [(L("Total claimed (INR)", "Amount to reimburse (INR)", "Claim total (INR)"), "claim.total", 2)]),
        ("text", L("Travel policy note", "Reminder", "Policy"), [
            f"Meal limit per day (INR): {{claim.meal_limit}}. Claims are due within {{claim.submit_within_days}} days of return. Claims above INR {{claim.approval_above}} need an approver."],
            ["claim.meal_limit", "claim.submit_within_days", "claim.approval_above"]),
        ("sign", "", [(L("Claimant signature", "Signed by claimant", "Claimant"), "claim.claimant_signed"), (L("Approver signature", "Approved by (sign)", "Approver"), "claim.approver_signed")]),
    ], fill=True)
    byc = c.w["merchants"]
    for i in range(attached):
        p = f"receipt{i+1}"
        c.paper(p, L("Receipt", "Cash Receipt", "Payment Receipt"), [
            ("fields", "", [(L("Receipt no.", "Bill slip", "No."), f"{p}.receipt_no"), (L("Date", "Paid on", "Dated"), f"{p}.date"), (L("Category", "Service type", "For"), f"{p}.category")]),
            ("fields", L("Charges (INR)", "Amounts in INR", "Payment"), [(L("Before tax", "Net", "Charge"), f"{p}.net"), (L("Tax", "Tax 5%", "Levy"), f"{p}.tax"), (L("Total paid", "Grand total", "Amount received"), f"{p}.total")]),
            ("text", "", ["Paid in full. Thank you for your visit."])], org=r.choice(byc.get(cats[i], byc["Other"])), addr=c.other_addr())
    if attached < n:
        for k_ in [x for x in c.values if x.startswith(f"receipt{n}.")]: c.values[k_] = None; c.status[k_] = "blank"
    return text, fm

# ------------------------------------------------------------------ 3 rental contract
ITEMS = ["Compact excavator", "Scissor lift", "Diesel generator 20 kVA", "Office suite, first floor", "Cargo van", "Concrete mixer", "Storage unit", "Pressure washer set"]
def rental(c, rule, want):
    r = c.r; S = c.set
    start = iso(c.base); months = r.choice([3, 6, 12]); length = months * 30 + r.randint(0, 3); end = day(start, length - 1)
    rent = r.randrange(40, 400) * 100; dep = rent * r.choice([1, 1.5]); notice = r.choice([30, 45, 60]); lf = r.choice([500, 750, 1000])
    lessor = r.choice(c.w["lessors"]); hirer = c.org
    S("agreement.lessor", lessor, "string"); S("agreement.renter", hirer, "string"); S("agreement.agreement_ref", c.ref("AGR"), "string"); S("agreement.item", r.choice(ITEMS), "string")
    S("agreement.start", start, "date"); S("agreement.end", end, "date"); S("agreement.monthly_rent", rent, "money"); S("agreement.deposit", dep, "money")
    S("agreement.notice_days", notice, "integer"); S("agreement.late_fee_per_day", lf, "money"); S("agreement.due_on_signing", rent + dep, "money")
    S("agreement.auto_renew", False, "boolean"); S("agreement.lessor_signed", True, "boolean"); S("agreement.renter_signed", True, "boolean")
    S("offer.quoted_rent", rent, "money"); S("offer.quoted_deposit", dep, "money"); S("offer.quote_date", day(start, -r.randint(10, 30)), "date")
    second = "offer"
    if rule == "rent_quote":
        text = "The monthly rent in the agreement must be the same as the monthly rent in the quotation."
        fm = cmp("eq", F("agreement.monthly_rent"), F("offer.quoted_rent"))
        if want is False: c.fix = ("agreement.monthly_rent", rent); S("agreement.monthly_rent", rent + r.choice([100, 500, 1000, -100])); S("agreement.due_on_signing", c.get("agreement.monthly_rent") + dep)
        if want is None: c.unknown("offer.quoted_rent")
    elif rule == "deposit_cap":
        mult = 2
        text = "The security deposit must not be more than two months' rent."
        fm = cmp("le", F("agreement.deposit"), {"mul": [F("agreement.monthly_rent"), K(mult)]})
        d = (rent * 2 if near(c) else rent) if want else rent * 2 + (r.choice([100, 500]) if near(c) else rent)
        if want is False: c.fix = ("agreement.deposit", rent)
        S("agreement.deposit", d); S("offer.quoted_deposit", d); S("agreement.due_on_signing", rent + d)
        if want is None: c.unknown("agreement.deposit")
    elif rule == "both_signed":
        text = "The agreement must be signed by both the lessor and the renter."
        fm = AND(TRUE("agreement.lessor_signed"), TRUE("agreement.renter_signed"))
        if want is False:
            w = r.choice(["agreement.lessor_signed", "agreement.renter_signed"]); c.fix = (w, True); S(w, False)
        if want is None: c.unknown("agreement.renter_signed")
    elif rule == "min_term":
        m = r.choice([90, 180, 360])
        text = f"The hire period, counting both the start date and the end date, must be at least {m} days."
        fm = cmp("ge", {"add": [{"days": [F("agreement.start"), F("agreement.end")]}, K(1)]}, K(m))
        n = (m if near(c) else m + 30) if want else m - (1 if near(c) else r.randint(10, 60))
        if want is False: c.fix = ("agreement.end", day(start, m + 5))
        S("agreement.end", day(start, n - 1))
        if want is None: c.unknown("agreement.end")
    elif rule == "notice":
        m = r.choice([30, 45, 60])
        text = f"The notice period for ending the agreement must be at least {m} days."
        fm = cmp("ge", F("agreement.notice_days"), K(m))
        v = (m if near(c) else m + 30) if want else m - (1 if near(c) else 15)
        if want is False: c.fix = ("agreement.notice_days", m + 15)
        S("agreement.notice_days", v)
        if want is None: c.unknown("agreement.notice_days", "referred")
    elif rule == "late_return":
        second = "return"
        text = "If the item was returned after the end date of the agreement, the return sheet must show a late fee of at least the daily late fee multiplied by the number of days late."
        fm = IF(cmp("gt", F("return.returned_on"), F("agreement.end")), cmp("ge", F("return.late_fee"), {"mul": [F("agreement.late_fee_per_day"), {"days": [F("agreement.end"), F("return.returned_on")]}]}))
        late = 0 if (want and r.random() < .5) else r.randint(1, 4)
        S("return.returned_on", day(end, late if late else (-r.randint(0, 3) if not near(c) else 0)), "date")
        S("return.late_fee", lf * late, "money"); S("return.condition", "Returned in working order", "string"); S("return.received_signed", True, "boolean")
        if not late: c.tags.append("looks_wrong_passes")
        if want is False:
            c.fix = ("return.late_fee", lf * late); S("return.late_fee", max(0, lf * late - (50 if near(c) else lf)))
        if want is None: c.unknown("return.returned_on")
    elif rule == "renew":
        text = "If the automatic renewal box is ticked, the notice period must be 45 days or less."
        fm = IF(TRUE("agreement.auto_renew"), cmp("le", F("agreement.notice_days"), K(45)))
        if want:
            if near(c): S("agreement.auto_renew", False); S("agreement.notice_days", 60); c.tags.append("looks_wrong_passes")
            else: S("agreement.auto_renew", True); S("agreement.notice_days", r.choice([30, 45]))
        else:
            S("agreement.auto_renew", True); S("agreement.notice_days", r.choice([46, 60, 90]))
            if want is False: c.fix = ("agreement.notice_days", 30)
            else: c.unknown("agreement.notice_days", "referred")
    elif rule == "signing_sum":
        text = "The amount stated as due on signing must equal one month's rent plus the security deposit."
        fm = cmp("eq", F("agreement.due_on_signing"), {"add": [F("agreement.monthly_rent"), F("agreement.deposit")]})
        if want is False: c.fix = ("agreement.due_on_signing", rent + dep); S("agreement.due_on_signing", rent + dep + r.choice([10, 100, -100, 1000]))
        if want is None: c.unknown("agreement.deposit")
    L = c.lab
    keys = ["agreement.notice_days", "agreement.late_fee_per_day"]
    c.paper("agreement", L("Hire Agreement", "Rental Contract", "Lease of Equipment and Space"), [
        ("fields", L("Parties", "Between", "The parties"), [(L("Lessor (owner)", "Owner", "Let by"), "agreement.lessor"), (L("Renter (hirer)", "Hirer", "Let to"), "agreement.renter"), (L("Agreement ref", "Contract no.", "Our ref"), "agreement.agreement_ref")]),
        ("fields", L("Hire", "Schedule", "What is rented"), [(L("Item rented", "Description", "Property / item"), "agreement.item", 3), (L("Start date", "Commences", "From"), "agreement.start"), (L("End date", "Expires", "Until (inclusive)"), "agreement.end"),
            (L("Monthly rent (INR)", "Rent per month (INR)", "Monthly charge (INR)"), "agreement.monthly_rent"), (L("Security deposit (INR)", "Refundable deposit (INR)", "Deposit held (INR)"), "agreement.deposit"),
            (L("Due on signing (INR)", "Payable at signature (INR)", "Initial payment (INR)"), "agreement.due_on_signing")]),
        ("text", L("Terms", "Clauses", "Conditions"), [
            "1. The renter keeps the item in good order and reports damage within one working day.",
            f"2. Either party may end this agreement by written notice. Notice period (days): {{agreement.notice_days}}.",
            f"3. An item returned after the end date is charged a late fee per day (INR): {{agreement.late_fee_per_day}}.",
            "4. Rent is due in advance on the first day of each month. Disputes are first discussed between the parties.",
            "5. The renter may not sublet the item without written consent of the lessor."], keys),
        ("checks", "", [(L("This agreement renews automatically at the end date", "Automatic renewal applies", "Tick if the term renews by itself"), "agreement.auto_renew")]),
        ("sign", L("Signatures", "Executed by", "Agreed"), [(L("For the lessor", "Lessor signature", "Signed, owner"), "agreement.lessor_signed"), (L("For the renter", "Renter signature", "Signed, hirer"), "agreement.renter_signed")]),
    ], org=lessor, addr=c.other_addr())
    if second == "offer":
        c.paper("offer", L("Quotation", "Rate Offer", "Price Quote"), [
            ("fields", "", [(L("Quoted on", "Date of quote", "Offer date"), "offer.quote_date"), (L("Quoted monthly rent (INR)", "Offered rate per month (INR)", "Monthly price (INR)"), "offer.quoted_rent"),
                (L("Quoted deposit (INR)", "Deposit asked (INR)", "Security amount (INR)"), "offer.quoted_deposit")]),
            ("text", "", [f"Prepared for {hirer}. This offer is open for 30 days from the date above. Delivery is charged separately."])], org=lessor, addr=c.other_addr())
    else:
        c.paper("return", L("Return Sheet", "Handback Record", "Check-in Note"), [
            ("fields", "", [(L("Returned on", "Date handed back", "Check-in date"), "return.returned_on"), (L("Late fee charged (INR)", "Overdue charge (INR)", "Extra days charge (INR)"), "return.late_fee"),
                (L("Condition", "State on return", "Remarks on condition"), "return.condition", 3)]),
            ("sign", "", [("Received by", "return.received_signed")])], org=lessor, addr=c.other_addr(), fill=True)
    return text, fm

# ------------------------------------------------------------------ 4 insurance claim with repair estimate
def claim(c, rule, want):
    r = c.r; S = c.set
    inc = iso(c.base); cover_from = day(inc, -r.randint(40, 300)); cover_to = day(cover_from, 364); within = r.choice([7, 14, 30])
    works = r.sample(["Front bumper replacement", "Left door panel repair", "Headlamp assembly", "Windscreen glass", "Paint and finishing", "Wheel alignment", "Radiator support", "Rear light unit", "Labour charges"], r.randint(3, 5))
    amts = [r.randrange(8, 120) * 100 for _ in works]
    total = sum(amts); excess = r.choice([1000, 2000, 2500]); limit = total + r.randrange(100, 900) * 100; report_above = r.choice([15000, 25000, 40000])
    plate = f"ZT {r.randint(1, 40):02d} {''.join(r.sample('ABCDEFGHJKLMNPRSTUV', 2))} {r.randint(1000, 9999)}"
    insurer = r.choice(c.w["insurers"]); garage = r.choice(c.w["garages"])
    S("form.claimant", c.person(), "string"); S("form.policy_ref", c.ref("POL"), "string"); S("form.vehicle_no", plate, "string"); S("form.incident_date", inc, "date")
    S("form.reported_date", day(inc, r.randint(1, within - 2)), "date"); S("form.amount_claimed", total - excess, "money")
    S("form.what_happened", r.choice(["Scraped a gate post while reversing", "Stone struck the windscreen", "Hit from behind at a junction", "Skidded into a kerb in rain"]), "string")
    S("form.police_report", True, "boolean"); S("form.claimant_signed", True, "boolean")
    S("estimate.vehicle_no", plate, "string"); S("estimate.estimate_date", day(inc, r.randint(1, 6)), "date"); S("estimate.total", total, "money")
    S("schedule.cover_from", cover_from, "date"); S("schedule.cover_to", cover_to, "date"); S("schedule.excess", excess, "money"); S("schedule.limit", limit, "money")
    def lines(): c.table("estimate.lines", [("work", "string"), ("amount", "money")], [dict(work=w, amount=a) for w, a in zip(works, amts)])
    lines()
    if rule == "in_cover":
        text = "The incident must have happened while the cover was in force (from the cover start date to the cover end date, both included)."
        fm = AND(cmp("ge", F("form.incident_date"), F("schedule.cover_from")), cmp("le", F("form.incident_date"), F("schedule.cover_to")))
        if want:
            if near(c):
                if r.random() < .5: S("schedule.cover_from", inc); S("schedule.cover_to", day(inc, 364))
                else: S("schedule.cover_to", inc); S("schedule.cover_from", day(inc, -364))
        elif want is False:
            c.fix = ("schedule.cover_to", day(inc, 200))
            gap = 1 if near(c) else r.randint(10, 60)
            if r.random() < .5: S("schedule.cover_from", day(inc, gap)); S("schedule.cover_to", day(inc, gap + 364))
            else: S("schedule.cover_to", day(inc, -gap)); S("schedule.cover_from", day(inc, -gap - 364))
        else: c.unknown("schedule.cover_to")
    elif rule == "report_time":
        text = f"The incident must be reported to the insurer within {within} days of the day it happened."
        fm = cmp("le", {"days": [F("form.incident_date"), F("form.reported_date")]}, K(within))
        g = (within if near(c) else 2) if want else within + (1 if near(c) else r.randint(5, 40))
        if want is False: c.fix = ("form.reported_date", day(inc, 2))
        S("form.reported_date", day(inc, g))
        if want is None: c.unknown(r.choice(["form.reported_date", "form.incident_date"]))
    elif rule == "amount":
        text = "The amount claimed must not be more than the repair estimate total less the policy excess."
        fm = cmp("le", F("form.amount_claimed"), {"sub": [F("estimate.total"), F("schedule.excess")]})
        a = (total - excess if near(c) else total - excess - 700) if want else total - excess + (r.choice([100, 200]) if near(c) else excess)
        if want is False: c.fix = ("form.amount_claimed", total - excess)
        S("form.amount_claimed", a)
        if want is None: c.unknown("schedule.excess", "referred")
    elif rule == "lines_sum":
        text = "The amounts listed on the repair estimate must add up exactly to the estimate total."
        fm = cmp("eq", F("estimate.total"), {"sum": {"table": "estimate.lines", "col": "amount"}})
        if want is False:
            c.fix = ("estimate.total", total); S("estimate.total", total + r.choice([100, 1000, -100, 500])); S("form.amount_claimed", c.get("estimate.total") - excess)
        if want is None: c.unknown(f"estimate.lines.{r.randrange(len(works))}.amount")
    elif rule == "same_vehicle":
        text = "The vehicle registration on the repair estimate must be the same as on the claim form."
        fm = cmp("eq", F("estimate.vehicle_no"), F("form.vehicle_no"))
        if want is False:
            c.fix = ("estimate.vehicle_no", plate)
            digits = plate[-4:]; other = digits
            while other == digits:
                l = list(digits); i = r.randrange(3); l[i], l[i + 1] = l[i + 1], l[i]
                if "".join(l) == digits: l[-1] = str((int(l[-1]) + 1) % 10)
                other = "".join(l)
            S("estimate.vehicle_no", plate[:-4] + other)
        if want is None: c.unknown("estimate.vehicle_no")
    elif rule == "police":
        text = f"If the amount claimed is more than {report_above:,}, the 'police report attached' box must be ticked."
        fm = IF(cmp("gt", F("form.amount_claimed"), K(report_above)), TRUE("form.police_report"))
        over = want is not True or r.random() < .5
        a = report_above + r.choice([100, 3000]) if over else (report_above if near(c) else report_above - 4000)
        k = max(range(len(amts)), key=lambda i: amts[i]); amts[k] += a + excess - sum(amts); 
        if amts[k] <= 0: amts[:] = [500] * len(amts); amts[k] = a + excess - 500 * (len(amts) - 1)
        lines(); S("estimate.total", a + excess); S("form.amount_claimed", a); S("schedule.limit", a + 30000)
        if not over: S("form.police_report", False); c.tags.append("looks_wrong_passes")
        if want is False: c.fix = ("form.police_report", True); S("form.police_report", False)
        if want is None: S("form.police_report", False); c.unknown("form.amount_claimed")
    elif rule == "estimate_after":
        text = "The repair estimate must not be dated before the day of the incident."
        fm = cmp("ge", F("estimate.estimate_date"), F("form.incident_date"))
        if want:
            if near(c): S("estimate.estimate_date", inc)
        elif want is False:
            c.fix = ("estimate.estimate_date", day(inc, 2)); S("estimate.estimate_date", day(inc, -1 if near(c) else -r.randint(5, 40)))
        else: c.unknown("estimate.estimate_date")
    elif rule == "limit":
        text = "The amount claimed must not exceed the policy's limit per claim."
        fm = cmp("le", F("form.amount_claimed"), F("schedule.limit"))
        a = c.get("form.amount_claimed")
        if want: S("schedule.limit", a if near(c) else a + 20000)
        else:
            c.fix = ("schedule.limit", a + 5000); S("schedule.limit", a - (100 if near(c) else r.randrange(20, 60) * 100))
        if want is None: c.unknown("schedule.limit", "referred")
    L = c.lab
    c.paper("form", L("Motor Claim Form", "Notice of Vehicle Damage", "Claim for Repair Costs"), [
        ("fields", L("Policyholder", "Claimant", "About you"), [(L("Claimant name", "Policyholder", "Your name"), "form.claimant"), (L("Policy ref", "Policy no.", "Cover ref"), "form.policy_ref"), (L("Vehicle registration", "Reg. number", "Vehicle no."), "form.vehicle_no")]),
        ("fields", L("The incident", "What and when", "Loss details"), [(L("Date of incident", "Incident happened on", "Date of loss"), "form.incident_date"), (L("Date reported", "Reported to insurer on", "Notified on"), "form.reported_date"),
            (L("Amount claimed (INR)", "Sum claimed (INR)", "You are claiming (INR)"), "form.amount_claimed"), (L("What happened", "Description", "Short account"), "form.what_happened", 3)]),
        ("checks", "", [(L("Police report attached", "A police report is enclosed", "Police report: enclosed"), "form.police_report"), ]),
        ("text", "", ["I declare that the details above are true and complete to the best of my knowledge."]),
        ("sign", "", [(L("Signature of claimant", "Claimant signs here", "Signed"), "form.claimant_signed")])], org=insurer, addr=c.other_addr(), fill=True)
    c.paper("estimate", L("Repair Estimate", "Estimate of Repairs", "Workshop Quotation"), [
        ("fields", "", [(L("Vehicle registration", "Reg.", "Vehicle"), "estimate.vehicle_no"), (L("Estimate date", "Dated", "Prepared on"), "estimate.estimate_date")]),
        ("table", L("Work and parts", "Proposed repairs", "Items"), "estimate.lines", [("work", L("Description", "Job", "Work"), "text", None), ("amount", L("Amount (INR)", "Cost (INR)", "INR"), "text", None)], len(works)),
        ("fields", "", [(L("Estimate total (INR)", "Total estimated cost (INR)", "Grand total (INR)"), "estimate.total", 2)]),
        ("text", "", ["Prices are valid for 15 days. Hidden damage found on dismantling is quoted separately."])], org=garage, addr=c.other_addr())
    c.paper("schedule", L("Policy Schedule", "Cover Summary", "Certificate of Cover"), [
        ("fields", "", [(L("Cover starts", "In force from", "Period from"), "schedule.cover_from"), (L("Cover ends", "In force until", "Period to"), "schedule.cover_to"),
            (L("Excess per claim (INR)", "Deductible (INR)", "You pay first (INR)"), "schedule.excess"), (L("Limit per claim (INR)", "Maximum payable per claim (INR)", "Claim ceiling (INR)"), "schedule.limit")]),
        ("text", "", ["Cover applies to accidental damage. Wear and tear, and mechanical breakdown, are not covered."])], org=insurer, addr=c.other_addr())
    return text, fm

# ------------------------------------------------------------------ 5 equipment safety checklist
CHECKS = {
 "Forklift truck": ["Tyres and wheels", "Forks and mast", "Hydraulic hoses", "Service brake", "Parking brake", "Horn", "Warning lights", "Seat belt", "Steering", "Fluid leaks"],
 "Scissor lift": ["Guard rails", "Platform gate", "Emergency stop", "Emergency lowering", "Hydraulic hoses", "Tyres", "Control labels", "Battery charge", "Tilt alarm", "Fluid leaks"],
 "Portable generator": ["Fuel cap", "Exhaust guard", "Earthing point", "Output sockets", "Circuit breaker", "Oil level", "Coolant level", "Battery terminals", "Cables", "Fluid leaks"],
 "Overhead hoist": ["Hook and latch", "Load chain", "Pendant control", "Limit switch", "Emergency stop", "Brake", "Rating plate", "Trolley wheels", "Warning labels", "Cables"]}
def checklist(c, rule, want):
    r = c.r; S = c.set
    kind = r.choice(list(CHECKS)); n = r.randint(7, 10); items = r.sample(CHECKS[kind], n)
    insp = iso(c.base); meter = r.randrange(800, 9000); last = meter - r.randint(30, 200); interval = r.choice([200, 250, 500])
    results = ["OK"] * n
    for i in r.sample(range(n), r.choice([0, 0, 1])): results[i] = "N/A"
    S("sheet.equipment", kind, "string"); S("sheet.equipment_ref", c.ref("EQ"), "string"); S("sheet.inspection_date", insp, "date"); S("sheet.inspector", c.person(), "string")
    S("sheet.hour_meter", meter, "integer"); S("sheet.last_service_hours", last, "integer"); S("sheet.next_service_due", day(insp, r.randint(10, 90)), "date"); S("sheet.extinguisher_expiry", day(insp, r.randint(30, 300)), "date")
    S("sheet.safe_to_use", "Yes", "choice"); S("sheet.defect_note", "", "string"); S("sheet.inspector_signed", True, "boolean"); S("sheet.supervisor_signed", True, "boolean")
    def tbl(): c.table("sheet.items", [("item", "string"), ("result", "choice")], [dict(item=a, result=b) for a, b in zip(items, results)])
    def count(v): return {"count": {"table": "sheet.items", "where": cmp("eq", {"col": "result"}, K(v))}}
    j = r.randrange(n)
    def defect():
        results[j] = "Defect"; S("sheet.defect_note", f"{items[j]} " + r.choice(["worn, needs replacing", "damaged, reported", "loose, to be fixed", "not working"])); S("sheet.safe_to_use", "No")
    if rule == "all_marked":
        text = "Every check item on the sheet must have one of the boxes OK, Defect or N/A ticked."
        fm = cmp("eq", count("blank"), K(0))
        if want is False: c.fix = (f"sheet.items.{j}.result", "OK"); results[j] = "blank"
    elif rule == "no_defect":
        text = "No check item may be marked Defect."
        fm = cmp("eq", count("Defect"), K(0))
        if want is False: defect(); c.fix = (f"sheet.items.{j}.result", "OK")
        elif want and near(c): results[j] = "N/A"; S("sheet.defect_note", "Paint scratched on side panel, cosmetic only"); c.tags.append("looks_wrong_passes")
    elif rule == "unsafe_if_defect":
        text = "If any item is marked Defect, the 'Safe to use' answer must be No."
        fm = IF(cmp("gt", count("Defect"), K(0)), cmp("eq", F("sheet.safe_to_use"), K("No")))
        if want:
            if near(c): S("sheet.safe_to_use", "No"); S("sheet.defect_note", "Held back until supervisor walk-round"); c.tags.append("looks_wrong_passes")
            else: defect()
        else:
            defect(); S("sheet.safe_to_use", "Yes")
            if want is False: c.fix = ("sheet.safe_to_use", "No")
    elif rule == "note_if_defect":
        text = "If any item is marked Defect, a defect note must be written on the sheet."
        fm = IF(cmp("gt", count("Defect"), K(0)), {"present": F("sheet.defect_note")})
        if want:
            if not near(c): defect()
            else: c.tags.append("looks_wrong_passes")
        else: defect(); c.fix = ("sheet.defect_note", c.get("sheet.defect_note")); S("sheet.defect_note", "")
    elif rule == "service_date":
        text = "The inspection must not be dated after the next service due date shown on the sheet."
        fm = cmp("le", F("sheet.inspection_date"), F("sheet.next_service_due"))
        g = (0 if near(c) else 45) if want else -(1 if near(c) else r.randint(7, 90))
        if want is False: c.fix = ("sheet.next_service_due", day(insp, 30))
        S("sheet.next_service_due", day(insp, g))
        if want is None: c.unknown("sheet.next_service_due")
    elif rule == "extinguisher":
        text = "The fire extinguisher's expiry date must be after the inspection date."
        fm = cmp("gt", F("sheet.extinguisher_expiry"), F("sheet.inspection_date"))
        g = (1 if near(c) else 200) if want else -(0 if near(c) else r.randint(5, 120))
        if want is False: c.fix = ("sheet.extinguisher_expiry", day(insp, 180))
        S("sheet.extinguisher_expiry", day(insp, g))
        if want is None: c.unknown("sheet.extinguisher_expiry")
    elif rule == "hours":
        text = f"The hour meter reading must be no more than {interval} hours above the reading at the last service."
        fm = cmp("le", {"sub": [F("sheet.hour_meter"), F("sheet.last_service_hours")]}, K(interval))
        g = (interval if near(c) else interval // 2) if want else interval + (1 if near(c) else r.randint(20, 300))
        if want is False: c.fix = ("sheet.hour_meter", c.get("sheet.hour_meter") - g + interval - 20)
        S("sheet.last_service_hours", meter - g)
        if want is None: c.unknown(r.choice(["sheet.hour_meter", "sheet.last_service_hours"]))
    elif rule == "both_signed":
        text = "The sheet must be signed by the inspector and by the supervisor."
        fm = AND(TRUE("sheet.inspector_signed"), TRUE("sheet.supervisor_signed"))
        if want is False:
            w = r.choice(["sheet.inspector_signed", "sheet.supervisor_signed"]); c.fix = (w, True); S(w, False)
        if want is None: c.unknown("sheet.supervisor_signed")
    tbl()
    if want is None and rule == "all_marked": c.unknown(f"sheet.items.{j}.result")
    if want is None and rule == "no_defect": c.unknown(f"sheet.items.{j}.result")
    if want is None and rule == "unsafe_if_defect": c.unknown("sheet.safe_to_use")
    if want is None and rule == "note_if_defect":
        S("sheet.defect_note", ""); c.unknown(f"sheet.items.{j}.result")
    L = c.lab
    c.paper("sheet", L("Pre-use Inspection Checklist", "Daily Equipment Check", "Safety Inspection Sheet"), [
        ("fields", L("Equipment", "Unit inspected", "Machine"), [(L("Equipment type", "Type", "Machine"), "sheet.equipment"), (L("Equipment ref", "Unit no.", "Asset ref"), "sheet.equipment_ref"), (L("Inspection date", "Checked on", "Date of check"), "sheet.inspection_date"),
            (L("Inspector", "Checked by", "Operator"), "sheet.inspector"), (L("Hour meter", "Running hours now", "Meter reading (h)"), "sheet.hour_meter"), (L("Hours at last service", "Last service at (h)", "Meter at last service"), "sheet.last_service_hours"),
            (L("Next service due", "Service due by", "Service before"), "sheet.next_service_due"), (L("Extinguisher expiry", "Fire extinguisher valid to", "Extinguisher expires"), "sheet.extinguisher_expiry")]),
        ("table", L("Checks", "Tick one box per line", "Condition of parts"), "sheet.items", [("item", L("Check item", "Part", "What to look at"), "text", None), ("result", "", "ticks", ["OK", "Defect", "N/A"])], n),
        ("fields", "", [(L("Defect note", "Faults found", "Remarks on defects"), "sheet.defect_note", 3)]),
        ("choice", "", [(L("Safe to use", "Fit for use today", "Release for use"), "sheet.safe_to_use", ["Yes", "No"])]),
        ("sign", "", [(L("Inspector signature", "Signed, inspector", "Operator signs"), "sheet.inspector_signed"), (L("Supervisor signature", "Signed, supervisor", "Supervisor signs"), "sheet.supervisor_signed")])], fill=True)
    return text, fm

# ------------------------------------------------------------------ 6 job application against requirements
QUALS = ["Diploma in Mechanical Trades", "Certificate in Electrical Fitting", "Bachelor of Commerce", "Diploma in Logistics", "Certificate in Food Handling", "Higher Secondary"]
COURSES = ["Working at Height", "Forklift Operation", "First Aid at Work", "Electrical Safety Awareness", "Food Hygiene Level 2", "Confined Space Entry"]
def application(c, rule, want):
    r = c.r; S = c.set
    app = iso(c.base); name = c.person(); miny = r.randint(2, 6); hours = r.choice([8, 16, 24, 40]); maxpay = r.randrange(250, 900) * 100
    quals = r.sample(QUALS, 3); course = r.choice(COURSES)
    S("form.applicant", name, "string"); S("form.role", r.choice(["Warehouse Operator", "Maintenance Technician", "Site Assistant", "Kitchen Supervisor", "Dispatch Coordinator"]), "string")
    S("form.applied_on", app, "date"); S("form.years_experience", miny + r.randint(1, 5), "integer"); S("form.qualification", quals[r.randrange(3)], "string")
    S("form.expected_pay", maxpay - r.randrange(10, 60) * 100, "money"); S("form.available_from", day(app, r.randint(10, 30)), "date")
    S("form.has_licence", True, "boolean"); S("form.signed", True, "boolean")
    S("role.min_years", miny, "integer"); S("role.accepted", ", ".join(quals), "string"); S("role.required_course", course, "string"); S("role.min_hours", hours, "integer")
    S("role.max_pay", maxpay, "money"); S("role.start_by", day(app, 45), "date"); S("role.licence_needed", "Yes", "choice")
    S("cert.holder", name, "string"); S("cert.course", course, "string"); S("cert.hours", hours + r.choice([0, 2, 8]), "integer")
    S("cert.issued", day(app, -r.randint(60, 600)), "date"); S("cert.valid_until", day(app, r.randint(60, 700)), "date"); S("cert.cert_no", c.ref("CRT"), "string"); S("cert.trainer_signed", True, "boolean")
    if rule == "experience":
        text = "The applicant's years of experience must be at least the minimum in the role requirements."
        fm = cmp("ge", F("form.years_experience"), F("role.min_years"))
        v = (miny if near(c) else miny + 3) if want else miny - (1 if near(c) else r.randint(1, miny))
        if want is False: c.fix = ("form.years_experience", miny + 1)
        S("form.years_experience", v)
        if want is None: c.unknown("form.years_experience")
    elif rule == "qualification":
        text = "The applicant's qualification must be one of those the role requirements accept."
        fm = {"in": [F("form.qualification"), F("role.accepted")]}
        if want:
            if near(c): S("form.qualification", quals[2])
        else:
            c.fix = ("form.qualification", quals[0]); S("form.qualification", r.choice([q for q in QUALS if q not in quals]))
            if want is None: c.unknown("form.qualification")
    elif rule == "name":
        text = "The name on the training certificate must be the same person's name as on the application."
        fm = cmp("eq", F("cert.holder"), F("form.applicant"))
        if want is False:
            c.fix = ("cert.holder", name); first, last = name.split()
            S("cert.holder", f"{r.choice([x for x in c.w['first'] if x != first])} {last}" if near(c) else c.person())
        if want is None: c.unknown("cert.holder")
    elif rule == "cert_valid":
        text = "The training certificate must still be valid on the date of the application (the valid-until date counts as valid)."
        fm = cmp("ge", F("cert.valid_until"), F("form.applied_on"))
        g = (0 if near(c) else 400) if want else -(1 if near(c) else r.randint(20, 300))
        if want is False: c.fix = ("cert.valid_until", day(app, 365))
        S("cert.valid_until", day(app, g))
        if want is None: c.unknown("cert.valid_until")
    elif rule == "hours":
        text = "The certificate must show at least the minimum training hours the role requires."
        fm = cmp("ge", F("cert.hours"), F("role.min_hours"))
        v = (hours if near(c) else hours + 8) if want else hours - (1 if near(c) else hours // 2)
        if want is False: c.fix = ("cert.hours", hours + 4)
        S("cert.hours", v)
        if want is None: c.unknown("role.min_hours", "referred")
    elif rule == "signed":
        text = "The application declaration must be signed by the applicant and the certificate must be signed by the trainer."
        fm = AND(TRUE("form.signed"), TRUE("cert.trainer_signed"))
        if want is False:
            w = r.choice(["form.signed", "cert.trainer_signed"]); c.fix = (w, True); S(w, False)
        if want is None: c.unknown("cert.trainer_signed")
    elif rule == "pay":
        text = "The pay the applicant expects must not be more than 5% above the maximum pay in the role requirements."
        fm = cmp("le", F("form.expected_pay"), F("role.max_pay"), pct=5)
        cap = maxpay * 105 // 100
        v = (cap if near(c) else maxpay) if want else cap + (100 if near(c) else maxpay // 5 // 100 * 100)
        if want and v > maxpay: c.tags.append("looks_wrong_passes")
        if want is False: c.fix = ("form.expected_pay", maxpay)
        S("form.expected_pay", v)
        if want is None: c.unknown("role.max_pay", "referred")
    elif rule == "licence":
        text = "If the role requirements say a driving licence is needed, the applicant must have ticked that they hold one."
        fm = IF(cmp("eq", F("role.licence_needed"), K("Yes")), TRUE("form.has_licence"))
        if want:
            if near(c): S("role.licence_needed", "No"); S("form.has_licence", False); c.tags.append("looks_wrong_passes")
        else:
            S("form.has_licence", False)
            if want is False: c.fix = ("form.has_licence", True)
            else: c.unknown("role.licence_needed")
    elif rule == "course":
        text = "The course named on the certificate must be the course the role requires."
        fm = cmp("eq", F("cert.course"), F("role.required_course"))
        if want is False: c.fix = ("cert.course", course); S("cert.course", r.choice([x for x in COURSES if x != course]))
        if want is None: c.unknown("cert.course")
    L = c.lab
    c.paper("form", L("Job Application", "Application for Employment", "Candidate Form"), [
        ("fields", L("Applicant", "About the candidate", "Your details"), [(L("Full name", "Applicant name", "Candidate"), "form.applicant"), (L("Position applied for", "Role", "Vacancy"), "form.role"), (L("Date of application", "Applied on", "Today's date"), "form.applied_on")]),
        ("fields", L("Background", "Experience and terms", "Suitability"), [(L("Years of relevant experience", "Experience (years)", "Years in similar work"), "form.years_experience"), (L("Highest qualification", "Qualification held", "Education"), "form.qualification", 2),
            (L("Expected monthly pay (INR)", "Salary expected per month (INR)", "Pay sought (INR)"), "form.expected_pay"), (L("Available from", "Can start on", "Earliest start"), "form.available_from")]),
        ("checks", "", [(L("I hold a current driving licence", "Current driving licence: yes", "Tick if you can drive and hold a licence"), "form.has_licence")]),
        ("text", "", ["I confirm that the information given here is correct."]),
        ("sign", "", [(L("Applicant signature", "Declaration signed", "Signature"), "form.signed")])], fill=True)
    c.paper("role", L("Role Requirements", "Vacancy Criteria", "Person Specification"), [
        ("fields", "", [(L("Minimum experience (years)", "Years required at least", "Experience needed (years)"), "role.min_years"), (L("Accepted qualifications", "Qualifications we accept", "Any one of"), "role.accepted", 3),
            (L("Required training course", "Course needed", "Mandatory training"), "role.required_course", 2), (L("Minimum training hours", "Course hours at least", "Hours of training needed"), "role.min_hours"),
            (L("Maximum monthly pay (INR)", "Pay ceiling per month (INR)", "Budgeted pay up to (INR)"), "role.max_pay"), (L("Start by", "Join no later than", "Latest start date"), "role.start_by"),
            (L("Driving licence needed", "Licence required", "Must drive"), "role.licence_needed")]),
        ("text", "", ["Shortlisting is done against these points only. Interviews follow."])])
    c.paper("cert", L("Certificate of Training", "Course Completion Certificate", "Training Record"), [
        ("fields", "", [(L("This certifies that", "Awarded to", "Trainee"), "cert.holder", 3), (L("Has completed the course", "Course title", "Programme"), "cert.course", 2), (L("Duration (hours)", "Training hours", "Contact hours"), "cert.hours"),
            (L("Date of issue", "Issued on", "Completed on"), "cert.issued"), (L("Valid until", "Expires on", "Renew before"), "cert.valid_until"), (L("Certificate no.", "Record ref", "Serial"), "cert.cert_no")]),
        ("sign", "", [(L("Trainer signature", "Course instructor", "Signed for the centre"), "cert.trainer_signed")])], org=r.choice(c.w["trainers"]), addr=c.other_addr())
    return text, fm

KINDS = {
 "leave": (leave, ["balance", "notice", "note", "note_dates", "day_count", "signed", "max_run", "cover"]),
 "expense": (expense, ["sum_receipts", "sum_lines", "in_trip", "deadline", "approval", "meal", "all_attached", "categories"]),
 "rental": (rental, ["rent_quote", "deposit_cap", "both_signed", "min_term", "notice", "late_return", "renew", "signing_sum"]),
 "insurance": (claim, ["in_cover", "report_time", "amount", "lines_sum", "same_vehicle", "police", "estimate_after", "limit"]),
 "checklist": (checklist, ["all_marked", "no_defect", "unsafe_if_defect", "note_if_defect", "service_date", "extinguisher", "hours", "both_signed"]),
 "application": (application, ["experience", "qualification", "name", "cert_valid", "hours", "signed", "pay", "licence"]),
}
# rules for which a "not sure" case can be built (a needed value can be unreadable or only referred to)
CAN_UNKNOWN = {
 "leave": ["balance", "notice", "note", "note_dates", "day_count", "max_run", "cover"],
 "expense": ["sum_receipts", "sum_lines", "in_trip", "deadline", "approval", "meal", "categories"],
 "rental": ["rent_quote", "deposit_cap", "min_term", "notice", "late_return", "renew", "signing_sum"],
 "insurance": ["in_cover", "report_time", "amount", "lines_sum", "same_vehicle", "police", "estimate_after", "limit"],
 "checklist": ["all_marked", "no_defect", "unsafe_if_defect", "note_if_defect", "service_date", "extinguisher", "hours"],
 "application": ["experience", "qualification", "name", "cert_valid", "hours", "pay", "licence"],
}
