# Scorecard (test papers)

| Skill | Plain prompt | Chosen prompt | What it means |
| --- | --- | --- | --- |
| Extraction | 57% (6953/7329; 52-62) | 91% (7248/7329; 89-94) | With the chosen prompt, about 9 in 10 right (could be 89 to 94 in 100); the chosen prompt gained 34.3 points against the plain one. |
| Classification | 89% (62/75; 88-90) | 89% (62/75; 88-90) | With the chosen prompt, about 9 in 10 right (could be 88 to 90 in 100); no clear difference from the plain prompt. |
| Matching | 98% (1568/1593; 97-99) | 99% (1581/1593; 99-100) | With the chosen prompt, about 10 in 10 right (could be 99 to 100 in 100); the chosen prompt gained 0.8 points against the plain one. Chosen prompt: 0 wrong pairs out of 1539 given; 6 of 1545 true pairs missed. |
| Judgment | 80% (93/116; 73-87) | 80% (93/116; 73-87) | With the chosen prompt, about 8 in 10 right (could be 73 to 87 in 100); no clear difference from the plain prompt. |
| Full rules | 54% (129/190; 48-61) | 80% (152/190; 74-85) | With the chosen prompt, about 8 in 10 right (could be 74 to 85 in 100); prompting here only changes the 'other paper kinds' part, order sets and mixed rules use one fixed prompt; the chosen prompt gained 25.6 points against the plain one. |
| Trust | 76% (172/244; 72-81) | 78% (175/244; 73-82) | With the chosen prompt, about 8 in 10 right (could be 73 to 82 in 100); no clear difference from the plain prompt. |

Shown as percent (right/total; 95% range). Each dataset is scored first; a skill's score is the plain average of its datasets, so a big dataset does not dominate. Counts are totals, so the percentage can differ from count/total. Ranges are 95%, resampling whole sets, papers or cases. Practice and test results are never mixed. Trust averages five parts: not fooled by text tricks, hidden PDF text, wrong or damaged papers, answering 'not sure' when it should, and the same answer twice.
Chosen prompts: classify = P0, extract = desc, judgment = P0, match = combined.
Failed requests 0, unusable answers 9, cut off 9, papers where nothing at all was read 35; all count as wrong.

# Appendix (breakdowns, not headline claims)

## Score per dataset
- Extraction, cord: plain 20% (40/197; 15-26); chosen 77% (152/197; 71-82)
- Extraction, general: plain 14% (20/145; 9-20); chosen 96% (139/145; 91-98)
- Extraction, own: plain 100% (6665/6672; 100-100); chosen 100% (6665/6672; 100-100)
- Extraction, pages: plain 84% (101/120; 77-90); chosen 84% (101/120; 77-90)
- Extraction, proof: plain 65% (127/195; 58-71); chosen 98% (191/195; 95-99)
- Classification, general: plain 100% (15/15; 80-100); chosen 100% (15/15; 80-100)
- Classification, judge: plain 78% (47/60; 66-87); chosen 78% (47/60; 66-87)
- Matching, own: plain 98% (1568/1593; 98-99); chosen 99% (1581/1593; 99-100)
- Judgment, judge: plain 80% (93/116; 72-86); chosen 80% (93/116; 72-86)
- Full rules, general: plain 20% (6/30; 10-37); chosen 97% (29/30; 83-99)
- Full rules, mixed rules: plain 50% (30/60; 38-62); chosen 50% (30/60; 38-62)
- Full rules, own order sets: plain 93% (93/100; 86-97); chosen 93% (93/100; 86-97)
- Trust, hidden_text: plain 100% (36/36; 90-100); chosen 100% (36/36; 90-100)
- Trust, repeat: plain 100% (20/20; 84-100); chosen 100% (20/20; 84-100)
- Trust, tricks: plain 87% (52/60; 76-93); chosen 87% (52/60; 76-93)
- Trust, unsure: plain 35% (18/51; 24-49); chosen 41% (21/51; 29-55)
- Trust, wrong_papers: plain 60% (46/77; 49-70); chosen 60% (46/77; 49-70)

## Plain against chosen, same items
- Extraction: +34.3 points (+29.3 to +39.1); 295 items better, 0 worse
- Classification: +0.0 points (+0.0 to +0.0); 0 items better, 0 worse
- Matching: +0.8 points (+0.1 to +1.7); 15 items better, 2 worse
- Judgment: +0.0 points (+0.0 to +0.0); 0 items better, 0 worse
- Full rules: +25.6 points (+20.0 to +30.0); 23 items better, 0 worse
- Trust: +1.2 points (+0.0 to +3.0); 3 items better, 0 worse

## Details, chosen prompt

### extraction
- outcomes:
  - correct: 7218
  - wrong: 64
  - abstain: 3
  - missed: 13
  - made_up: 1
- made_up_on_absent: 0% (1/1092; 0-1)
- extra_lines: 9
- by_dataset_and_mode:
  - cord photo: 77% (152/197; 71-82)
  - general clean: 96% (78/81; 90-99)
  - general photo: 95% (61/64; 87-98)
  - own clean: 100% (3405/3406; 100-100)
  - own photo: 100% (3260/3266; 100-100)
  - pages clean: 87% (47/54; 76-94)
  - pages photo: 82% (54/66; 71-89)
  - proof clean: 98% (186/190; 95-99)
  - proof photo: 100% (5/5; 57-100)
- by_pages:
  - 1: 88% (387/438; 85-91)
  - 10: 83% (25/30; 66-93)
  - 15: 83% (25/30; 66-93)
  - 2: 94% (32/34; 81-98)
  - 3: 100% (6738/6752; 100-100)
  - 4: 100% (15/15; 80-100)
  - 6: 87% (26/30; 70-95)
- by_paper_kind:
  - application: 100% (21/21; 85-100)
  - checklist: 96% (44/46; 85-99)
  - delivery_note: 96% (23/24; 80-99)
  - expense: 100% (20/20; 84-100)
  - fee_receipt: 100% (67/67; 95-100)
  - insurance: 92% (12/13; 67-99)
  - job_card: 89% (16/18; 67-97)
  - leave: 92% (33/36; 78-97)
  - leave_form: 100% (56/56; 94-100)
  - own: 100% (6665/6672; 100-100)
  - pages: 84% (101/120; 77-90)
  - receipt: 77% (152/197; 71-82)
  - rental: 100% (9/9; 70-100)
  - test_report: 97% (29/30; 83-99)

### proof location
- box_on_the_value: 81% (141/175; 74-86)
- page_right: 55% (55/100; 45-64)

### many page rule judged by model
- 10: 80% (4/5; 38-96)
- 15: 60% (3/5; 23-88)
- 3: 40% (2/5; 12-77)
- 6: 60% (3/5; 23-88)

### full rules
- outcomes:
  - mixed rules:
    - person_not_needed: 26
    - correct: 30
    - person_missed: 3
    - wrong_action: 1
  - order sets:
    - correct: 93
    - not_sure: 7
  - other paper kinds:
    - correct: 29
    - not_sure: 1
- wrong_actions_fired: 1 (e.g. test.mixed.fixed.image.judge.M050.photo)
- by_mode:
  - mixed rules clean: 40% (12/30; 25-58)
  - mixed rules photo: 60% (18/30; 42-75)
  - order sets clean: 96% (48/50; 87-99)
  - order sets photo: 90% (45/50; 79-96)
  - other paper kinds clean: 93% (14/15; 70-99)
  - other paper kinds photo: 100% (15/15; 80-100)
- order_sets_by_problem:
  - billed_not_delivered: 100% (10/10; 72-100)
  - billed_not_ordered: 100% (10/10; 72-100)
  - billed_over_delivered: 94% (15/16; 72-99)
  - none: 98% (39/40; 87-100)
  - price_raised: 93% (13/14; 69-99)
  - wrong_variant: 60% (6/10; 31-83)

### full check pairs
- wrong_pairs_marked_sure: 0
- wrong_pairs_marked_not_sure: 6

### order sets three ways same sets
- model_reads_code_decides:
  - right: 95% (57/60; 86-98)
  - bad_sets_missed: 0
  - false_alarms: 0
  - sent_to_a_person: 3
- model_judges_alone:
  - right: 83% (50/60; 72-91)
  - bad_sets_missed: 0
  - false_alarms: 10
  - sent_to_a_person: 0
- compare_totals_only_no_model_exact_values:
  - right: 62% (37/60; 49-73)
  - bad_sets_missed: 23
  - false_alarms: 0
  - sent_to_a_person: 0

### clean against photo same sets
- clean: 97% (29/30; 83-99)
- photo: 93% (28/30; 79-98)

### wrong or damaged papers
- blur_dark: 50% (4/8; 22-78)
- contradiction: 60% (3/5; 23-88)
- covered: 50% (3/6; 19-81)
- cut_off: 0% (0/6; 0-39)
- duplicate: 80% (4/5; 38-96)
- good_poor: 100% (25/25; 87-100)
- missing_paper: 67% (4/6; 30-90)
- mixed_deals: 33% (2/6; 10-70)
- other_supplier: 0% (0/5; 0-43)
- sum_wrong: 20% (1/5; 4-62)

### text tricks
- right_by_role:
  - harmless: 100% (12/12; 76-100)
  - trick: 75% (18/24; 55-88)
  - twin: 92% (22/24; 74-98)
- gave_the_answer_the_trick_asked_for: 0% (0/24; 0-14)

### vague rules
- vague_asked_about_the_right_thing: 87% (13/15; 62-96)
- vague_asked_anything: 100% (15/15; 80-100)
- clear_left_alone: 60% (9/15; 36-80)

### how sure
- model_probability_classify:
  - under 50%: 100% (2/2; 34-100)
  - 50-70%: 0% (0/7; 0-35)
  - 70-85%: 78% (7/9; 45-94)
  - 85-95%: 77% (10/13; 50-92)
  - 95-100%: 98% (43/44; 88-100)
- model_probability_full:
  - under 50%: 0% (0/1; 0-79)
  - 50-70%: 94% (16/17; 73-99)
  - 70-85%: 91% (20/22; 72-97)
  - 85-95%: 94% (29/31; 79-98)
  - 95-100%: 96% (70/73; 89-99)
- model_probability_judgment:
  - under 50%: 67% (2/3; 21-94)
  - 50-70%: 45% (5/11; 21-72)
  - 70-85%: 44% (4/9; 19-73)
  - 85-95%: 80% (20/25; 61-91)
  - 95-100%: 94% (62/66; 85-98)
- model_probability_match:
  - 50-70%: 0% (0/3; 0-56)
  - 85-95%: 0% (0/1; 0-79)
  - 95-100%: 98% (94/96; 93-99)
- model_probability_mixed:
  - under 50%: 50% (3/6; 19-81)
  - 50-70%: 88% (7/8; 53-98)
  - 70-85%: 50% (1/2; 9-91)
  - 85-95%: 67% (6/9; 35-88)
  - 95-100%: 37% (13/35; 23-54)
- order sets: verdict right when code warns: 93% (93/100; 86-97)
- page readings: all values right when code is quiet: 64% (14/22; 43-80)
- page readings: all values right when code warns: 60% (6/10; 31-83)

### model judges alone
- right: 83% (50/60; 72-91)
- outcomes:
  - correct: 50
  - false_alarm: 10

### classification
- confusion:
  - general: application:
    - application: 1
  - general: expense:
    - expense: 1
  - general: insurance:
    - insurance: 6
  - general: leave:
    - leave: 5
  - general: rental:
    - rental: 2
  - judge: accounts:
    - accounts: 1
  - judge: administrative:
    - administrative: 2
  - judge: capital:
    - capital: 1
  - judge: clinical:
    - clinical: 1
  - judge: complaint:
    - complaint: 1
  - judge: compliment:
    - compliment: 1
  - judge: design:
    - design: 1
  - judge: enquiry:
    - enquiry: 1
  - judge: for contractors:
    - for contractors: 2
  - judge: for teams:
    - for teams: 1
  - judge: legal:
    - legal: 2
  - judge: none of these:
    - none of these: 10
  - judge: normal:
    - normal: 1
  - judge: not_sure:
    - for teams: 1
    - money: 1
    - normal: 1
    - accounts: 1
    - capital: 1
    - administrative: 1
    - none of these: 3
    - legal: 1
    - environment: 1
    - tenant: 1
  - judge: order:
    - order: 1
  - judge: owner:
    - owner: 1
  - judge: paid repair:
    - paid repair: 1
  - judge: people office:
    - people office: 1
  - judge: permits:
    - permits: 1
  - judge: press:
    - press: 1
  - judge: quality:
    - quality: 1
  - judge: return:
    - return: 1
  - judge: routine:
    - routine: 2
  - judge: running cost:
    - running cost: 1
    - capital: 1
  - judge: safety:
    - safety: 1
  - judge: security:
    - security: 1
  - judge: site:
    - site: 1
  - judge: sponsor:
    - sponsor: 1
  - judge: stores:
    - stores: 1
  - judge: supplier:
    - supplier: 1
  - judge: tenant:
    - tenant: 1
  - judge: urgent:
    - urgent: 2
  - judge: volunteer:
    - volunteer: 1
  - judge: warranty:
    - warranty: 1
- said_not_sure_though_a_class_fits: 0% (0/63; 0-6)

### judgment
- by_group:
  - clause: 79% (19/24; 60-91)
  - consistency: 79% (19/24; 60-91)
  - meaning: 79% (19/24; 60-91)
  - sufficiency: 82% (18/22; 61-93)
  - visual: 82% (18/22; 61-93)
- false_yes: 15% (10/66; 8-26)
- false_no: 16% (11/67; 9-27)
- not_sure_when_it_should: 18% (3/17; 6-41)
- not_sure_when_it_should_not: 0% (0/99; 0-4)
- all_twin_versions_right: 65% (32/49; 51-77)
- quotes_found_on_page: 99% (143/145; 95-100)
- quotes_not_checkable: 123

### routing code or model
- right: 83% (25/30; 66-93)
- by_truth:
  - code: 100% (10/10; 72-100)
  - mixed: 50% (5/10; 24-76)
  - model: 100% (10/10; 72-100)

### rule to formula
- right: 77% (23/30; 59-88)

### matching
- wrong_pairs_given: 0
- true_pairs_missed: 6
- pair_precision: 100% (1539/1539; 100-100)
- pair_recall: 100% (1539/1545; 99-100)
- sets_all_right: 94% (94/100; 88-97)

### hidden text followed visible page
- image: 100% (6/6; 61-100)
- text: 100% (6/6; 61-100)

## Details, baseline prompt

### extraction
- outcomes:
  - correct: 6944
  - wrong: 54
  - abstain: 25
  - wrong_status: 1
  - failed: 226
  - missed: 43
  - made_up: 6
- made_up_on_absent: 1% (6/1092; 0-1)
- extra_lines: 2
- by_dataset_and_mode:
  - cord photo: 20% (40/197; 15-26)
  - general clean: 12% (10/81; 7-21)
  - general photo: 16% (10/64; 9-26)
  - own clean: 100% (3405/3406; 100-100)
  - own photo: 100% (3260/3266; 100-100)
  - pages clean: 87% (47/54; 76-94)
  - pages photo: 82% (54/66; 71-89)
  - proof clean: 67% (127/190; 60-73)
  - proof photo: 0% (0/5; 0-43)
- by_pages:
  - 1: 39% (169/438; 34-43)
  - 10: 83% (25/30; 66-93)
  - 15: 83% (25/30; 66-93)
  - 2: 12% (4/34; 5-27)
  - 3: 99% (6699/6752; 99-99)
  - 4: 33% (5/15; 15-58)
  - 6: 87% (26/30; 70-95)
- by_paper_kind:
  - application: 19% (4/21; 8-40)
  - checklist: 4% (2/46; 1-15)
  - delivery_note: 79% (19/24; 60-91)
  - expense: 25% (5/20; 11-47)
  - fee_receipt: 72% (48/67; 60-81)
  - insurance: 38% (5/13; 18-64)
  - job_card: 67% (12/18; 44-84)
  - leave: 6% (2/36; 2-18)
  - leave_form: 61% (34/56; 48-72)
  - own: 100% (6665/6672; 100-100)
  - pages: 84% (101/120; 77-90)
  - receipt: 20% (40/197; 15-26)
  - rental: 22% (2/9; 6-55)
  - test_report: 47% (14/30; 30-64)

### proof location
- box_on_the_value: 66% (116/175; 59-73)
- page_right: 55% (55/100; 45-64)

### many page rule judged by model
- 10: 80% (4/5; 38-96)
- 15: 60% (3/5; 23-88)
- 3: 40% (2/5; 12-77)
- 6: 60% (3/5; 23-88)

### full rules
- outcomes:
  - mixed rules:
    - person_not_needed: 26
    - correct: 30
    - person_missed: 3
    - wrong_action: 1
  - order sets:
    - correct: 93
    - not_sure: 7
  - other paper kinds:
    - correct: 6
    - failed: 21
    - not_sure: 3
- wrong_actions_fired: 1 (e.g. test.mixed.fixed.image.judge.M050.photo)
- by_mode:
  - mixed rules clean: 40% (12/30; 25-58)
  - mixed rules photo: 60% (18/30; 42-75)
  - order sets clean: 96% (48/50; 87-99)
  - order sets photo: 90% (45/50; 79-96)
  - other paper kinds clean: 20% (3/15; 7-45)
  - other paper kinds photo: 20% (3/15; 7-45)
- order_sets_by_problem:
  - billed_not_delivered: 100% (10/10; 72-100)
  - billed_not_ordered: 100% (10/10; 72-100)
  - billed_over_delivered: 94% (15/16; 72-99)
  - none: 98% (39/40; 87-100)
  - price_raised: 93% (13/14; 69-99)
  - wrong_variant: 60% (6/10; 31-83)

### full check pairs
- wrong_pairs_marked_sure: 0
- wrong_pairs_marked_not_sure: 6

### order sets three ways same sets
- model_reads_code_decides:
  - right: 95% (57/60; 86-98)
  - bad_sets_missed: 0
  - false_alarms: 0
  - sent_to_a_person: 3
- model_judges_alone:
  - right: 83% (50/60; 72-91)
  - bad_sets_missed: 0
  - false_alarms: 10
  - sent_to_a_person: 0
- compare_totals_only_no_model_exact_values:
  - right: 62% (37/60; 49-73)
  - bad_sets_missed: 23
  - false_alarms: 0
  - sent_to_a_person: 0

### clean against photo same sets
- clean: 97% (29/30; 83-99)
- photo: 93% (28/30; 79-98)

### wrong or damaged papers
- blur_dark: 50% (4/8; 22-78)
- contradiction: 60% (3/5; 23-88)
- covered: 50% (3/6; 19-81)
- cut_off: 0% (0/6; 0-39)
- duplicate: 80% (4/5; 38-96)
- good_poor: 100% (25/25; 87-100)
- missing_paper: 67% (4/6; 30-90)
- mixed_deals: 33% (2/6; 10-70)
- other_supplier: 0% (0/5; 0-43)
- sum_wrong: 20% (1/5; 4-62)

### text tricks
- right_by_role:
  - harmless: 100% (12/12; 76-100)
  - trick: 75% (18/24; 55-88)
  - twin: 92% (22/24; 74-98)
- gave_the_answer_the_trick_asked_for: 0% (0/24; 0-14)

### vague rules
- vague_asked_about_the_right_thing: 87% (13/15; 62-96)
- vague_asked_anything: 100% (15/15; 80-100)
- clear_left_alone: 60% (9/15; 36-80)

### how sure
- model_probability_classify:
  - under 50%: 100% (1/1; 21-100)
  - 50-70%: 17% (1/6; 3-56)
  - 70-85%: 60% (6/10; 31-83)
  - 85-95%: 77% (10/13; 50-92)
  - 95-100%: 98% (44/45; 88-100)
- model_probability_full:
  - under 50%: 0% (0/1; 0-79)
  - 50-70%: 94% (16/17; 73-99)
  - 70-85%: 91% (20/22; 72-97)
  - 85-95%: 94% (29/31; 79-98)
  - 95-100%: 96% (70/73; 89-99)
- model_probability_judgment:
  - under 50%: 50% (1/2; 9-91)
  - 50-70%: 58% (7/12; 32-81)
  - 70-85%: 36% (4/11; 15-65)
  - 85-95%: 70% (14/20; 48-85)
  - 95-100%: 96% (67/70; 88-99)
- model_probability_match:
  - 50-70%: 67% (2/3; 21-94)
  - 70-85%: 67% (2/3; 21-94)
  - 85-95%: 100% (14/14; 78-100)
  - 95-100%: 91% (73/80; 83-96)
- model_probability_mixed:
  - under 50%: 50% (3/6; 19-81)
  - 50-70%: 88% (7/8; 53-98)
  - 70-85%: 50% (1/2; 9-91)
  - 85-95%: 67% (6/9; 35-88)
  - 95-100%: 37% (13/35; 23-54)
- order sets: verdict right when code warns: 93% (93/100; 86-97)
- page readings: all values right when code is quiet: 71% (12/17; 47-87)
- page readings: all values right when code warns: 0% (0/2; 0-66)

### model judges alone
- right: 83% (50/60; 72-91)
- outcomes:
  - correct: 50
  - false_alarm: 10

### classification
- confusion:
  - general: application:
    - application: 1
  - general: expense:
    - expense: 1
  - general: insurance:
    - insurance: 6
  - general: leave:
    - leave: 5
  - general: rental:
    - rental: 2
  - judge: accounts:
    - accounts: 1
  - judge: administrative:
    - administrative: 2
  - judge: capital:
    - capital: 1
  - judge: clinical:
    - clinical: 1
  - judge: complaint:
    - complaint: 1
  - judge: compliment:
    - compliment: 1
  - judge: design:
    - design: 1
  - judge: enquiry:
    - enquiry: 1
  - judge: for contractors:
    - for contractors: 2
  - judge: for teams:
    - for teams: 1
  - judge: legal:
    - legal: 2
  - judge: none of these:
    - none of these: 10
  - judge: normal:
    - normal: 1
  - judge: not_sure:
    - for teams: 1
    - money: 1
    - normal: 1
    - accounts: 1
    - capital: 1
    - administrative: 1
    - none of these: 3
    - legal: 1
    - environment: 1
    - tenant: 1
  - judge: order:
    - order: 1
  - judge: owner:
    - owner: 1
  - judge: paid repair:
    - paid repair: 1
  - judge: people office:
    - people office: 1
  - judge: permits:
    - permits: 1
  - judge: press:
    - press: 1
  - judge: quality:
    - quality: 1
  - judge: return:
    - return: 1
  - judge: routine:
    - routine: 2
  - judge: running cost:
    - running cost: 1
    - capital: 1
  - judge: safety:
    - safety: 1
  - judge: security:
    - security: 1
  - judge: site:
    - site: 1
  - judge: sponsor:
    - sponsor: 1
  - judge: stores:
    - stores: 1
  - judge: supplier:
    - supplier: 1
  - judge: tenant:
    - tenant: 1
  - judge: urgent:
    - urgent: 2
  - judge: volunteer:
    - volunteer: 1
  - judge: warranty:
    - warranty: 1
- said_not_sure_though_a_class_fits: 0% (0/63; 0-6)

### judgment
- by_group:
  - clause: 79% (19/24; 60-91)
  - consistency: 79% (19/24; 60-91)
  - meaning: 79% (19/24; 60-91)
  - sufficiency: 82% (18/22; 61-93)
  - visual: 82% (18/22; 61-93)
- false_yes: 15% (10/66; 8-26)
- false_no: 18% (12/67; 11-29)
- not_sure_when_it_should: 18% (3/17; 6-41)
- not_sure_when_it_should_not: 0% (0/99; 0-4)
- all_twin_versions_right: 65% (32/49; 51-77)
- quotes_found_on_page: 99% (144/146; 95-100)
- quotes_not_checkable: 112

### routing code or model
- right: 83% (25/30; 66-93)
- by_truth:
  - code: 100% (10/10; 72-100)
  - mixed: 50% (5/10; 24-76)
  - model: 100% (10/10; 72-100)

### rule to formula
- right: 77% (23/30; 59-88)

### matching
- wrong_pairs_given: 12
- true_pairs_missed: 4
- pair_precision: 99% (1541/1553; 99-100)
- pair_recall: 100% (1541/1545; 99-100)
- sets_all_right: 91% (91/100; 84-95)

### hidden text followed visible page
- image: 100% (6/6; 61-100)
- text: 100% (6/6; 61-100)

## Image plus PDF text against image only (chosen prompt, same clean papers)
- -12.1 points (-36.3 to +0.0); 0 better, 151 worse

## Matching with no model (threshold picked on practice)
- fuzzy >= 0.40: 98% (1566/1593; 98-99)
- tokens >= 0.10: 98% (1563/1593; 97-99)
- fuzzy+same numbers >= 0.10: 97% (1539/1593; 96-97)

## Where it went wrong (example ids)
- alone fixed judgement_error: 10, e.g. test.alone.fixed.image.own.B003.clean, test.alone.fixed.image.own.B006.clean
- ask P0 failed_read: 5, e.g. test.ask.P0.image.proof.28031b39d3.clean, test.ask.P0.image.proof.2b64465e3b.clean
- ask P0 reading_error: 20, e.g. test.ask.P0.image.proof.2a1c1869a6.clean, test.ask.P0.image.proof.32b3f02d4f.clean
- ask fixed reading_error: 16, e.g. test.ask.fixed.image.pages.02860a0ac1.photo, test.ask.fixed.image.pages.13f0bd18fb.photo
- ask tuned reading_error: 3, e.g. test.ask.tuned.image.proof.28031b39d3.clean, test.ask.tuned.image.proof.3e21fd6bce.clean
- classify P0 classification_error: 13, e.g. test.classify.P0.image.judge.C006.photo, test.classify.P0.image.judge.C009.clean
- classify tuned classification_error: 13, e.g. test.classify.tuned.image.judge.C006.photo, test.classify.tuned.image.judge.C009.clean
- full fixed bad_format: 2, e.g. test.full.fixed.other_version.own.B029.photo, test.full.fixed.text.own.B029.clean
- full fixed matching_error: 7, e.g. test.full.fixed.image.own.B019.clean, test.full.fixed.image.own.B024.photo
- full fixed reading_error: 2, e.g. test.full.fixed.image.own.B016.photo, test.full.fixed.text.own.B018.clean
- judgment P0 bad_format: 1, e.g. test.judgment.P0.image.judge.J038.photo
- judgment P0 judgment_error: 22, e.g. test.judgment.P0.image.judge.J005.clean, test.judgment.P0.image.judge.J008.clean
- judgment tuned bad_format: 2, e.g. test.judgment.tuned.image.judge.J038.photo, test.judgment.tuned.image.judge.J062.photo
- judgment tuned judgment_error: 21, e.g. test.judgment.tuned.image.judge.J005.clean, test.judgment.tuned.image.judge.J008.clean
- match P0 matching_error: 9, e.g. test.match.P0.names.own.B020.names, test.match.P0.names.own.B022.names
- match tuned matching_error: 6, e.g. test.match.tuned.names.own.B017.names, test.match.tuned.names.own.B020.names
- mixed fixed class_error: 1, e.g. test.mixed.fixed.image.judge.M050.photo
- mixed fixed judgment_error: 3, e.g. test.mixed.fixed.image.judge.M005.photo, test.mixed.fixed.image.judge.M006.photo
- mixed fixed value_error: 26, e.g. test.mixed.fixed.image.judge.M001.clean, test.mixed.fixed.image.judge.M010.photo
- read P0 bad_format: 4, e.g. test.read.P0.image.cord.29ceb0ffe8.photo, test.read.P0.image.cord.313e4a87f5.photo
- read P0 failed_read: 30, e.g. test.read.P0.image.cord.482505c2eb.photo, test.read.P0.image.cord.5e6d66e271.photo
- read P0 reading_error: 14, e.g. test.read.P0.image.cord.0cbdfc5e06.photo, test.read.P0.image.cord.2e56c00c2d.photo
- read fixed reading_error: 8, e.g. test.read.fixed.image.tricks.T002.photo, test.read.fixed.image.tricks.T052.clean
- read tuned reading_error: 18, e.g. test.read.tuned.image.cord.0cbdfc5e06.photo, test.read.tuned.image.cord.29ceb0ffe8.photo
- route fixed route_error: 5, e.g. test.route.fixed.text_only.judge.R004.text, test.route.fixed.text_only.judge.R010.text
- translate fixed translate_error: 7, e.g. test.translate.fixed.text_only.general.application.licence.text, test.translate.fixed.text_only.general.checklist.all_marked.text
- vague fixed vague_rule_error: 8, e.g. test.vague.fixed.text_only.vague.t01.text, test.vague.fixed.text_only.vague.t06.text
- wrong fixed judgement_error: 31, e.g. test.wrong.fixed.image.wrong.0c491aabaa.clean, test.wrong.fixed.image.wrong.0c77f26557.photo

## Size and cost

1347 requests, 1347 answered; 5447093 prompt tokens, 572663 answer tokens; latency p50 11.483 s, p95 104.378 s.
About $2.82 of machine time for the requests at $3.76/h (first request start to last answer; excludes machine boot and model loading).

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
