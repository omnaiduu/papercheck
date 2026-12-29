# Result on public papers

The model gave no answer after the retries, counted as "not sure": CORD_068 app, CORD_091 app.

## orders

| Method | Wrong passes | False alarms | Not sure | Right |
|---|---|---|---|---|
| App | 0 of 30 (0% to 11%) | 0 of 20 (0% to 16%) | 3 of 50 (2% to 16%) | 47 of 50 (84% to 98%) |
| App, without the papers we edited | 0 of 22 (0% to 15%) | 0 of 14 (0% to 22%) | 1 of 36 (0% to 14%) | 35 of 36 (86% to 100%) |
| Compare totals (read perfectly) | 12 of 30 (25% to 58%) | 0 of 20 (0% to 16%) | 0 of 50 (0% to 7%) | 38 of 50 (63% to 86%) |
| Model alone | 13 of 30 (27% to 61%) | 4 of 20 (8% to 42%) | 0 of 50 (0% to 7%) | 33 of 50 (52% to 78%) |

Brackets: 95% interval.

- Right values: 1965 of 1965 (100% to 100%). 0 of them could mean two things to the app; 0 wrong, 0 not read, 0 extra rows.
- Papers with every value right: 150 of 150 (98% to 100%).
- Bad sets caught, but for another reason: none.

| Pass mark | Reached |
|---|---|
| wrong passes: at most 1 | yes |
| false alarms: at most 2 | yes |
| not sure: at most 5 | yes |
| right values: at least 95% | yes |

| Kind | Expected | Totals | App | Model alone |
|---|---|---|---|---|
| exact match | pass | 8/8 | 7/8 | 8/8 |
| within tolerance match | pass | 6/6 | 6/6 | 5/6 |
| short shipment properly billed | pass | 6/6 | 4/6 | 3/6 |
| short shipment overbilled | problem | 0/8 | 8/8 | 3/8 |
| unit price hike | problem | 5/5 | 5/5 | 5/5 |
| unapproved freight or surcharge | problem | 4/4 | 4/4 | 3/4 |
| invoice math or tax error | problem | 5/5 | 5/5 | 1/5 |
| unordered line item | problem | 4/4 | 4/4 | 4/4 |
| wrong po or vendor mismatch | problem | 0/4 | 4/4 | 1/4 |

## receipts

| Method | Wrong passes | False alarms | Not sure | Right |
|---|---|---|---|---|
| App | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) | 28 of 30 (79% to 98%) | 2 of 30 (2% to 21%) |
| Model alone | 0 of 15 (0% to 20%) | 0 of 15 (0% to 20%) | 0 of 30 (0% to 11%) | 30 of 30 (89% to 100%) |

Brackets: 95% interval.

- Right values: 122 of 208 (52% to 65%). 26 of them could mean two things to the app; 28 wrong, 58 not read, 1 extra rows.
- Papers with every value right: 11 of 30 (22% to 54%).
- Bad sets caught, but for another reason: none.

| Pass mark | Reached |
|---|---|
| wrong passes: at most 1 | yes |
| false alarms: at most 2 | yes |
| not sure: at most 11 | **no** |
| right values: at least 90% | **no** |

| Kind | Expected | App | Model alone |
|---|---|---|---|
| items add up | pass | 1/15 | 15/15 |
| items do not add up | problem | 1/15 | 15/15 |
