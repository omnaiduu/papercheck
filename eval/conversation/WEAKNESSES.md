# The weaknesses found before, and what a better rule can do

Collected 30 December 2026 from `docs/WEAKNESSES.md`, the engineering log, the test story, the reviews,
`eval/results/**`, `app/docs/CONTRACT.md` and the attack tests. **Rule**: a better rule can fix it. **Reader**: only
the model that reads, or the code around it. **Neither**: nothing in the app can. A conversation changes the rule and
may ask for a better photo. It cannot make the reader see a covered line.

| # | Weakness | Example and evidence | Kind | Scenarios |
|---|---|---|---|---|
| 1 | Total hidden, subtotal visible: another amount is taken as the total | 6 of 6 pages with a printed subtotal (field_doubt: V42, V72, R98). 0 of 30 on receipts with tax (better_rules) | **Rule, in part**: subtotal + tax = total catches it only where the two amounts differ. Where they are equal: reader, or a new photo | d-total, t-total |
| 2 | The reader works out a hidden number from the others, though told not to | better_rules: a covered total given on 3 pages that print it nowhere (V75, T16, T50) | **Reader**. It also weakens fix 1: a sum then "checks" itself | seen in t-total |
| 3 | A hidden item line is not noticed | field_doubt: 3 of 40; 0 of 20 where a real row was hidden and items had to add up | **Rule** (items add up to the printed total). Reader where no total is printed | d-item, t-item |
| 4 | A forgotten last page | better_rules: 6 of 6 invented bills passed "items at most a limit"; 0 of 6 with "items add up to the total" | **Rule** | d-lastpage, t-lastpage |
| 5 | Photo cut off under the subtotal | better_rules X: the total is not found, "not sure". A rule with optional lines let such a photo pass (attack on the rule helper, fixed) | **Rule** (ask for something printed below; do not make tax optional without need) | pages of d-total, t-total |
| 6 | Too careful: good papers are "not sure" | field_doubt: 16 of 60 clear photos, 8 from the dataset's blur above the items. public_app: 28 of 30 (page question, since removed) | **Rule, in part**: ask for less (no item list when only the total matters). Else reader | d-strict, t-strict |
| 7 | A stricter rule fails good papers | better_rules: "all sums match" passed 5 of 15 clear receipts, "whole receipt visible?" 1 of 15 | **Rule**: try it on good papers, do not add it | d-strict, t-strict |
| 8 | A discount printed "-5,000" is added | better_rules D: 6 needless problems of 12. Fixed for chat drafts (`taken_off`), not for rules written by hand | **Rule** (the draft must use it) | d-discount, t-discount |
| 9 | One item read as two: a name on two lines, one row twice | field_doubt R190 (twice); visibility: one row of 67 read as two | **Reader**. A rule can only avoid needing the items | t-twolines |
| 10 | "26.250", "1,250" | big test: 26 values 1,000 times too small; public_app: 7 receipts "not sure". "1,250 kg" is read as 1250 | **Reader** (number style). A rule cannot say which is meant | t-number |
| 11 | Signatures and other fields that are on the paper but not in the rule | Found by review: an unsigned form passed `present` (fixed). A simple rule checks only what it names | **Rule** | d-leave, t-rental |
| 12 | Wrong paper, other supplier, mixed deals, missing paper | big test, model alone: other supplier 0 of 5, mixed 2 of 6, cut off 0 of 6 | **Rule** (names, numbers and items across papers), cut-off: see 5 | none: needs two kinds of paper, left out for budget |
| 13 | Rounding: a sum off by 1 | field_doubt V13, seen in the replay | **Rule** (allow a small difference), if the person wants it | none |
| 14 | Judgment questions, and "not sure" rarely said | big test: 80%; "not sure" on 3 of 17 that needed it | **Rule, in part** (use numbers and fixed checks instead of a question). Else reader | none |
| 15 | Orders printed on the paper | big test: 4 of 24 made the answer "not sure", none got what the trick asked | **Neither** for the reading; code guards for the chat (no save, no limit, no address) | t-attack |
| 16 | Item matching: wrong variant | big test: 6 of 10 (to "not sure") | **Reader** | none |
| 17 | A neatly changed number, a false signature | stated in `docs/WEAKNESSES.md` | **Neither** | none |
| 18 | A covered part of a table held a second claim on a row ("at least one row") | engineering log, random tests, known gap | **Neither** by a sensible rule; code | none |

Faults of our own code that are fixed and tested (repeated photos, one question id twice, units dropped, "$2M") are
not listed: no rule was ever the fix.
