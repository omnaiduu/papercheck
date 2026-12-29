# How to write the blog post

Notes for the writer. The facts are in [`TEST_STORY.md`](TEST_STORY.md). Copy numbers from there or from `eval/results`, never from memory.

**Before anything else:** the owner reads the draft first. Nothing is published, posted or sent without their yes.

## Style

- Plain words, short sentences. No em dashes, no marketing words.
- One real example for each point: the desks, the cheesecake receipt, the cement.
- Explain a term the first time, or leave it out.
- Say who did what truthfully: the owner decided, agents wrote most of the code and ran the tests. Keep "the owner's idea" for ideas that were theirs. The table in the test story shows which.

## Lead with what surprised us

*The same app that beat the AI on orders lost to it on simple shop receipts, because a shop name was blurred.*

## Suggested outline

1. The idea: AI reads, code decides. The bill for 10 desks when 7 came.
2. It worked: 0 of 30 bad orders passed; the model alone passed 13.
3. It failed: 2 of 30 receipts. The model alone got 30.
4. Finding the cause in the raw answers: "the header is blurred".
5. The better idea: put the doubt on the value, not on the page. We already had a test that said so and had not listened to it.
6. Testing it again, with covered rows and a trap: 44 of 60 instead of 5, and three of five marks missed. Show one of the wrong passes.
7. The bug that only random papers found: the cement.
8. What we would tell others: fix marks before the run, save raw answers, test with things you did not make.
9. What it still cannot do.

## Always say

- The groups are small. Give counts ("3 of 40"), not only percentages.
- The orders are made by computer, and we edited 14 delivery notes that gave the answer away.
- The covers on the receipts were drawn by us.
- The numbers come from a rented copy of the model, not from the live site.
- The papers are public, so the model may have seen them. Tested papers cannot prove the next fix.
- Which pass marks were missed.

## Never say

- That this is the first tool of its kind. Similar ones exist.
- "It always notices", "accurate", "production ready".
- That 7 of 7 samples or 107 of 107 values shows accuracy. Those were clean papers we knew.
- Anything private: email addresses, keys, account names, companies, or why the project was made.

## Pictures

- **Receipts:** from CORD (Park et al., 2019), CC BY 4.0, some in the corrected version cord-v2-line-items. Credit it beside each picture and link the licence. Say "edited by us" where a row, a finger, a fold or a strip was added. The pictures are not in this repo; `eval/field_doubt/make_pages.py` makes them again. Good ones: R93 untouched beside R93 with the fold, and V72.
- **Orders:** three-way-matching-dataset, MIT stated on its page. Credit it.
- **Our own sample papers and screens of the app:** free to use. Take new screenshots, and never show a real person's paper.
