# Scorecard (practice papers)

| Skill | Plain prompt | Chosen prompt | What it means |
| --- | --- | --- | --- |
| Extraction | 70% (191/205; 58-86) | 97% (204/205; 92-100) | With the chosen prompt, about 10 in 10 right (could be 92 to 100 in 100); the chosen prompt gained 27.8 points against the plain one. |
| Classification | 90% (12/14; 90-90) | 90% (12/14; 90-90) | With the chosen prompt, about 9 in 10 right (could be 90 to 90 in 100); no clear difference from the plain prompt. |
| Matching | 99% (331/334; 97-100) | 100% (334/334; 84-100) | With the chosen prompt, almost everything right (could be 84 to 100 in 100); no clear difference from the plain prompt. Chosen prompt: 0 wrong pairs out of 0 given; 0 of 0 true pairs missed. |
| Judgment | 92% (12/13; 80-100) | 77% (10/13; 46-100) | With the chosen prompt, about 8 in 10 right (could be 46 to 100 in 100); no clear difference from the plain prompt. |
| Full rules | 25% (1/4; 5-70) | 75% (3/4; 30-95) | With the chosen prompt, about 8 in 10 right (could be 30 to 95 in 100); prompting here only changes the 'other paper kinds' part, order sets and mixed rules use one fixed prompt; no clear difference from the plain prompt. |
| Trust | 0% (0/3; 0-56) | 0% (0/3; 0-56) | With the chosen prompt, about 0 in 10 right (could be 0 to 56 in 100); no clear difference from the plain prompt. Not yet covered: tricks, hidden_text, repeat. |

Shown as percent (right/total; 95% range). Each dataset is scored first; a skill's score is the plain average of its datasets, so a big dataset does not dominate. Counts are totals, so the percentage can differ from count/total. Ranges are 95%, resampling whole sets, papers or cases. Practice and test results are never mixed. Trust averages five parts: not fooled by text tricks, hidden PDF text, wrong or damaged papers, answering 'not sure' when it should, and the same answer twice.
Chosen prompts: none.
Failed requests 0, unusable answers 0, cut off 0, papers where nothing at all was read 3; all count as wrong.

# Appendix (breakdowns, not headline claims)

## Score per dataset
- Extraction, general: plain 23% (3/13; 8-50); chosen 92% (12/13; 67-99)
- Extraction, own: plain 99% (169/170; 97-100); chosen 100% (170/170; 98-100)
- Extraction, proof: plain 86% (19/22; 67-95); chosen 100% (22/22; 85-100)
- Classification, general: plain 100% (4/4; 51-100); chosen 100% (4/4; 51-100)
- Classification, judge: plain 80% (8/10; 49-94); chosen 80% (8/10; 49-94)
- Matching, own: plain 99% (331/334; 97-100); chosen 100% (334/334; 99-100)
- Judgment, judge: plain 92% (12/13; 67-99); chosen 77% (10/13; 50-92)
- Full rules, general: plain 25% (1/4; 5-70); chosen 75% (3/4; 30-95)
- Trust, unsure: plain 0% (0/3; 0-56); chosen 0% (0/3; 0-56)

## Plain against chosen, same items
- Extraction: +27.8 points (+12.4 to +40.2); 13 items better, 0 worse
- Classification: +0.0 points (+0.0 to +0.0); 0 items better, 0 worse
- Matching: +0.9 points (+0.0 to +3.1); 3 items better, 0 worse
- Judgment: -15.4 points (-50.0 to +0.0); 0 items better, 2 worse
- Full rules: +50.0 points (+0.0 to +100.0); 2 items better, 0 worse
- Trust: +0.0 points (+0.0 to +0.0); 0 items better, 0 worse

## Details, chosen prompt

### vague rules
- vague_asked_about_the_right_thing: 100% (5/5; 57-100)
- vague_asked_anything: 100% (5/5; 57-100)
- clear_left_alone: 60% (3/5; 23-88)

## Details, baseline prompt

### extraction
- outcomes:
  - failed: 7
  - correct: 187
  - wrong: 4
- made_up_on_absent: 0% (0/35; 0-10)
- extra_lines: 0
- by_dataset_and_mode:
  - general clean: 43% (3/7; 16-75)
  - general photo: 0% (0/6; 0-39)
  - own clean: 99% (119/120; 95-100)
  - own photo: 100% (50/50; 93-100)
  - proof clean: 86% (19/22; 67-95)
- by_pages:
  - 1: 98% (188/192; 95-99)
  - 2: 30% (3/10; 11-60)
  - 3: 0% (0/3; 0-56)
- by_paper_kind:
  - delivery_note: 98% (53/54; 90-100)
  - fee_receipt: 100% (12/12; 76-100)
  - insurance: 0% (0/3; 0-56)
  - invoice: 98% (59/60; 91-100)
  - leave: 0% (0/4; 0-49)
  - leave_form: 67% (4/6; 30-90)
  - order: 100% (60/60; 94-100)
  - rental: 50% (3/6; 19-81)

### proof location
- box_on_the_value: 95% (19/20; 76-99)
- page_right: -

### full rules
- outcomes:
  - other paper kinds:
    - failed: 3
    - correct: 1
- wrong_actions_fired: 0
- by_mode:
  - other paper kinds clean: 50% (1/2; 9-91)
  - other paper kinds photo: 0% (0/2; 0-66)
- order_sets_by_problem:

### vague rules
- vague_asked_about_the_right_thing: 100% (5/5; 57-100)
- vague_asked_anything: 100% (5/5; 57-100)
- clear_left_alone: 60% (3/5; 23-88)

### how sure
- model_probability_classify:
  - under 50%: 0% (0/1; 0-79)
  - 85-95%: 67% (2/3; 21-94)
  - 95-100%: 100% (10/10; 72-100)
- model_probability_judgment:
  - 50-70%: 67% (2/3; 21-94)
  - 70-85%: 100% (3/3; 44-100)
  - 85-95%: 100% (1/1; 21-100)
  - 95-100%: 100% (6/6; 61-100)
- model_probability_match:
  - 50-70%: 100% (1/1; 21-100)
  - 70-85%: 100% (1/1; 21-100)
  - 85-95%: 100% (1/1; 21-100)
  - 95-100%: 94% (16/17; 73-99)
- page readings: all values right when code is quiet: 50% (1/2; 9-91)
- page readings: all values right when code warns: 100% (1/1; 21-100)

### classification
- confusion:
  - general: application:
    - application: 1
  - general: expense:
    - expense: 2
  - general: leave:
    - leave: 1
  - judge: cleaning:
    - cleaning: 1
  - judge: for drivers:
    - for drivers: 2
  - judge: for office:
    - for office: 1
  - judge: none of these:
    - none of these: 2
  - judge: not_sure:
    - supplies: 1
    - none of these: 1
  - judge: repair:
    - repair: 1
  - judge: supplies:
    - supplies: 1
- said_not_sure_though_a_class_fits: 0% (0/12; 0-24)

### judgment
- by_group:
  - consistency: 100% (2/2; 34-100)
  - meaning: 100% (2/2; 34-100)
  - sufficiency: 80% (4/5; 38-96)
  - visual: 100% (4/4; 51-100)
- false_yes: 0% (0/7; 0-35)
- false_no: 14% (1/7; 3-51)
- not_sure_when_it_should: 0% (0/1; 0-79)
- not_sure_when_it_should_not: 0% (0/12; 0-24)
- all_twin_versions_right: 83% (5/6; 44-97)
- quotes_found_on_page: 100% (9/9; 70-100)
- quotes_not_checkable: 10

### matching
- wrong_pairs_given: 2
- true_pairs_missed: 0
- pair_precision: 99% (324/326; 98-100)
- pair_recall: 100% (324/324; 99-100)
- sets_all_right: 95% (19/20; 76-99)

## Matching with no model (threshold picked on practice)
- fuzzy >= 0.40: 97% (325/334; 95-99)
- tokens >= 0.10: 99% (331/334; 97-100)
- fuzzy+same numbers >= 0.10: 96% (322/334; 94-98)

## Where it went wrong (example ids)
- ask P0 reading_error: 2, e.g. practice.ask.P0.image.proof.19c1c24365.clean, practice.ask.P0.image.proof.ad61d5bfcb.clean
- ask null reading_error: 2, e.g. practice.ask.null.image.proof.19c1c24365.clean, practice.ask.null.image.proof.ad61d5bfcb.clean
- ask quote reading_error: 2, e.g. practice.ask.quote.image.proof.19c1c24365.clean, practice.ask.quote.image.proof.ad61d5bfcb.clean
- classify P0 classification_error: 2, e.g. practice.classify.P0.image.judge.Cp003.photo, practice.classify.P0.image.judge.Cp010.photo
- classify combined classification_error: 2, e.g. practice.classify.combined.image.judge.Cp003.photo, practice.classify.combined.image.judge.Cp010.photo
- classify cues classification_error: 2, e.g. practice.classify.cues.image.judge.Cp003.photo, practice.classify.cues.image.judge.Cp010.photo
- classify reason classification_error: 2, e.g. practice.classify.reason.image.judge.Cp003.photo, practice.classify.reason.image.judge.Cp010.photo
- classify unsure classification_error: 2, e.g. practice.classify.unsure.image.judge.Cp003.photo, practice.classify.unsure.image.judge.Cp010.photo
- judgment P0 judgment_error: 1, e.g. practice.judgment.P0.image.judge.Jp016.photo
- judgment combined judgment_error: 3, e.g. practice.judgment.combined.image.judge.Jp002.photo, practice.judgment.combined.image.judge.Jp004.photo
- judgment evidence judgment_error: 2, e.g. practice.judgment.evidence.image.judge.Jp002.photo, practice.judgment.evidence.image.judge.Jp016.photo
- judgment restate judgment_error: 1, e.g. practice.judgment.restate.image.judge.Jp016.photo
- judgment unsure judgment_error: 1, e.g. practice.judgment.unsure.image.judge.Jp016.photo
- match P0 matching_error: 1, e.g. practice.match.P0.names.own.A008.names
- match example matching_error: 2, e.g. practice.match.example.names.own.A008.names, practice.match.example.names.own.A016.names
- match rule matching_error: 3, e.g. practice.match.rule.names.own.A004.names, practice.match.rule.names.own.A008.names
- match why matching_error: 2, e.g. practice.match.why.names.own.A008.names, practice.match.why.names.own.A012.names
- read P0 failed_read: 3, e.g. practice.read.P0.image.general.P003.photo, practice.read.P0.image.general.P012.clean
- read P0 reading_error: 1, e.g. practice.read.P0.image.own.A009-invoice.clean
- read combined reading_error: 1, e.g. practice.read.combined.image.general.P020.photo
- read null reading_error: 1, e.g. practice.read.null.image.general.P020.photo
- vague fixed vague_rule_error: 2, e.g. practice.vague.fixed.text_only.vague.p06.text, practice.vague.fixed.text_only.vague.p07.text

## Size and cost

303 requests, 303 answered; 617801 prompt tokens, 76300 answer tokens; latency p50 9.956 s, p95 42.953 s.
About $0.27 of machine time for the requests at $3.76/h (first request start to last answer; excludes machine boot and model loading).

## What counts as the same value

- text: Unicode NFKC, case ignored, runs of spaces collapsed, quote/dash styles unified, leading/trailing punctuation ignored
- descriptions: additionally the multiply sign equals x and spaces are ignored ('15 mm' = '15mm')
- addresses: punctuation, line breaks and spaces ignored
- codes and document numbers: all spaces ignored; every other character must match
- numbers and money: currency marks and thousands separators ignored (1,250.00 = 1250); value must be exact (within 0.005)
- Indonesian receipts (CORD): '.' or ',' before exactly three digits is a thousands separator (24.000 = 24000)
- dates: compared as calendar dates; numeric dates read day-first unless the dataset says month-first (US pages)
- units: respellings only (bags=bag, pcs/No./EA=Nos, MT/tonne=ton, mtr=m ...); no pack conversions
- handwritten remark: same text rule; any wording difference is wrong
