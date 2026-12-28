import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
DATA = os.path.abspath(os.environ.get("PC_EVAL_DATA", os.path.join(HERE, "..", "..", "data")))

from pc_eval import adapters, build as B  # noqa: E402


def dump(path, rows):
    import json
    with open(path, "w") as f:
        for r in rows:
            f.write((r if isinstance(r, str) else json.dumps(r)) + "\n")
    return str(path)


@pytest.fixture(scope="session")
def cases():
    got, notes = adapters.load(DATA)
    assert not [n for n in notes.values() if n.startswith("not ready")], notes
    return got


@pytest.fixture(scope="session")
def built(tmp_path_factory):
    out = str(tmp_path_factory.mktemp("out"))
    B.build(DATA, out)
    return out


@pytest.fixture(scope="session")
def stages(built):
    return {s: (B.read_jsonl(os.path.join(built, "manifest_%s.jsonl" % s)),
                B.read_jsonl(os.path.join(built, "key_%s.jsonl" % s))) for s in ("practice", "test")}
