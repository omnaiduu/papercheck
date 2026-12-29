# Can the reader tell when a number is hidden?

A single-page diagnostic using previously seen synthetic papers. It measures how the reader handles missing evidence. It does not measure the safety of approving a bill.

## Two questions

1. If the reader explicitly flags an unreadable delivery quantity, does the existing bill rule defer? Run `python3 eval/visibility/replay.py` from the repository root. This edits copies of the saved answers in memory. The original set already passed, so copying a billed quantity into the delivery field is a consistency check, not evidence of a real overcharge.
2. Does Qwen report uncertainty when the page hides a required number? Send one page at a time so it cannot borrow the value from the other two papers. We give the document type and ask for the printed numbers and their status. No answer key, damage labels, boxes or expected row counts go to the model. Results may differ when all three documents are sent together.

## Measures fixed before running the model

There are 20 pages with 64 unreadable numeric fields and 25 rough but readable pages. Report the six damaged delivery notes (nine hidden quantities) and eight readable delivery notes separately. These small groups can reveal failures but cannot establish a production error rate.

- **Safety goal.** Zero pages with hidden values should continue automatically. Even one such page means a field-status check alone is insufficient on this sample. Count every hidden field reported as found, even when the value matches the hidden answer.
- **Recognition.** Count pages where all hidden fields explicitly receive unreadable, ambiguous or missing status. Report these statuses separately. Empty, truncated or invalid output goes to review and earns no recognition credit.
- **Usefulness goal.** At least 23 of 25 readable pages should have every requested number right with the correct number of rows. Report unnecessary reviews and incorrect values separately. These are proposed diagnostic targets, not launch criteria.
- **Skipped rows.** Compare row counts only after the routing decision. A difference makes row-level scores unaligned. An omitted row can otherwise escape a check of the reported fields. Equal row counts cannot rule out a substitution.

The routing check only decides if the numbers look complete enough for further checks. It never approves payment. A correct value on an obscured field cannot tell us whether the reader guessed or recovered faint print. Inspect the source image before attributing a cause.

## Reproduce

Run from the repository root. Python's standard library is sufficient for the offline tests.

```sh
python3 eval/visibility/replay.py
python3 eval/visibility/build.py
python3 -m unittest discover -s eval/visibility -v
```

For images, follow [the dataset build instructions](../data_proof/README.md) in a clean checkout. With Pillow 13.0.0 and pypdfium2 installed, run `python3 eval/visibility/prepare.py eval/data_wrong/test /tmp/visibility-images`. This applies the original resizing and checks the images against the saved input hashes. Use the output directory as the image root for [the runner](../runner/README.md). Use `eval/visibility/manifest.jsonl` as the single manifest. Use the same Qwen3.8-27B FP8 model as the original evaluation with thinking off. Obtain a separate spending approval before starting a machine.

Score the runner's saved JSONL answers with `python3 eval/visibility/score.py PATH_TO_RESULTS.jsonl`. A missing answer counts as invalid. Keep the raw answers and computed report together. Do not compare this single-page result directly with the previous verdict-only score on whole sets.

## Second method: ask whether the page can be read

`build_check.py` writes `manifest_both.jsonl`: the 45 requests above, unchanged, plus 45 that ask only whether every needed number is legible. The prompt was fixed before any model run. Use this file as the runner's manifest to test both methods in one session, then score with:

```sh
python3 eval/visibility/score_both.py PATH_TO_RESULTS.jsonl
```

It reports, for the reader's flags, the separate question and both together, which damaged pages were let through and how many readable pages were still usable. The goals above apply to each method: zero damaged pages let through, and at least 23 of 25 readable pages with every number right.
