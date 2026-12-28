# Test sets: point to the proof, many pages, wrong or unreadable papers

    sh build.sh   # rebuild data_proof, data_pages, data_wrong
    sh check.sh   # independent checks (about 5-10 minutes); exit 0 only if all pass

Needs uv, Python 3.13, Node with Playwright + Chromium, poppler. Code for all three sets is in data_proof/scripts.
All people and companies are invented. Practice and test use different companies, numbers and page designs.
Each set has practice/ and test/ with images/, pdf/ and truth/ (one JSON per case). Give the model only images/
and the question or rule text.

| Set | Test | Practice | Verdicts (test) |
|---|---|---|---|
| data_proof | 120 pages, 739 asked values | 20 pages, 122 | none: right box, or no box |
| data_pages | 80 cases (20 each of 3, 6, 10, 15 pages) | 10 (3, 3, 2, 2) | 40 pass, 40 problem |
| data_wrong | 80 cases | 10 | 27 pass, 6 problem, 47 not sure |

## Counting and coordinates
- Truth boxes are pixels [x1, y1, x2, y2] of the exact image in images/. Any box in `boxes` is right; `decoy_boxes`
  hold the same text in a wrong place.
- Page numbers start at 1, in the order of `images`. "Account sheet 1-3" is the number printed on the sheet.
- In data_wrong truth, keys such as qty0, rate1 are internal and start at 0 (qty0 = the row printed as S.No 1).
  No question or rule asks the model for a line number.

## Scoring boxes (a judgement, not a standard)
Qwen3 VL-family models answer on a 0-1000 grid: pixel = value / 1000 x image width or height.
Suggested: right if the predicted box's centre lies in a truth box and its area is at most 6x that box;
report IoU >= 0.5 as a second number (it is harsh on tiny values).

## Page tokens (estimate, 32 px per token)
About 2,150 for a clean page (1241x1754) and 2,600 for a photo. 15 photo pages are about 39,000.

## Limits
Simulated photos, stains, fingers, folds and blur are cruder than real ones. One handwriting font; signatures are
random strokes. No model was run by the builder.

## Second look
A second model worked out all 80 many-page test totals from the printed text with its own script and agreed on all 80.
It answered 8 random wrong-paper cases without seeing the truth and agreed on 7. In the eighth, a hidden value can be
worked out from the others, so the rule allows two answers. The three test cases like that are left out of scoring:
51fe202b48, badfa6535b, be93a53155.
Page images are not stored here: run build.sh to make them before check.sh.
