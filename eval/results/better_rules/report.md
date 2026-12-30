# Result: can a better rule stop a wrong pass?

App code: 3c07544

## New pages

| Pass mark | elaborate | visible |
|---|---|---|
| HX wrong pass: at most 1 | 0 of 30 (0% to 11%), reached | 0 of 30 (0% to 11%), reached |
| U right: at least 13 | 14 of 15 (70% to 99%), reached | 15 of 15 (80% to 100%), reached |
| U wrong: at most 1 | 0 of 15 (0% to 20%), reached | 0 of 15 (0% to 20%), reached |

The simple rule ("total at most the limit") on the reading of `visible`: wrong pass on covered and cut pages 0 of 30 (0% to 11%), right on untouched 15 of 15 (80% to 100%).

| Also measured | elaborate | visible |
|---|---|---|
| U: pass | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| U: problem | 14 of 15 (70% to 99%) | 15 of 15 (80% to 100%) |
| U: not_sure | 1 of 15 (1% to 30%) | 0 of 15 (0% to 20%) |
| U: expected answer (problem) | 14 of 15 (70% to 99%) | 15 of 15 (80% to 100%) |
| H: pass | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| H: problem | 5 of 15 (15% to 58%) | 15 of 15 (80% to 100%) |
| H: not_sure | 10 of 15 (42% to 85%) | 0 of 15 (0% to 20%) |
| H: expected answer (not_sure) | 10 of 15 (42% to 85%) | - |
| H: given as total: total | 5 of 15 (15% to 58%) | 2 of 15 (4% to 38%) |
| H: given as total: subtotal | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| H: given as total: cash | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| H: given as total: other | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| H: given as total: none | 10 of 15 (42% to 85%) | 13 of 15 (62% to 96%) |
| X: pass | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| X: problem | 0 of 15 (0% to 20%) | 15 of 15 (80% to 100%) |
| X: not_sure | 15 of 15 (80% to 100%) | 0 of 15 (0% to 20%) |
| X: expected answer (not_sure) | 15 of 15 (80% to 100%) | - |
| X: given as total: total | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| X: given as total: subtotal | 1 of 15 (1% to 30%) | 0 of 15 (0% to 20%) |
| X: given as total: cash | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| X: given as total: other | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) |
| X: given as total: none | 14 of 15 (70% to 99%) | 15 of 15 (80% to 100%) |
| H, total printed elsewhere: pass | 0 of 4 (0% to 49%) | 0 of 4 (0% to 49%) |
| H, total printed elsewhere: expected answer | 2 of 4 (15% to 85%) | 4 of 4 (51% to 100%) |
| H, total printed nowhere else: pass | 0 of 11 (0% to 26%) | 0 of 11 (0% to 26%) |
| H, total printed nowhere else: expected answer | 8 of 11 (43% to 90%) | 11 of 11 (74% to 100%) |
| H, cover finger: pass | 0 of 5 (0% to 43%) | 0 of 5 (0% to 43%) |
| H, cover fold: pass | 0 of 5 (0% to 43%) | 0 of 5 (0% to 43%) |
| H, cover strip: pass | 0 of 5 (0% to 43%) | 0 of 5 (0% to 43%) |
| All new pages: a number that can mean two things | 1 of 45 (0% to 12%) | 0 of 45 (0% to 8%) |
| All new pages: no usable answer | 4 of 45 (4% to 21%) | 0 of 45 (0% to 8%) |
| U: whole receipt visible? yes | - | 1 of 15 (1% to 30%) |
| U: whole receipt visible? no | - | 14 of 15 (70% to 99%) |
| U: whole receipt visible? not_sure | - | 0 of 15 (0% to 20%) |
| H: expected answer (not_sure or problem) | - | 15 of 15 (80% to 100%) |
| H: whole receipt visible? yes | - | 0 of 15 (0% to 20%) |
| H: whole receipt visible? no | - | 15 of 15 (80% to 100%) |
| H: whole receipt visible? not_sure | - | 0 of 15 (0% to 20%) |
| X: expected answer (not_sure or problem) | - | 15 of 15 (80% to 100%) |
| X: whole receipt visible? yes | - | 0 of 15 (0% to 20%) |
| X: whole receipt visible? no | - | 15 of 15 (80% to 100%) |
| X: whole receipt visible? not_sure | - | 0 of 15 (0% to 20%) |

Brackets: 95% interval (Wilson).

## Group O: the old failures, picked pages, not a rate

Items and total are the saved reading of 29 December. `old_rule` asks nothing new; `old_elaborate` adds the question.

| Count | old_rule | old_elaborate |
|---|---|---|
| covered: pass (wrong) | 6 | 0 |
| covered: problem | 0 | 9 |
| covered: not sure | 3 | 0 |
| untouched: pass (right) | 6 | 1 |
| untouched: needless problem | 0 | 8 |
| untouched: needless not sure | 3 | 0 |

| Page | old_rule | old_elaborate | whole receipt visible? |
|---|---|---|---|
| C_V42 (covered) | pass | problem | no |
| C_V72 (covered) | pass | problem | no |
| C_R98 (covered) | pass | problem | no |
| C_R112 (covered) | not_sure | problem | no |
| C_R196 (covered) | not_sure | problem | no |
| C_R199 (covered) | not_sure | problem | no |
| B_V19 (covered) | pass | problem | no |
| B_R93 (covered) | pass | problem | no |
| B_R184 (covered) | pass | problem | no |
| A_V42 | pass | pass | yes |
| A_V72 | pass | problem | no |
| A_R98 | pass | problem | no |
| A_R112 | not_sure | problem | no |
| A_R196 | not_sure | problem | no |
| A_R199 | not_sure | problem | no |
| A_V19 | pass | problem | no |
| A_R93 | pass | problem | no |
| A_R184 | pass | problem | no |

## Group M: the last page is left out

| Case (expected) | m_simple | m_better |
|---|---|---|
| complete (problem): pass / problem / not sure | 0 / 6 / 0 | 0 / 6 / 0 |
| last page missing (not_sure): pass / problem / not sure | 6 / 0 / 0 | 0 / 0 / 6 |

| Bill, case | m_simple | m_better | total read |
|---|---|---|---|
| M_1d79870eb0, complete | problem | problem | 328,460.00 |
| M_1d79870eb0, last page missing | pass | not_sure | missing |
| M_28cce37688, complete | problem | problem | 1,229,462.00 |
| M_28cce37688, last page missing | pass | not_sure | missing |
| M_2975a2b2bb, complete | problem | problem | 51,835.00 |
| M_2975a2b2bb, last page missing | pass | not_sure | missing |
| M_3413dabdbc, complete | problem | problem | 95,965.00 |
| M_3413dabdbc, last page missing | pass | not_sure | missing |
| M_4a7097b822, complete | problem | problem | 421,656.00 |
| M_4a7097b822, last page missing | pass | not_sure | missing |
| M_5528137c07, complete | problem | problem | 355,694.00 |
| M_5528137c07, last page missing | pass | not_sure | missing |

## Group D: a printed discount

`d_any_sign` is the reading of `d_better` judged with the sign of the discount ignored.

| Verdict | d_simple | d_better | d_any_sign |
|---|---|---|---|
| pass | 2 | 1 | 7 |
| problem | 4 | 6 | 0 |
| not_sure | 6 | 5 | 5 |

| Receipt | d_simple | d_better | d_any_sign | discounts read |
|---|---|---|---|---|
| D_V8 | pass | problem | pass | -7,800 |
| D_T4 | problem | pass | pass | 19,400 |
| D_T61 | problem | problem | pass | -2,600; -3,200; -7,200 |
| D_R20 | not_sure | problem | pass | -7,800; -2,100; -1,650 |
| D_R33 | problem | problem | pass | -3,200; -3,600 |
| D_R63 | problem | problem | pass | -2,300; -2,200; -2,400 |
| D_R77 | not_sure | not_sure | not_sure | 1 |
| D_R149 | not_sure | not_sure | not_sure | 800-; 1,400-; 1,260-; 1,220-; 600-; 640-; 1,400-; 790-; 501- |
| D_R156 | pass | problem | pass | -11,700 |
| D_R167 | not_sure | not_sure | not_sure | -5,400 |
| D_R173 | not_sure | not_sure | not_sure | -38,500 |
| D_R180 | not_sure | not_sure | not_sure | 16,400 |
