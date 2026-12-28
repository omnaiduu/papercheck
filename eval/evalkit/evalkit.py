#!/usr/bin/env python3
"""build | choose | score. No model calls, no network, no spending.

  python3 evalkit.py build  [--data ../data] [--out out]
  python3 evalkit.py choose [--out out] PRACTICE_RESULTS...   (rewrites the test manifest; ids stay the same)
  python3 evalkit.py score  [--out out] [--price-per-hour X] RESULTS...
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from pc_eval import adapters, build as B, choose as C, score as SC  # noqa: E402


def _key(out, stage):
    return B.read_jsonl(os.path.join(out, "key_%s.jsonl" % stage))


def _print_summary(stages):
    for stage, b in stages.items():
        print("%s: %s" % (stage, os.path.join(b.out, "manifest_%s.jsonl" % stage)))
        print("  %-9s %9s %7s %12s %12s" % ("request", "requests", "images", "est in tok", "est out tok"))
        rows = B.summary(b)
        for name, r in rows.items():
            print("  %-9s %9d %7d %12d %12d" % (name, r["requests"], r["images"], r["est_in"], r["est_out"]))
        print("  rough minutes of generation at assumed 1200 answer tok/s: %s" % rows["total"]["est_minutes"])
    print("Run: --manifest OUT/manifest_gate.jsonl --images-root OUT --session OUT/session.json (max_model_len %d)"
          % B.MODEL_LEN)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--data", default=os.path.join(HERE, "..", "data"))
    b.add_argument("--datasets", nargs="*", help="default: every dataset that is ready")
    b.add_argument("--full", action="store_true", help="the larger plan: every case, both page versions")
    c = sub.add_parser("choose")
    s = sub.add_parser("score")
    s.add_argument("--price-per-hour", type=float)
    for q in (b, c, s):
        q.add_argument("--out", default=os.path.join(HERE, "out"))
    for q in (c, s):
        q.add_argument("results", nargs="+")
    a = p.parse_args(argv)
    try:
        if a.cmd == "build":
            stages, notes = B.build(a.data, a.out, a.datasets, full=a.full)
            for name, note in notes.items():
                print("dataset %s: %s" % (name, note))
            _print_summary(stages)
            meta = json.load(open(os.path.join(a.out, "build.json")))
            print("%-9s %9s %6s %8s %7s" % ("dataset", "available", "used", "requests", "images"))
            for name, r in meta["by_dataset"].items():
                print("%-9s %9d %6d %8d %7d" % (name, r["available"], r["used"], r["requests"], r["images"]))
            print("total %d requests (cap %d), %d images (cap %d)%s" % (
                meta["total"]["requests"], meta["caps"]["requests"], meta["total"]["images"], meta["caps"]["images"],
                "; caps off (--full)" if a.full else ""))
        elif a.cmd == "choose":
            results, _ = SC.read_results(a.results)
            picked = C.choose(_key(a.out, "practice"), results)
            with open(os.path.join(a.out, "choice.json"), "w") as f:
                json.dump(picked, f, indent=1)
            meta = json.load(open(os.path.join(a.out, "build.json")))
            before = [k["id"] for k in _key(a.out, "test")]
            cases, _ = adapters.load(meta["data"], meta["datasets"])
            B._text_ready(cases, meta["data"])
            B.build_test(cases, a.out, picked["choice"], meta["full"])
            if [k["id"] for k in _key(a.out, "test")] != before:
                raise ValueError("test ids changed since build (did a dataset change?); run build again before the run")
            for family, r in picked["families"].items():
                print("%-9s chose %-9s (best %s) %s" % (family, r["chosen"], r["best"], r.get("warning", "")))
            print("test manifest rewritten: %s" % os.path.join(a.out, "manifest_test.jsonl"))
        else:
            results, problems = SC.read_results(a.results)
            stages = [st for st in ("test", "practice") if any(i.startswith(st + ".") for i in results)]
            if not stages:
                raise ValueError("no result id matches a key file")
            choice_path = os.path.join(a.out, "choice.json")
            th = json.load(open(choice_path))["text_thresholds"] if os.path.exists(choice_path) \
                else SC.text_baselines(_key(a.out, "practice"))
            for st in stages:                       # one report per split: never pooled
                mine = {i: r for i, r in results.items() if i.startswith(st + ".")}
                rep = SC.score(_key(a.out, st), mine, th, a.price_per_hour, problems)
                stem = os.path.join(a.out, "report" if st == "test" else "report_practice")
                with open(stem + ".json", "w") as f:
                    json.dump(rep, f, indent=1)
                with open(stem + ".md", "w") as f:
                    f.write(SC.markdown(rep))
                print("wrote %s.json and .md" % stem)
    except (ValueError, OSError) as e:
        print("REFUSED: %s" % e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
