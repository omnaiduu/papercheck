# Judgment, classification and mixed-rule test set

    sh build.sh              # rebuild (downloads 14 pictures the first time)
    sh check.sh [--corrupt]  # checks / show which damaged truth gets caught

Needs uv, Python 3.13, Node with Playwright + Chromium, poppler, Liberation and DejaVu fonts.

- questions/set_a.json (practice), set_b.json (test): give only these and the files they name to the model.
- truth/set_*/ID.json: answer, deciding facts and page, reason, how a person might disagree; for mixed rules also
  the formula, per-paper class/values, fired rule and action. File names on disk are opaque; ids keep J/R/C/M.
- human.html: 30 test questions for the owner; no truth inside; downloads my_answers.json.
- images.json: each picture with source, dataset label, sha256, licence.

Balance: every yes/no scenario has one "nothing wrong" and one "something wrong" variant, so half of the yes/no
items are of each kind. Nothing is ever sent: mixed-rule targets are example.com only.

## Sources and licences
- Pictures: VisA (Zou et al., ECCV 2022, Amazon), **CC BY 4.0**, https://github.com/amazon-science/spot-diff, taken from the
  pinned mirror https://huggingface.co/datasets/imaadd05/visa-anomaly-detection (includes LICENSE-DATASET).
  Changes: resized and placed on a page. Food, gum, candles only; no people or plates.
- Handwriting font Caveat, SIL OFL 1.1 (scripts/assets). All people and companies are invented (not searched against real ones).
- Not used: TAMPAR (CC BY 4.0, but brands and labels visible, little damage), stock-scraped parcel sets, car damage sets (plates).
- Rater disagreement in published work, for comparison: ChaosNLI https://arxiv.org/abs/2010.03532, FEVER
  https://aclanthology.org/N18-1074.pdf, ContractNLI https://aclanthology.org/2021.findings-emnlp.164.pdf,
  LegalBench insurance task https://digitalcommons.osgoode.yorku.ca/cgi/viewcontent.cgi?article=1389&context=all_papers

## Limits
- Questions, papers and truth were written by one model. A second model answered 36 random test items (24 judgment, 12
  classification) without seeing the truth and agreed on 35. The exception, J019, is unclear and is left out of scoring.
  It then answered the 30 items in human.html (5 were already in the first sample) and agreed on 27. In J016, J055 and
  J063 the proof is incomplete, so no and not sure are both fair; they are left out of scoring too. In all it checked 49 of
  the 120 judgment items and agreed on 45. There are no human labels: the judgment score means agreement with answers
  written by one model and partly checked by another.
- The page images and simulated photos are not stored here. Run build.sh to make them before check.sh.
- Checks cannot tell whether a meaning-based answer is right: swapping both answers of a pair, or changing a
  classification answer, is not caught.
- Short synthetic English papers; simulated photos; no vehicle damage pictures.
- No model was run while building it.
