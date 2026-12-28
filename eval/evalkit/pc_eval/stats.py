"""Scores and intervals. A unit is {unit id: (dataset, cluster, 0/1)}. The score of a skill is the plain average of
its datasets' shares, so a big dataset does not dominate. Intervals resample whole clusters (a set, a paper, a case)
inside each dataset."""
import math
import random

Z95 = 1.959964


def wilson(k, n, z=Z95):
    if not n:
        return (0.0, 1.0)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, c - h), min(1.0, c + h))


def prop(k, n):
    lo, hi = wilson(k, n)
    return {"k": k, "n": n, "rate": (k / n) if n else None, "lo": lo, "hi": hi}


def _grouped(units, values):
    """{dataset: [[sum, count] per cluster]}"""
    out = {}
    for uid, (dataset, cluster, _) in units.items():
        c = out.setdefault(dataset, {}).setdefault(cluster, [0, 0])
        c[0] += values[uid]
        c[1] += 1
    return {d: [tuple(c) for _, c in sorted(v.items())] for d, v in sorted(out.items())}


def _mean(grouped):
    shares = [sum(a for a, _ in cs) / sum(n for _, n in cs) for cs in grouped.values()]
    return sum(shares) / len(shares) if shares else None


def _boot(grouped, level, reps, seed):
    rng = random.Random(seed)
    vals = sorted(_mean({d: rng.choices(cs, k=len(cs)) for d, cs in grouped.items()}) for _ in range(reps))
    lo = int((1 - level) / 2 * reps)
    return vals[lo], vals[reps - 1 - lo]


def score(units, level=0.95, reps=1500, seed=7):
    """{k, n, rate (dataset average), lo, hi, datasets: {name: prop}}. With one dataset of single-value clusters
    the interval is Wilson's, which behaves better for small counts and shares near 0 or 1."""
    values = {u: v[2] for u, v in units.items()}
    grouped = _grouped(units, values)
    out = {"k": sum(values.values()), "n": len(values), "rate": _mean(grouped), "lo": None, "hi": None,
           "datasets": {d: prop(sum(a for a, _ in cs), sum(n for _, n in cs)) for d, cs in grouped.items()}}
    if not grouped:
        return out
    if len(grouped) == 1 and all(n == 1 for cs in grouped.values() for _, n in cs):
        out["lo"], out["hi"] = wilson(out["k"], out["n"])
    else:
        out["lo"], out["hi"] = _boot(grouped, level, reps, seed)
        if out["rate"] in (0.0, 1.0):       # the bootstrap cannot widen an all-right or all-wrong result
            n = sum(len(cs) for cs in grouped.values())
            out["lo"], out["hi"] = wilson(round(out["rate"] * n), n)
    return out


def paired(a, b, level=0.95, reps=1500, seed=7):
    """Difference b - a over the units both have, with a cluster bootstrap interval and McNemar's exact p."""
    keys = sorted(set(a) & set(b), key=repr)
    units = {k: a[k] for k in keys}
    diffs = {k: b[k][2] - a[k][2] for k in keys}
    grouped = _grouped(units, diffs)
    better = sum(1 for k in keys if diffs[k] > 0)
    worse = sum(1 for k in keys if diffs[k] < 0)
    lo, hi = _boot(grouped, level, reps, seed) if keys else (None, None)
    m = better + worse
    p = min(1.0, 2 * sum(math.comb(m, i) for i in range(min(better, worse) + 1)) / 2 ** m) if m else 1.0
    return {"units": len(keys), "diff": _mean(grouped) or 0.0, "lo": lo, "hi": hi, "level": level, "better": better,
            "worse": worse, "mcnemar_p": p}
