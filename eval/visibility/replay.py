"""Exercise the existing bill rule on saved reads. No images or model calls."""
import json
import lzma
import sys
from collections import Counter
from copy import deepcopy
from pathlib import Path

EVAL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVAL / 'evalkit'))
from pc_eval.score import answer, full_verdict  # noqa: E402


def records(path):
    with lzma.open(EVAL / 'results/big_test' / path, 'rt') as f:
        for line in f:
            yield json.loads(line)


def replay():
    results = {r['id']: r for r in records('answers/04-manifest_test_1_full_rules-results.jsonl.xz')}
    counts = {k: Counter() for k in ('original', 'missing', 'unreadable', 'copied_bill_qty')}
    for key in records('requests/key_test.jsonl.xz'):
        if key['req'] != 'full' or key['arm'] != 'image' or key['dataset'] != 'own':
            continue
        read, error = answer(key, results[key['id']])
        if error:
            raise ValueError(key['id'])
        original = full_verdict(read)
        counts['original'][original] += 1
        if original != 'pass':
            continue
        row = next(m['delivery_note'] for m in read['matches'] if m.get('invoice') == 1)
        for scenario in ('missing', 'unreadable', 'copied_bill_qty'):
            edited = deepcopy(read)
            cell = {'status': scenario, 'value': None}
            if scenario == 'copied_bill_qty':
                cell = read['invoice']['lines'][0]['qty']
            edited['delivery_note']['lines'][row - 1]['qty'] = cell
            counts[scenario][full_verdict(edited)] += 1
    return counts


if __name__ == '__main__':
    print(json.dumps(replay(), indent=2))
