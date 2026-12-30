# Can a better rule stop the wrong "pass"? The plan

## Question

When the total to pay is hidden or cut off, the model takes the subtotal as the total. Can a better written rule
prevent the wrong "pass", or does the reader need a change?

## Pages

- New: 15 CORD receipts with tax (`manifest.json`, made by `make_pages.py`; `reserve` pages are not run). Each
  untouched (U), with the total line covered (H), and cut under the subtotal (X). The limit lies between
  subtotal and total.
- Old (O): the nine pages of `field_doubt` that were read wrongly, and the same receipts untouched.

## Arms

- `elaborate`: total at most the limit, items add up to the subtotal, subtotal plus tax equals the total.
- `visible`: total at most the limit, and the app's `ask` step answers yes to "is the whole receipt visible".
- Its total reading also shows what the simple rule ("total at most the limit") would have said.
- O: only the question is new. Items and total are the saved answers of 29 December.

Right answers: U "problem"; H and X "not sure" (`visible` may also say "problem"). Only "pass" is unsafe.

## Two more groups: no marks, expected answers fixed before the run

`more.json`, made by `make_more_pages.py`.

- M, last sheet forgotten: 6 invented account bills of 3 sheets; the total is on sheet 3. Sent complete, and
  without sheet 3. Simple: "items at most LIMIT". Better: "items add up to the total, total at most LIMIT". No
  subtotal or tax is printed. Expected: complete "problem"; without sheet 3 "not sure", "pass" is wrong. Each
  sheet is read once.
- D, discount: 12 receipts where items minus discount is the total. Simple: "items add up to the total" (expected
  "problem", a needless one). Better: "items minus discount equal the total" (expected "pass"). Discounts are
  read as a list, because most receipts print several. `d_any_sign` judges the same reading ignoring the sign.

Known before the run, with a reader that copies what is printed (`check` shows it):

- M: the simple rule passes every bill with a missing sheet. The app only misses what a rule needs.
- D: 9 receipts print the discount with a minus, so "items minus discount" adds it and says "problem". A minus
  behind the number ("800-", R149) and two equal rows in a row (R180) give "not sure".
- D: 7 of the 12 are from one bakery.

Also expected before the run: V22, V88 and V93 list lines without a price, so `elaborate` may say "not sure" on their
clear photo. They stay in: real receipts look like that. The run is capped at $1.50.

## Marks, fixed before the run

Per arm: wrong "pass" on H and X together at most 1 of 30; right on U at least 13 of 15; wrong verdict on U at
most 1. Also reported: which number was given as the total, and whether the total is printed elsewhere.
Group O has counts and no marks.

## Limits

15 receipts, one kind of dataset, drawn covers, a rented copy of the model and not Cloudflare, one run.
The O pages were picked because they failed. These receipts are then seen and cannot prove a later change.

## Run

In `eval/better_rules`, with `W` a folder outside the repository that holds `pages/`:

    $PYTHON -I make_more_pages.py $W        # M and D pictures; needs poppler and $W/dl, see make_pages.py
    node eval.mjs check                     # free
    node eval.mjs build $W                  # copies the O pictures from $W/../../field-doubt/pages
    cd ../runner
    export PC_BREV_BIN=/path/to/brev PC_BREV_HOME=/path/to/brev-home
    A="--type massedcompute_L40S --max-spend 1.50 --manifest $W/run/gate.jsonl --images-root $W/pages --session $W/run/session.json"
    python3 runner.py plan $A               # free
    python3 runner.py start --confirm-spend $A    # SPENDS MONEY, after the owner's approval
    python3 runner.py status                # must say: none
    cd ../better_rules && node eval.mjs score $W ../runner/state/out/RUN_ID

Then copy `report.md`, `report.json` and the result lines to `eval/results/better_rules/`.
