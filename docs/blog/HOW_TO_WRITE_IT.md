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

## The weakness: tell it fully

The owner wants the blog to show plainly where the app is wrong and why. Give it its own section, with pictures.

**In one sentence:** the app is weak when a line that the rule needs is hidden and the rest of the paper still looks complete.

1. **Start with a normal accident, not fraud.** A photo that ends just under "SUB TOTAL", or a thumb on the total. Say that we tested covers drawn by us, and that the photo cut off under the subtotal is an example, not a test.
2. **Say where it still holds.** In the first test none of 64 hidden quantities was made up. In the second it marked the total as unreadable on 14 of 20 pages, and doubted the list on 37 of 40 pages with a covered item.
3. **Show where it fails.**
   - Covered total: on 6 of 20 pages it gave a number from another line as the total. All 6 print a subtotal; none of the 14 others failed. Three of the 6 passed; the other three were stopped only by a doubt about the item list.
   - Covered item: on 3 of 40 pages it said nothing was hidden, and all 3 passed.
4. **Explain why.** The code cannot see the photo, and the flag that says "unreadable" comes from the same model that makes the mistake. When it takes the subtotal for the total, it also says "found". For the covered items we do not know why it missed these 3.
5. **Say what luck hid.** On all 6 pages subtotal and total were the same amount, so the number was right by chance. With tax on top it would be wrong. Not tested.
6. **Say what it is not.** Not a fraud detector: a neatly changed number is believed.

Useful pictures: V42 (total under a fold, "SUB TOTAL 53,000" above it), R199 ("GROSS TOTAL" above a finger) and R93 (item under a fold).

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
