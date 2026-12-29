# Test on public papers: the plan

Written and fixed on 29 December 2026, before any model saw these papers. **It has not been run.** Running it costs money and needs the owner's approval.

## Question

The app lets the model read and lets code decide. On papers we did not make, how often does it pass a bad set, flag a good one, or say "not sure"? Is that better than comparing two totals, or than letting the model judge alone?

## Papers

| Set | Source and licence | Used | Pages |
|---|---|---|---|
| Orders | [three-way-matching-dataset](https://huggingface.co/datasets/DevLCodes/three-way-matching-dataset), MIT stated on its page, commit `c97a3a8`, its test split | 50 sets: 30 bad, 20 good | 150 |
| Receipts | [cord-v2-line-items](https://huggingface.co/datasets/TextLayerAI/cord-v2-line-items), CC BY 4.0, commit `d2082c1`, real photos | 30: 15 that add up, 15 that do not | 30 |
| Machine check | one order set from the train split, never scored | 1 | 3 |

Credit CORD (Park et al., 2019) and the corrected version wherever a receipt is shown.

`select_papers.py` picked them with seed 20261229 from the answer files. The 50 receipts of the big test are not used again. Seven other receipts were refused, mostly because of discounts, priced extras or no clear total. `selection.json` lists the reasons.

**Papers that give the answer away.** Every delivery note with a quantity difference says so in a stamp, a remark, a condition column and a red row. We left out three such kinds: too much delivered, damaged goods and duplicate bills. Missing delivery notes were left out as too easy.

**Papers we edited.** Without short deliveries no bad set would depend on the delivery note alone. So 14 sets (8 bad, 6 good) are short deliveries whose Word delivery note got the wording and colours of a normal one. The quantities are unchanged. `pages.json` lists every change. The result is also shown without these 14.

**Preparation.** Word files became PDFs with LibreOffice, because the app does not take Word files. The app's own code draws PDF pages. Large photos are shrunk to the website's size. `pages.json` holds the hash of every page, and the run refuses any other page.

## Rules

`workflows.json` holds both, checked by the app's validator.

- **Orders:** same order number and supplier; every billed item ordered and delivered; not more than ordered or accepted; not dearer than ordered; line amounts, subtotal and total add up; freight at most 15 above the order.
- **Receipts:** the item amounts must add up exactly to the total. Tax or service on top is therefore a "problem".

The verdict for orders is the dataset's own `tolerance_verdict`. For receipts we computed it from the corrected answers and looked at all 30 pictures. With the printed values, the app's engine gives the expected answer for all 80 sets and the machine check.

## Three methods, same papers

1. **App:** its own reading, matching and decision code. We tell it which paper is which, so sorting is not tested.
2. **Compare totals**, orders only: a problem if the bill is more than 15 above the order. We give it the right totals, so it needs no model and gets the best case.
3. **Model alone:** all papers of a set and the rule in one request.

Method 2 is already known: **12 of 30 bad sets pass, no false alarms**. It misses all 8 short deliveries and all 4 wrong suppliers.

## Measures and pass marks

All are for the app. "Not sure" is never counted as right. A set whose model call fails counts as "not sure".

| Measure | Orders | Receipts |
|---|---|---|
| Wrong passes: bad set, answer "pass" | at most 1 of 30 | at most 1 of 15 |
| False alarms: good set, answer "problem" | at most 2 of 20 | at most 2 of 15 |
| Not sure | at most 5 of 50 | at most 11 of 30 |
| Right values | at least 95% | at least 90% |

Every share gets a 95% Wilson interval. Zero wrong passes in 30 still allows a true rate of up to 11%, and zero in 15 up to 20%. Values on one paper are not independent, so we also count papers with every value right.

**Known weakness, found before the run.** With *perfect* reading the app is still "not sure" on 8 of the 30 receipts. They print amounts such as "26.250", and nothing on them shows if that is 26 or 26 thousand. The mark of 11 allows for these 8. If the app gets a setting for number style before the run, set the mark to 3 first.

Right values: case, spaces and punctuation in text are ignored; numbers must be exact. "26.250" read correctly counts as right and is also listed apart. Free extras of 0 on receipts are ignored, because the answers leave them out. The report also names bad sets that were caught for another reason.

## Requests, time and cost

| Stage | Requests |
|---|---|
| Machine check | 3 |
| Read pages | 180 |
| Match items | about 46 |
| Model alone | 80 |
| **Total** | **about 309** |

On `massedcompute_L40S` at $1.18 an hour:

- **Expected: about 31 minutes, $0.61.** Set-up and deletion take about 15 minutes. The requests take about 16: roughly 965,000 tokens in at the last run's speed of about 2,000 a second, and a guessed 90,000 tokens out at 181 a second.
- **Cautious: about 55 minutes, $1.08.** This uses the runner's own guess for the length of answers.
- **Limit to approve: $1.90**, as last time. The runner stops at about 77 minutes and keeps 20 for deletion.

## How it runs

Matching needs the readings, so this uses the runner's session plan with one local command in the middle: machine check, read, write the matching requests, match, model alone. The app's code runs on this computer. Where it would call Cloudflare, `eval.mjs` gives it the saved answer, or puts the request on the list. Scoring replays the same code from the saved answers and can be repeated free.

```sh
W=/a/folder/outside/the/repository
python3 -m venv $W/venv && $W/venv/bin/pip install pyarrow pillow==13.0.0
$W/venv/bin/python -I prepare.py $W download && $W/venv/bin/python -I prepare.py $W papers
PUBLIC_WORK=$W python3 -m pytest test_public_app.py -q     # free
node eval.mjs build $W

# COSTS MONEY, from eval/runner, after approval (see its README):
PC_REQUEST_RETRIES=1 python3 runner.py start --confirm-spend --max-spend 1.90 --type massedcompute_L40S \
  --manifest $W/run/gate.jsonl --images-root $W/pages --session $W/run/session.json

node eval.mjs score $W RESULTS_FOLDER                      # free
```

`PC_REQUEST_RETRIES=1` gives a bad answer one more try, like the app. The saved answers of 29 December 2026 use the older answer shape (`page_complete`), so they replay only with the app at commit ce3d2fb. A report with missing answers says "incomplete" and must not be published as a score. Do not change prompts, rules or marks after seeing answers. If something must change, say so in the blog.

## What the result cannot show

- **Real business papers.** The order sets are computer-made, with one clean layout family, mild fake scanning and at most six items. Only the receipts are real photos.
- **Rare errors.** 30 and 15 bad cases cannot prove a low error rate.
- **Every kind of problem.** Too much delivered, damaged goods, duplicate bills, missing papers, wrong order numbers (chance picked only wrong suppliers) and papers with several pages are not in it.
- **Hard receipts.** All 15 bad ones fail because tax or service was added. None has a misprinted sum.
- **The online app.** The rented Qwen3.8-27B-FP8 may answer differently from Cloudflare's copy. Uploading, sorting, PDF limits and email are not tested, and neither is writing a rule from chat: we wrote both rules.
- **Unseen data.** The papers are public, so the model may have met them in training.
