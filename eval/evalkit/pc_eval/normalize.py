"""Value normalisation. These rules decide what counts as a format-only difference, so they are stated here
and printed in every report (RULES)."""
import datetime as dt
import re
import unicodedata
from decimal import Decimal, InvalidOperation

RULES = [
    "text: Unicode NFKC, case ignored, runs of spaces collapsed, quote/dash styles unified, leading/trailing punctuation ignored",
    "descriptions: additionally the multiply sign equals x and spaces are ignored ('15 mm' = '15mm')",
    "addresses: punctuation, line breaks and spaces ignored",
    "codes and document numbers: all spaces ignored; every other character must match",
    "numbers and money: currency marks and thousands separators ignored (1,250.00 = 1250); value must be exact (within 0.005)",
    "Indonesian receipts (CORD): '.' or ',' before exactly three digits is a thousands separator (24.000 = 24000)",
    "dates: compared as calendar dates; numeric dates read day-first unless the dataset says month-first (US pages)",
    "units: respellings only (bags=bag, pcs/No./EA=Nos, MT/tonne=ton, mtr=m ...); no pack conversions",
    "handwritten remark: same text rule; any wording difference is wrong",
]

_UNITS = {
    "bag": "bags", "nos": "pcs pc no no. ea each nos. nr", "ton": "mt tonne tonnes tons", "box": "bx boxes",
    "coil": "coils", "m": "mtr mtrs meter meters metre metres", "tin": "tins", "kg": "kgs kg.", "pkt": "packet packets pkts pack packs",
    "roll": "rolls", "ream": "reams", "pail": "pails", "can": "cans", "pair": "pairs",
}
UNIT_MAP = {a: k for k, v in _UNITS.items() for a in [k] + v.split()}


def text(s):
    s = unicodedata.normalize("NFKC", str(s)).casefold()
    s = s.translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "×": "x"}))
    s = re.sub(r"\s+", " ", s).strip()
    return s.strip(" .,;:-")


def description(s):
    return re.sub(r"\s", "", text(s))


def address(s):
    return re.sub(r"[\W_]", "", text(s))


def code(s):
    return re.sub(r"\s", "", text(s))


def unit(s):
    t = text(s)
    return UNIT_MAP.get(t, t)


def number(v, style="western"):
    """Decimal, or None if the value is not a number."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        try:
            d = Decimal(str(v))
        except InvalidOperation:
            return None
        return d if d.is_finite() else None
    s = unicodedata.normalize("NFKC", str(v)).strip().casefold()
    s = re.sub(r"(rs\.?|inr|idr|usd|php|thb|eur|gbp|rp\.?|[₹$€£₱฿@%])", "", s)
    s = re.sub(r"/-$", "", s).replace(" ", "")
    if style == "id":
        if re.fullmatch(r"-?\d{1,3}([.,]\d{3})+", s):
            s = re.sub(r"[.,]", "", s)
        elif re.fullmatch(r"-?\d{1,3}(\.\d{3})*,\d{1,2}", s):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    else:
        s = s.replace(",", "")
    if not re.fullmatch(r"-?\d+(\.\d+)?|-?\.\d+", s):
        return None
    return Decimal(s)


_DATE_FORMS = ["%Y-%m-%d", "%Y/%m/%d", "%d-%b-%Y", "%d-%B-%Y", "%d %b %Y", "%d %B %Y", "%B %d %Y", "%b %d %Y",
               "%d-%b-%y", "%d %b %y"]


def date(v, order="DMY"):
    """datetime.date or None."""
    s = str(v).strip().replace(",", " ")
    s = re.sub(r"(?<=\d)(st|nd|rd|th)\b", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).replace("Sept ", "Sep ")
    forms = _DATE_FORMS + (["%m/%d/%Y", "%m-%d-%Y"] if order == "MDY" else ["%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y"])
    for f in forms:
        try:
            return dt.datetime.strptime(s, f).date()
        except ValueError:
            pass
    return None


def same(kind, truth, got, date_order="DMY", money_style="western"):
    """Is the answered value the same value as the printed one?"""
    if got is None:
        return False
    if kind == "integer":
        kind = "number"
    if kind == "boolean":
        kind = "bool"
    if kind == "choice":
        kind = "text"
    if kind == "string":
        kind = "desc"
    if kind in ("money", "number"):
        a, b = number(truth, money_style), number(got, money_style)
        return a is not None and b is not None and abs(a - b) <= Decimal("0.005")
    if kind == "date":
        a, b = date(truth, date_order), date(got, date_order)
        return a is not None and a == b
    if kind == "bool":
        g = str(got).strip().casefold()
        return g in ("true", "false") and (g == "true") == bool(truth)
    f = {"text": text, "desc": description, "address": address, "code": code, "unit": unit}[kind]
    return f(truth) == f(got)


def kind_of(value):
    """Type of a free-text truth value (question answering): number, date, or text compared without spaces."""
    if number(value) is not None:
        return "number"
    return "date" if date(value) is not None else "desc"
