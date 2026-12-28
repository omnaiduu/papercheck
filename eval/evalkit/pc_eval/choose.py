"""The selection rule, fixed before any result is seen. Practice results only.

Per family (extract, classify, match, judgment):
 1. Main measure: the skill's score on practice (each dataset's share right, then a plain average).
    A failed or missing answer is wrong.
 2. best = highest main measure; ties go to the lower safety count, then the simpler prompt.
 3. A variant is 'within noise' of best if the cluster bootstrap interval (whole sets/papers resampled, %d%% two-sided)
    of (best - variant) includes 0.
 4. Safety guard: its safety count (extract: made-up values and extra lines; match: wrong pairs; classify and judgment:
    confident wrong answers) must not exceed best's.
 5. Pick the simplest (lowest rank) variant that passes 3 and 4. best always passes.
A family with no practice data or no usable answers keeps its default.
For reading, P0 is reported as the baseline but cannot be chosen: every candidate defines the statuses."""
from . import prompts as P, score as SC, stats

LEVEL = 0.80          # deliberately looser than the 95%% used for reporting: this is a pick, not a claim
__doc__ = __doc__ % int(LEVEL * 100)

SKILL = {"extract": "extraction", "classify": "classification", "match": "matching", "judgment": "judgment"}


def _units(family, evs):
    return {uid: v for e in evs for s, uid, v in e["points"] if s == SKILL[family]}


def pick(family, by_variant, level=LEVEL):
    info = {}
    for v, evs in by_variant.items():
        units = _units(family, evs)
        s = stats.score(units)
        info[v] = {"rate": s["rate"] or 0.0, "k": s["k"], "n": s["n"], "safety": SC.safety(family, evs),
                   "answered": sum(1 for e in evs if e["answer"] is not None), "rank": P.VARIANTS[family][v][0]}
    allowed = [v for v in info if v not in P.NEVER_CHOSEN.get(family, ())] or list(info)
    best = min(allowed, key=lambda v: (-info[v]["rate"], info[v]["safety"], info[v]["rank"]))
    top = _units(family, by_variant[best])
    for v in info:
        d = stats.paired(_units(family, by_variant[v]), top, level)
        info[v].update(behind_best=d["diff"], behind_lo=d["lo"], behind_hi=d["hi"],
                       within_noise=v == best or d["lo"] <= 1e-12, safe=info[v]["safety"] <= info[best]["safety"])
    chosen = min((v for v in allowed if info[v]["within_noise"] and info[v]["safe"]), key=lambda v: info[v]["rank"])
    return {"chosen": chosen, "best": best, "variants": info}


def choose(practice_keys, results):
    wrong = [k["id"] for k in practice_keys if k["split"] != "practice"]
    if wrong:
        raise ValueError("the key holds non-practice cases (%s ...); refusing" % wrong[0])
    stray = [i for i in results if not i.startswith("practice.")]
    if stray:
        raise ValueError("results hold non-practice ids (%s ...); refusing" % sorted(stray)[0])
    evs = SC.evaluate_all(practice_keys, results)
    if not any(e["answer"] is not None for e in evs):
        raise ValueError("no usable practice answers; nothing chosen")
    out = {"level": LEVEL, "families": {}, "choice": {}}
    for family in P.VARIANTS:
        by = {}
        for e in evs:
            if P.FAMILY.get(e["key"]["req"]) == family:
                by.setdefault(e["key"]["variant"], []).append(e)
        if "lines" in by:              # not sent where it changes nothing: those answers are the 'null' ones
            sent = {(e["key"]["dataset"], e["key"]["case_id"], e["key"]["mode"], e["key"]["req"]) for e in by["lines"]}
            by["lines"] += [e for e in by.get("null", []) if (e["key"]["dataset"], e["key"]["case_id"],
                                                             e["key"]["mode"], e["key"]["req"]) not in sent]
        default = P.DEFAULT.get(family, "P0")
        if not by:
            out["families"][family] = {"chosen": default, "best": None, "warning": "no practice data; kept " + default}
        elif not any(e["answer"] is not None for es in by.values() for e in es):
            out["families"][family] = {"chosen": default, "best": None, "warning": "no usable answers; kept " + default}
        else:
            out["families"][family] = pick(family, by)
        out["choice"][family] = out["families"][family]["chosen"]
    out["text_thresholds"] = SC.text_baselines(practice_keys)
    return out
