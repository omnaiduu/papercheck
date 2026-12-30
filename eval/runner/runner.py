#!/usr/bin/env python3
"""plan | start | live | stop | watch | status | delete | archive. See README.md."""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pc import controller as c  # noqa: E402
from pc.brev import BrevError  # noqa: E402
from pc.transport import TransportError  # noqa: E402


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--state-dir", default=os.path.join(c.ROOT, "state"))
    sub = p.add_subparsers(dest="cmd", required=True)
    pl = sub.add_parser("plan", help="price and maximum cost; changes nothing")
    pl.add_argument("--max-spend", type=float)
    pl.add_argument("--type", help="machine type; default: massedcompute_H100")
    pl.add_argument("--manifest", help="with --images-root: estimate from its requests and images")
    pl.add_argument("--images-root")
    pl.add_argument("--session")
    pl.add_argument("--live", action="store_true", help="estimate a live session instead")
    pl.add_argument("--minutes", type=float, help="with --live: the run limit in minutes")
    pl.add_argument("--max-model-len", type=int, help="with --live: context of one conversation")
    pl.add_argument("--max-images", type=int, help="with --live: images per request")
    lv = sub.add_parser("live", help="SPENDS MONEY: a machine that serves conversations on 127.0.0.1")
    lv.add_argument("--confirm-spend", action="store_true")
    lv.add_argument("--max-spend", type=float)
    lv.add_argument("--minutes", type=float, help="run limit from the creation of the machine")
    lv.add_argument("--type", default=c.DEFAULTS["instance_type"],
                    help="one of %s; default: %%(default)s" % ", ".join(c.TYPES))
    lv.add_argument("--port", type=int, default=0, help="local port; default: a free one")
    lv.add_argument("--max-model-len", type=int, help="context of one conversation; default 32768")
    lv.add_argument("--max-images", type=int, help="images per request; default 12")
    lv.add_argument("--run-id")
    lv.add_argument("--no-reaper", action="store_true")
    sub.add_parser("stop", help="end the run early and delete the machine")
    probe = sub.add_parser("check-store", help="write two random markers to a private HF dataset, no GPU")
    probe.add_argument("--transport", required=True, help="hf:OWNER/DATASET")
    s = sub.add_parser("start", help="SPENDS MONEY: create one machine, then watch it")
    s.add_argument("--confirm-spend", action="store_true")
    s.add_argument("--max-spend", type=float)
    s.add_argument("--type", default=c.DEFAULTS["instance_type"],
                   help="one of %s; default: %%(default)s" % ", ".join(c.TYPES))
    s.add_argument("--manifest", required=True)
    s.add_argument("--images-root", required=True)
    s.add_argument("--transport", default="direct",
                   help="direct (default, no token) or hf:owner/private-dataset (local:/dir for tests)")
    s.add_argument("--session", help="session plan file: further stages, highest priority first, run on the "
                                     "same machine only if the first manifest passes")
    s.add_argument("--gate-check", help="command run with the first results file; exit 0 means passed")
    s.add_argument("--max-model-len", type=int, help="server context; default: fits the biggest request")
    s.add_argument("--machine-token-file")
    s.add_argument("--run-id", help="reuse an earlier id to skip its finished items")
    s.add_argument("--max-images", type=int, help="images per request; default: the manifest's largest")
    s.add_argument("--allow-missing", action="store_true")
    s.add_argument("--no-watch", action="store_true")
    s.add_argument("--no-reaper", action="store_true")
    sub.add_parser("watch", help="follow the run and delete the machine when it ends")
    sub.add_parser("status", help="show the record and the machine list")
    d = sub.add_parser("delete", help="delete and confirm; works with no record")
    d.add_argument("--all", action="store_true", help="delete EVERY machine in the org")
    sub.add_parser("archive", help="put a closed record away")
    sub.add_parser("reaper", help="internal: delete at the time limit")
    a = p.parse_args(argv)

    state = c.State(a.state_dir)
    try:
        instance_type = getattr(a, "type", None)
        if a.cmd not in ("start", "live", "plan"):
            try:
                instance_type = (state.load() or {}).get("type")  # limits follow the recorded type
            except c.Refused:
                pass
        cfg = c.settings(instance_type)
        brev = c.make_brev(cfg)
        if a.cmd == "check-store":
            c.check_private_store(a.transport, os.environ.get("PC_HF_MACHINE_TOKEN", ""))
            print("Private store round trip verified from this controller. No machine requested.")
            return c.EXIT_OK
        if a.cmd == "plan":
            stages = []
            if a.manifest:
                if not a.images_root:
                    raise c.Refused("--manifest needs --images-root")
                stages = c.session_stages(a.manifest, a.images_root, a.session, cfg)[1]
            live = None
            if a.live:
                live = {"minutes": a.minutes, "max_model_len": a.max_model_len, "max_images": a.max_images}
            elif a.minutes or a.max_model_len or a.max_images:
                raise c.Refused("--minutes, --max-model-len and --max-images need --live")
            return c.plan(brev, a.type, a.max_spend, stages, live)
        if a.cmd == "start":
            return c.start(brev, cfg, state, a)
        if a.cmd == "live":
            return c.live(brev, cfg, state, a)
        if a.cmd == "stop":
            return c.stop(brev, cfg, state)
        if a.cmd == "watch":
            return c.watch(brev, cfg, state)
        if a.cmd == "status":
            return c.status(brev, state)
        if a.cmd == "delete":
            try:
                state.load()
            except c.Refused as e:  # damaged record: delete by name prefix instead
                print(e, file=sys.stderr)
                os.replace(state.path, state.path + ".damaged")
            c.ensure_dir(state.dir)
            return c.delete_and_record(brev, cfg, state, a.all)
        if a.cmd == "archive":
            return c.archive(brev, state)
        if a.cmd == "reaper":
            return c.reaper(brev, cfg, state)
    except (c.Refused, BrevError, TransportError, OSError, ValueError) as e:
        print("REFUSED: %s" % e, file=sys.stderr)
        return c.EXIT_REFUSED


if __name__ == "__main__":
    sys.exit(main())
