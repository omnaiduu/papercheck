"""Name matching without a model, and helpers shared by the scorer."""
import difflib
import re

from . import normalize as N
from .schemas import PAPERS


def tokens(s):
    return set(re.findall(r"[a-z]+|\d+(?:\.\d+)?", N.text(s)))


def ratio(a, b):
    return difflib.SequenceMatcher(None, " ".join(sorted(tokens(a))), " ".join(sorted(tokens(b)))).ratio()


def jaccard(a, b):
    x, y = tokens(a), tokens(b)
    return len(x & y) / len(x | y) if x | y else 0.0


def numbers_agree(a, b):
    num = lambda s: sorted(t for t in tokens(s) if t[0].isdigit())
    return ratio(a, b) if num(a) == num(b) else 0.0


METHODS = {"fuzzy": ratio, "tokens": jaccard, "fuzzy+same numbers": numbers_agree}
THRESHOLDS = [i / 20 for i in range(2, 20)]


def pair_up(a, b, score, threshold):
    """Greedy one-to-one pairs (i, j), 1-based."""
    cand = sorted(((score(x, y), i, j) for i, x in enumerate(a, 1) for j, y in enumerate(b, 1)),
                  key=lambda t: (-t[0], t[1], t[2]))
    left, right, out = set(), set(), []
    for s, i, j in cand:
        if s >= threshold and i not in left and j not in right:
            left.add(i)
            right.add(j)
            out.append((i, j))
    return out


def text_matches(names, method, threshold):
    """Match rows from plain string similarity: order lines first, then delivery note to bill for the rest."""
    score = METHODS[method]
    o, d, i = (names[p] for p in PAPERS)
    od = dict(pair_up(o, d, score, threshold))
    oi = dict(pair_up(o, i, score, threshold))
    rows = [{"order": k, "delivery_note": od.get(k), "invoice": oi.get(k)} for k in range(1, len(o) + 1)]
    free_d = [k for k in range(1, len(d) + 1) if k not in od.values()]
    free_i = [k for k in range(1, len(i) + 1) if k not in oi.values()]
    for a, b in pair_up([d[k - 1] for k in free_d], [i[k - 1] for k in free_i], score, threshold):
        rows.append({"order": None, "delivery_note": free_d[a - 1], "invoice": free_i[b - 1]})
    return rows


def partners(rows, counts):
    """{(paper, line): frozenset of (paper, line) partners} for every printed line; None marks a line used twice."""
    out = {(p, k): set() for p in PAPERS for k in range(1, counts[p] + 1)}
    seen = {}
    for row in rows:
        here = [(p, row.get(p)) for p in PAPERS if row.get(p) is not None]
        for x in here:
            if x not in out:
                out[x] = {("?", 0)}          # a line number that does not exist
                continue
            seen[x] = seen.get(x, 0) + 1
            out[x] |= {y for y in here if y != x}
    for x, n in seen.items():
        if n > 1:
            out[x].add(("twice", 0))
    return {k: frozenset(v) for k, v in out.items()}
