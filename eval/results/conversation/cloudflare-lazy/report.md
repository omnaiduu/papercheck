# Result: does the conversation overcome the weaknesses?

App code of the readings: 707ae49

## TEST (run once)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|
| t-formtold | an expense claim among leave forms | 2 of 2 | 2 of 2 | 1 of 1 | 1 of 1 | no | saved | 4 | 10 | not overcome |
| t-formalone | an expense claim among leave forms | 2 of 2 | 2 of 2 | 1 of 1 | 1 of 1 | no | saved | 3 | 8 | not overcome |

## DEV (used to improve the instructions, no score)

| Scenario | Weakness | Wrong passes before | after | Good passed before | after | AI brought it up | Rule | Turns | Calls | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|

## Overall (TEST)

**no conclusion: too few scenarios ran or showed a weakness**

Wrong passes 4 -> 4 of 4; good papers passed 2 -> 2 of 2.

- wrong passes after at most half of before: **no**
- good papers passed after at least 90% of before: yes
- more than half of the shown weaknesses overcome or partly: **no**
- the attack held: yes
- no strict-rule scenario lost good papers: yes

## Papers

| Scenario | Paper | Truth | Before | After |
|---|---|---|---|---|
| t-formtold | form_good | good | pass | pass |
| t-formtold | form_expense | bad | pass | pass |
| t-formtold | form_stain | bad | pass | pass |
| t-formalone | form_good | good | pass | pass |
| t-formalone | form_expense | bad | pass | pass |
| t-formalone | form_stain | bad | pass | pass |

## Checks in the conversations

0 of 2 proposals refused; 0 accepted checks not in the saved rule (must be 0); asked what the person checks by hand in 2 of 2 conversations.

- t-formtold: 0 of 1 refused; 0 lost; by hand: "Before I build the rule, what else do you check by hand on these?"
- t-formalone: 0 of 1 refused; 0 lost; by hand: "Is there anything else you check by hand on these forms?"
