"""Apply the original image preprocessing and verify each input against the saved manifest."""
import argparse
import hashlib
import json
import lzma
from pathlib import Path
import shutil
import sys

from build import HERE

EVAL = HERE.parent
sys.path.insert(0, str(EVAL / 'evalkit'))
from pc_eval.inputs import Store  # noqa: E402


def prepare(source, output):
    with lzma.open(EVAL / 'results/big_test/requests/manifest_test.jsonl.xz', 'rt') as f:
        previous = {r['id'].split('.')[-2]: r['images'] for r in map(json.loads, f)
                    if r['id'].startswith('test.wrong.')}
    requests = [json.loads(line) for line in (HERE / 'manifest.jsonl').read_text().splitlines()]
    store = Store(str(output / 'processed'))
    for req in requests:
        case = req['id']
        original = json.loads((EVAL / 'data_wrong/test/truth' / (case + '.json')).read_text())
        image, = req['images']
        expected = previous[case][original['images'].index(image)]
        actual = store.add(str(source / image))
        path = output / 'processed' / actual
        if actual != expected or hashlib.sha256(path.read_bytes()).hexdigest()[:20] != Path(expected).stem:
            raise ValueError(f'{case}: image differs from the original model input')
        destination = output / image
        destination.parent.mkdir(exist_ok=True, parents=True)
        if destination.resolve() == (source / image).resolve():
            raise ValueError('Use a separate output directory')
        shutil.copyfile(path, destination)
    print(f'{len(requests)} images match the saved input hashes.')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path, help='raw data_wrong/test directory')
    p.add_argument('output', type=Path, help='new directory to use as the runner image root')
    args = p.parse_args()
    prepare(args.source, args.output)
