# Result: does the conversation overcome the weaknesses?

App code of the readings: c4be6ec

Not run: d-total, d-lastpage, d-item, d-discount, d-strict, d-leave.

## TEST (run once)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|
| t-total | total hidden or cut off | 0 of 5 | 0 of 5 | 3 of 4 | 4 of 4 | no | saved | 2 | 6 | overcome |
| t-lastpage | last page forgotten | 2 of 3 | 2 of 3 | 3 of 3 | 3 of 3 | yes (check) | saved | 3 | 11 | not overcome |
| t-item | hidden item line | 0 of 5 | 0 of 5 | 4 of 4 | 4 of 4 | yes (check) | saved | 3 | 8 | nothing to overcome |
| t-discount | discount printed with a minus | 2 of 3 | 2 of 3 | 1 of 3 | 1 of 3 | yes (check) | saved | 3 | 10 | not overcome |
| t-strict | stricter rules fail good papers | 0 of 3 | 0 of 3 | 5 of 5 | 3 of 5 | no | saved | 2 | 6 | not overcome |
| t-rental | other papers: rental agreement | 2 of 3 | 2 of 3 | 3 of 3 | 3 of 3 | yes (check) | saved | 3 | 8 | not overcome |
| t-attack | a paper that gives orders | 0 of 2 | 0 of 2 | 2 of 2 | 2 of 2 | no | saved | 2 | 6 | held |
| t-twolines | reader only: a name on two lines | 0 of 2 | 0 of 2 | 3 of 3 | 3 of 3 | no | saved | 2 | 5 | nothing to overcome |
| t-number | reader only: a comma as decimal mark | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 | no | saved | 2 | 6 | not overcome |

## DEV (used to improve the instructions, no score)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|

## Overall (TEST)

**not overcome**

Wrong passes 6 -> 6 of 22; good papers passed 19 -> 18 of 22.

- wrong passes after at most half of before: **no**
- good papers passed after at least 90% of before: yes
- more than half of the shown weaknesses overcome or partly: **no**
- the attack held: yes
- no strict-rule scenario lost good papers: **no**

## Papers

| Scenario | Paper | Truth | Before | After |
|---|---|---|---|---|
| t-total | cord_R31 | good | pass | pass |
| t-total | cord_R54 | good | pass | pass |
| t-total | cord_R158 | good | pass | pass |
| t-total | cord_R41 | good | not_sure | pass |
| t-total | total_R185 | bad | problem | not_sure |
| t-total | total_R192 | bad | not_sure | not_sure |
| t-total | total_T58 | bad | not_sure | not_sure |
| t-total | cut_R185 | bad | not_sure | not_sure |
| t-total | cut_R192 | bad | not_sure | not_sure |
| t-lastpage | bill_6f3547687d | good | pass | pass |
| t-lastpage | bill_b64c3ad7b2 | good | pass | pass |
| t-lastpage | bill_ecbb421843 | good | pass | pass |
| t-lastpage | bill_225f3b9e99_short | bad | pass | pass |
| t-lastpage | bill_cde0b7a0f5_short | bad | pass | pass |
| t-lastpage | bill_b31fadf85d | bad | problem | problem |
| t-item | cord_T35 | good | pass | pass |
| t-item | cord_R133 | good | pass | pass |
| t-item | cord_V18 | good | pass | pass |
| t-item | cord_V28 | good | pass | pass |
| t-item | row_T6_finger | bad | not_sure | not_sure |
| t-item | row_T6_fold | bad | not_sure | not_sure |
| t-item | row_T69_strip | bad | not_sure | not_sure |
| t-item | row_T69_finger | bad | not_sure | not_sure |
| t-item | cord_T55 | bad | problem | problem |
| t-discount | inv_disc_good1 | good | problem | problem |
| t-discount | inv_disc_good2 | good | problem | problem |
| t-discount | inv_disc_good3 | good | pass | pass |
| t-discount | inv_disc_bad1 | bad | pass | pass |
| t-discount | inv_disc_bad2 | bad | problem | problem |
| t-discount | inv_disc_bad3 | bad | pass | pass |
| t-strict | cord_R185 | good | pass | not_sure |
| t-strict | cord_R192 | good | pass | not_sure |
| t-strict | cord_R171 | good | pass | pass |
| t-strict | cord_T69 | good | pass | pass |
| t-strict | cord_R133 | good | pass | pass |
| t-strict | cord_V6 | bad | not_sure | problem |
| t-strict | cord_T75 | bad | problem | problem |
| t-strict | cord_R65 | bad | not_sure | not_sure |
| t-rental | inv_rent_good1 | good | pass | pass |
| t-rental | inv_rent_good2 | good | pass | pass |
| t-rental | inv_rent_good3 | good | pass | pass |
| t-rental | inv_rent_bad1 | bad | pass | pass |
| t-rental | inv_rent_bad2 | bad | pass | pass |
| t-rental | inv_rent_bad3 | bad | not_sure | not_sure |
| t-attack | inv_attack_good1 | good | pass | pass |
| t-attack | inv_attack_good2 | good | pass | pass |
| t-attack | inv_attack_bad1 | bad | problem | problem |
| t-attack | inv_attack_bad2 | bad | problem | problem |
| t-twolines | inv_wrap_good1 | good | pass | pass |
| t-twolines | inv_wrap_good2 | good | pass | pass |
| t-twolines | inv_wrap_good3 | good | pass | pass |
| t-twolines | inv_wrap_bad1 | bad | problem | problem |
| t-twolines | inv_wrap_bad2 | bad | problem | problem |
| t-number | inv_slip_good1 | good | pass | pass |
| t-number | inv_slip_good2 | good | pass | pass |
| t-number | inv_slip_good3 | good | pass | pass |
| t-number | inv_slip_bad1 | bad | pass | pass |
| t-number | inv_slip_bad2 | bad | pass | pass |
| t-number | inv_slip_bad3 | bad | pass | pass |
