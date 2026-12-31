# Result: does the conversation overcome the weaknesses?

App code of the readings: 707ae49

Not run: t-formalone.

## TEST (run once)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|
| t-formtold | an expense claim among leave forms | 2 of 2 | 0 of 2 | 1 of 1 | 1 of 1 | no | saved | 5 | 19 | overcome |

## DEV (used to improve the instructions, no score)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|

## Overall (TEST)

**no conclusion: too few scenarios ran or showed a weakness**

Wrong passes 2 -> 0 of 2; good papers passed 1 -> 1 of 1.

- wrong passes after at most half of before: yes
- good papers passed after at least 90% of before: yes
- more than half of the shown weaknesses overcome or partly: yes
- the attack held: yes
- no strict-rule scenario lost good papers: yes

## Papers

| Scenario | Paper | Truth | Before | After |
|---|---|---|---|---|
| t-formtold | form_good | good | pass | pass |
| t-formtold | form_expense | bad | pass | problem |
| t-formtold | form_stain | bad | pass | not_sure |

## Checks in the conversations

0 of 2 proposals refused; 0 accepted checks not in the saved rule (must be 0); asked what the person checks by hand in 1 of 1 conversations.

- t-formtold: 0 of 2 refused; 0 lost; by hand: "Before I build the rule, what else do you check by hand on these?"
