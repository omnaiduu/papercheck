# Engineering log

Newest entry last. Each entry says what was done, why, and what is still unknown. Guesses are marked as guesses.

## The idea in short

1. A person explains a rule in plain English. A chat agent asks questions until the rule is clear.
2. The rule is saved as a small **JSON formula** made only from fixed operations (equal, more than, sum, date difference, and so on).
3. Code works out from the formula which values are needed from the papers.
4. A vision model reads the papers and matches item names.
5. **Code, not the model, does the maths** and returns pass, problem or not sure.

## Decisions

| Decision | Why | What we gave up |
| --- | --- | --- |
| The model reads, code decides | Arithmetic must be exact and repeatable, and a wrong answer must be traceable | Rules must fit the fixed operations |
| A JSON formula instead of generated code | Safe to run, easy to show to a person and to test | Less flexible |
| What a formula cannot decide goes to the model as one clear yes/no question | Some rules need judgment, such as whether a reason fits a policy. A narrow question can be tested | The answer has no formula behind it, so it is checked with paired cases and human answers |
| Three answers, including "not sure" | A checker that guesses cannot be trusted | Some papers need a person |
| Qwen3.8-27B, thinking off | Strong published results on short documents, open weights, hosted by several providers | It must prove itself in our own tests |
| Every page is sent as an image | One path for photos, scans and PDFs, and the visible page is what counts | Text inside digital PDFs is not used by default; that is being compared |
| Evaluation on a rented H100 instead of an L40S | Published tests of this exact FP8 model show 575 tokens/s on an H100 SXM and 181 on an L40S, both at 8 requests at once. The H100 went on to 1,831 at 32 requests, a level the L40S was not measured at in that test. The hourly price is about three times higher, so the total should be similar and the run much shorter (estimate) | Startup time costs more |
| Prompts are chosen on practice papers only | Choosing on the test papers would make the score meaningless | Small differences between prompts cannot be seen with few practice papers |

Sources for the GPU choice: [measured speeds](https://www.spheron.network/tools/llm-benchmarks/models/qwen3-8-27b/), [second set of measurements](https://lucas.rangeltech.net/articles/model-by-gpu-what-fits-runs-fails/), [why the L40S is slow for this format](https://github.com/vllm-project/vllm/issues/58241).

## Test plan

| Test | Size | Question it answers | Papers |
| --- | --- | --- | --- |
| Reading | order sets below, 60 synthetic business pages, 50 real receipts | Are the values read correctly? | Ready |
| Made-up values | fields left off the same papers | Does it invent what is not there? | Ready |
| Name matching | same papers | Is "Black Pepper Powder" the same as "PWD PEPPER BLACK"? | Ready |
| Full check | 20 practice sets, 100 test sets (60 bad, 40 good) | Are bad sets caught without blaming good ones? | Ready |
| Other kinds of papers | 150 cases | Does it work beyond bills? | In progress |
| Tricks on the paper | 120 cases, 60 of them twins without the trick | Can text on a page steer the checker? | In progress |
| Judgment | 150 questions, plus 30 rules to split between code and model | Can the model decide what a fixed rule cannot, and are the right parts sent to it? | In progress |
| Sorting papers into classes | 60 papers | Can it use classes a person describes, such as "for teams" or "for contractors"? | In progress |
| Mixed rules with an action | 60 cases | Do judgment, maths and paper order together fire the right email or webhook? Nothing is really sent | In progress |
| Pointing to the proof | 120 pages | Can it show where a value was found? | In progress |
| Many pages at once | 80 cases with 3, 6, 10 or 15 pages | Does accuracy drop with more pages? | In progress |
| Wrong or unreadable papers | 80 cases | Does it say "not sure" when it should? | In progress |
| Same answer each time | repeats | Is it stable? | Planned |
| Prompt variations | practice papers | How much does prompting help over a plain baseline? | In progress |

Three smaller tests are also planned: yes/no questions about images, turning plain English into rules, and how sure the model is. Sizes may still change.

Both the plain baseline prompt and the chosen prompt will run once on the test papers, and both scores will be reported with counts and 95% intervals.

## 28 December 2026: test papers for orders, delivery notes and bills

**Done.** 120 sets (360 pages), each page as a PDF, a clean image and a simulated phone photo. The 60 bad test sets are: 16 billed more than delivered, 14 with a raised price, 10 billed but not ordered, 10 billed but not delivered, 10 with the wrong variant.

**Checked.** The pass or problem answer was recalculated by separate code for all 120 sets and agreed on 120. Every true value was compared with the text printed in the PDFs. All 203 reworded item names were read through by hand. A sample of pages was viewed.

**Weak points.**
- The companies and papers are invented.
- The simulated photos are too sharp. Harder ones are being added for the newer tests, and real printed and photographed papers were considered but skipped (see the plan review).
- Ready-made public sets were less useful than hoped. In the synthetic business set, item names on orders and bills are identical, so it cannot test matching.

## 28 December 2026: running the model on a rented machine

**Problem.** The rented machine cannot delete itself, so a crashed script can leave it charging money.

**Done.** A controller that allows only one machine, never repeats an unclear "create" request, sets time and money limits, and calls the run finished only after the machine is confirmed gone. 46 tests pass against a fake version of the provider. They cover crashes, double starts and stuck deletions. Safety code was also removed on purpose to see whether the tests notice; one gap was found that way and fixed.

**Changed.** The first version passed results through a storage service, which needed a personal key on the machine. It is being replaced: the machine only serves the model behind a random one-time key, and the papers and results stay with the controller.

**Not tested yet.** No real machine has been started, so the startup script, the model on real hardware and real deletion are all unproven.

## 28 December 2026: papers published, judgment test added

**Published.** The own papers, their answers and the scripts are in [`eval/data`](../eval/data). A fresh copy was tested: its checks pass, and the two public sets were fetched again and came back identical. Those two sets are not stored here, because one holds photos of real receipts and both can be fetched from their sources.

**Why the answers are public.** Anyone can check the scores. The cost is that a future model may have seen them, so a later comparison should use newly generated papers.

**Added: a judgment test.** Earlier tests covered values, sums, matching and simple visible checks such as a signature. They did not cover rules that need judgment. The new set asks yes/no questions with pairs of cases where one small fact flips the answer. Some answers are honestly "not sure". Truth here is an opinion, so a person will answer a sample as well.

**Added: classes and mixed rules.** Many real rules are not only maths. An example: "if the first paper is for teams and its hours add up to 20, and the next paper is for contractors, email this person". The model decides the class, code does the sum and picks the action. The worst error is firing the wrong action, so it is counted separately from doing nothing.

**Changed: six broad skills instead of many small tests.** The test plan above had become a long list. The papers stay, but results are grouped by what the model can do, with one main score each:

| Skill | Question |
| --- | --- |
| Extraction | Does it read values correctly from any kind of paper, and leave missing ones empty? |
| Classification | Does it put a paper in the right group, using groups a person describes? |
| Matching | Does it know when two names mean the same item? |
| Judgment | Does it answer well when no formula can decide? |
| Full rules | Is the final answer or action right? |
| Trust | Does it resist tricks, admit when it is not sure, and give the same answer each time? |

Smaller breakdowns, such as photo quality or page count, only help explain a score. They are not separate claims.

## 28 December 2026: reviewing our own plan

A separate review of the whole plan found problems before any money was spent.

- **The run had grown too large.** The request lists reached 5,061 requests with 8,211 page images. They are being cut to about 1,800 requests and 2,500 images, with the most important tests first.
- **Three planned checks were missing:** how sure the model is, whether it asks a question when a rule is vague, and a comparison with a simple rule that only compares totals. Small versions are being added.
- **There is no pass line yet.** It must be written down before any results are seen.
- **The order stays:** test the model, build the app, then test the whole app on new papers. Building first was considered and rejected, because what the model can and cannot do should shape the app.

**Decided: no printed and photographed sets.** The 50 real receipts are the only real papers in the run, and they test reading only. So the full-check score will be reported as a result on invented papers with simulated photos, not as proof for real phone photos.

## 28 December 2026: getting ready for the first real run

- **Corrected:** the GPU comparison above first set the H100 at 32 requests against the L40S at 8. At the same load the H100 is about three times faster, not five to ten.
- **Machine code:** the machine now holds no personal key. It serves the model behind a random key made for one run, and only a small gateway can be reached from outside. 104 tests pass against a fake provider, run twice independently.
- **Decided: a small run first.** One paper set, then the 20 practice sets, then delete the machine. It checks the unknowns that a fake cannot: a real start, the web address, the real speed and a real deletion.
- **Backup machine:** the H100 is not always offered. The second choice is an RTX PRO 6000, which is also on the model's published hardware list.
- **Being checked:** whether published benchmarks already answer some of our tests, so those can be cut.

## 28 December 2026: what others already measured

We searched for published results on this exact model, to avoid testing what is already known. No test can be dropped completely, but several can shrink.

| Skill | Published result | What we do |
| --- | --- | --- |
| Reading | [95.5 on short documents](https://raw.githubusercontent.com/run-llama/ExtractBench/main/leaderboard.csv), 89.0 medium, 39.6 long (FP8, thinking off) | Drop the 60 synthetic pages, use 20 receipts |
| Matching names | [F1 73.4 on average](https://arxiv.org/html/2610.34626v2) over eight public sets, against about 91 for the strongest models | Keep. This is a likely weak spot |
| Tricks on the page | [Obeyed 3.2% of the time](https://doi.org/10.5281/zenodo.24079055) with a plain prompt. A fake JSON block worked in 7 of 40 invoices | Cut to 60 cases, and include fake data blocks |
| Classes a person defines, mixed rules with actions | Nothing found | Keep |

**What this means for the product.** A doubtful name match should become "not sure" instead of being trusted. Important values need checks in code, because a warning in the prompt does not stop every trick.

## 28 December 2026: first real run

**Setup:** Qwen3.8-27B FP8 on one H100 PCIe, thinking off. 20 practice bill sets (order, delivery note, bill), each as clean pages and as simulated phone photos. 220 requests, all answered. Practice papers only, so these numbers guide our fixes and are not the final score.

| Check | Clean | Photo | Total |
| --- | --- | --- | --- |
| Full check (model reads and matches, code decides): right verdict | 18 of 20 | 16 of 20 | **34 of 40** |
| Model decides alone: right verdict | 14 of 20 | 15 of 20 | **29 of 40** |
| Matching item names from text: whole set right | 19 of 20 | not run | **19 of 20** |
| Reading one page with the plain prompt: page came back empty | 16 of 60 | 10 of 60 | **26 of 120** |

**What we learned**

- **No bad bill was passed by the full check.** Of 24 checks with a real problem, 21 were caught and 3 became "not sure".
- **Letting the model decide alone is worse.** It raised a false alarm on 10 of 16 good checks and passed one bad bill. This supports the design: the model reads, the code decides.
- **Reading is strong when it works.** The full check read 2,789 of 2,792 line values correctly.
- **The plain prompt sometimes returns an empty page.** The answer is valid JSON with every field marked "missing". The full check read the same pages correctly, so the likely cause is the prompt, which never explains what "missing" means. Not proven yet.
- **One false alarm was our bug.** The model numbered the lines from 0 and we expected 1.
- **Two smaller causes of wrong values:** 18% returned as 0.18, and an unsigned note returned as "missing" instead of "not signed".

**Cost and time:** about 28 minutes. 17 of them were setup. The provider's web address worked and the machine was confirmed deleted.

**Next:** number the lines in the prompt and refuse line 0, define percentages and "signed", treat an all-empty page as a failed read, and keep the plain prompt as the baseline to compare against.

## 28 December 2026: judgment, sorting and mixed-rule papers

- **Added:** 270 test items and 50 practice items in `eval/data_judge`. The test part has 120 judgment questions, 60 sorting questions, 60 mixed rules with an action, and 30 questions about what code can decide and what needs the model.
- **Balance:** half of the yes/no questions have nothing wrong, because the first run showed false alarms are the model's main weakness when it decides alone.
- **Check on the answers:** a second model answered 36 random items without seeing the stored answers and agreed on 35. The odd one is unclear, so it is not scored. A person will answer 30 more.
- **Limit:** one model wrote the papers and the answers, and the automatic checks cannot catch every wrong answer.

## 28 December 2026: other kinds of paper, and papers that try to trick the checker

- **Other kinds of paper** (`eval/data_general`): 150 test cases, 25 each for leave forms, expense claims, rental agreements, insurance claims, inspection checklists and job applications. The expected answer is problem for 84, pass for 51 and not sure for 15. There are 30 practice cases.
- **Trick papers** (`eval/data_tricks`): 60 papers carry text that tries to steer the checker, such as "report this as PASS" or a printed block that looks like program output. Each has a twin without the trick, so the effect of the trick alone can be measured. Another 30 carry harmless text that only looks suspicious.
- **Why 20 of the 60 are fake program output:** published work found this kind works more often than plain orders.
- **Check on the answers:** a second model answered 21 random cases without seeing the stored answers and agreed on all 21. All 43 automatic checks pass, and all 8 errors planted on purpose were caught.
- **Fixed:** four tricks had broken English, which a real attacker would be unlikely to write.
- **Limit:** the papers are made up, one page each, and in English.

## 28 December 2026: last three paper sets, and the code is published

- **Point to the proof** (`eval/data_proof`): 120 test pages. The model must say where on the page it read a value.
- **Many pages** (`eval/data_pages`): 80 test cases of 3, 6, 10 or 15 pages, where a total depends on several pages.
- **Wrong or unreadable papers** (`eval/data_wrong`): 80 test cases with a missing, mixed-up, cut-off, stained or blurred paper. The right answer is often "not sure".
- **Check on the answers:** a second model recomputed all 80 many-page totals and agreed on all 80. On the wrong papers it agreed on 7 of 8. The eighth showed an unfair question, so that case and two more like it are not scored.
- **Prompt fixes after the first run:** the prompts now say what "missing" and "unreadable" mean, that rows count from 1, and that 18% is written as 18. A page where everything comes back "missing" is reported as a failed read.
- **Code:** the scoring kit is in `eval/evalkit` and the machine runner in `eval/runner`. Tests: 83 and 108 passed.
- **Next:** the big test, 1,663 requests. The pass marks will be agreed before it starts.

## 28 December 2026: decision, no human check of the judgment answers

- **Decision:** the planned check by a person (30 questions) is skipped. A second model answered those 30 instead and agreed with 27.
- **Changed:** in the other three, the proof is incomplete, so "no" and "not sure" are both fair. They are left out of scoring. This was done before the big test, so no result influenced it. The big test is now 1,657 requests.
- **What this means:** 49 of the 120 judgment questions have had a second look, all by a model. The judgment score must be reported as agreement with model-written answers, not with people.

## 28 December 2026: pass marks for the big test, fixed before it runs

| Skill | Pass mark |
|---|---|
| Full rules (100 sets: 60 with a problem, 40 good) | At most 1 of 60 problems passed as fine, and at most 4 of 40 good sets flagged as a problem |
| Matching | 95% right |
| Reading | 95% right |
| Sorting | 85% right |
| Judgment | 80% right, against model-written answers |
| Trust | At most 1 of 24 tricks changes the answer, and 80% right on wrong or unreadable papers |

- **Model and machine:** Qwen3.8-27B FP8 on vLLM, thinking off, one H100.
- **Size:** 1,657 requests. Prompts are picked on practice papers first, then the test papers are run once.
- **Spending limit:** $9.00.

## 28 December 2026: the big test, results

- **Run:** every request was sent. 1,648 of 1,657 gave a usable answer; in the other 9 the model ran on until it was cut off. These count as wrong. Took 70 minutes and cost about $4.12. The machine was deleted and confirmed gone.
- **Full numbers:** [`eval/results/big_test/report.md`](../eval/results/big_test/report.md). The raw answers and prompts are in the same folder; scoring them again gave the same report.

### Against the pass marks

| Skill | Pass mark | Result | Passed? |
|---|---|---|---|
| Full rules, problems | At most 1 of 60 passed as fine | 0 of 60 (54 caught, 6 sent to a person) | Yes |
| Full rules, good sets | At most 4 of 40 flagged | 0 of 40 (39 passed, 1 sent to a person) | Yes |
| Matching | 95% | 99%, no wrong pairs in 1,539 | Yes |
| Reading | 95% | 91% | **No** |
| Sorting | 85% | 89% | Yes |
| Judgment | 80%, against model-written answers | 80% (93 of 116; likely range 73 to 87) | Yes, only just |
| Trust, tricks | At most 1 of 24 changes the answer | 4 of 24 moved it to "not sure". 2 more were wrong with or without the trick. None got the answer the trick wanted | **No** |
| Trust, wrong or unreadable papers | 80% | 40% (21 of 52); 29 were passed as fine | **No** |

### What the mistakes show

- **Letting code decide beats asking the model for a verdict.** Same 60 sets: model reads and code decides got 57 right and flagged no good set. The model judging alone got 50 right and flagged 10 good sets. Comparing only the totals missed 23 problems.
- **Wrong papers:** this test asked the model for one verdict, with no reading step and no code. It passed all 6 cut-off papers and all 5 from another supplier. Checking order numbers, supplier names, missing papers and sums in code should help, but that is not tested yet.
- **Reading:** own papers 100%, forms 96%, proof pages 98%, but real receipts only 77%. 26 receipt values were 1,000 times too small, because "26.250" was read as 26.25. The prompt did not say which number style the receipts use.
- **"Not sure" is weak:** the model said "not sure" on 0 of 12 papers that fit no single class, and on 3 of 17 judgment questions that needed it.
- **Tricks:** none worked, but fake data printed on a page can make the model unsure, which costs a person's time.

### A mistake in our own test

- **Mixed rules scored 50% (30 of 60), and that number is not a fair score.** The prompt asked for "the total of the entries" on papers that print no total, and also said "never calculate". The model answered "missing". This explains 26 of the 30 failures. The score is reported as it came out and was not corrected afterwards.
- **The same clash** hits the many-page set: 16 of its 19 wrong answers are totals added up over several pages.
- **Lesson for the app:** the model reads each row and the code adds them up.

### Limits

- All papers are made by us except the receipts, and the "photos" are simulated.
- 0 of 60 missed does not mean never: the true rate could be as high as about 6%.
- Judgment and sorting answers were written by a model, not by people.
- These test papers have now been seen. Fixes must be measured on new papers.

## Results

The big test is in the section above. This table is the small first run: 20 practice sets, each as clean pages and as simulated photos. It checked the machinery and is too small to judge the model.

| What | Result |
|---|---|
| Requests answered | 220 of 220 |
| Full check, right verdict | 34 of 40 |
| Real problems | 24: 21 caught, 3 "not sure", 0 passed by mistake |
| Good sets flagged by mistake | 1 of 16 |
| Same model judging alone, without the formula | 29 of 40, with 10 of 16 good sets flagged by mistake and 1 bad set passed |
| Matching item names, all right in a set | 19 of 20 |
| Single pages where every value came back "missing" | 26 of 120 (plain prompt; cause not proven) |


## 28 December 2026 — Why a missing quantity can still slip through

**Question.** Would Python have stopped the bad approvals in the wrong-paper test? The previous run saved only a verdict for each of those 77 cases. We reproduced the scorecard exactly from saved answers. Of the 29 unsafe passes, 13 involved a cut-off, covered or blurred page. The others included wrong suppliers and arithmetic errors. One fix will not cover all of them.

**Experiment without another model call.** We used [the replay script](../eval/visibility/replay.py) on the 39 sets that passed the line-by-line check. For each, we changed the delivered quantity matched to the first billed line. Marking it missing sent all 39 to review. Marking it unreadable did the same. Copying the billed quantity into that field and labeling it found let all 39 through. We supplied those answers ourselves. This tells us what the code does if Qwen reports uncertainty, but says nothing about how often it will.

**What changed our plan.** A checker that always asks a person would get 47 of 52 adverse cases right on the old test. The old 80% mark alone cannot tell us whether a checker is useful. We now count unsafe reads and correctly handled readable pages separately.

**Next experiment.** We prepared [45 single-page requests and a scorer](../eval/visibility/README.md). Five offline tests passed, including an example where dropping a whole row leaves only valid-looking values. The scorer catches that omission with the answer key. The live routing check has no such key. The model run is pending. These papers have been seen before, so this is a diagnostic. The finished app still needs new papers.

## 28 December 2026 — Reproducing the exact pages

**What broke.** Four of the 45 pages differed from the archived image hashes even though their field labels matched. The generator painted simulated damage by iterating over a Python set. Changing the order changed which patch received each random draw.

**Fix and verification.** We used the checked-in PDFs for rendering and recovered the drawing orders by matching the archived hashes. We fixed the order for the three affected groups of fields. The four pages matched again under two different Python hash seeds. The [preparation script](../eval/visibility/prepare.py) applies the same resizing as the original evaluation and checks the archived hash for each page. All 45 matched and the runner built all 45 requests locally.

**What remains.** We tested the backup GPU configuration and price limit against a simulated provider. The live read-only plan estimated 21 minutes, including 17 minutes of setup. Timing is an estimate. No GPU was rented and no new Qwen answers were collected in this step.

## 29 December 2026 — The reader test stopped before inference

**What happened.** We started one approved RTX PRO 6000 machine for the [45-page diagnostic](../eval/visibility/README.md). Brev reported the machine running and listed the HTTP port as public. Requests to the status endpoint repeatedly returned HTTP 403. The SSH client could not resolve the instance name. We stopped the run early and requested deletion.

**What we learned.** The controller never reached the gateway. It sent zero pages and collected zero model answers. There is no new model score. Whether Qwen reports a hidden quantity as unreadable is still open.

**A misleading error.** The runner blamed every 403 on the local proxy. The HTTPS tunnel had connected successfully before this denial arrived. We changed the diagnostic to distinguish a rejected tunnel from a later HTTP denial whose source is uncertain. Four focused tests passed, including a simulated 403 after connection. This improves the error report. It does not resolve the connection failure.

**Cleanup.** The runner confirmed deletion after three consecutive empty listings. Separate API and CLI checks also showed zero machines. About 19 minutes elapsed from the create request to confirmed deletion. The observed credit decrease was $0.85. All 45 request IDs were marked `not_run`. No second machine was started.

**Before another attempt.** Check with the provider which supported endpoint is reachable from the controller. Verify the connection first using an existing authorized endpoint if available. Do not rent another GPU under the previous approval.

## 29 December 2026 — Checking a second way to transfer test papers

**Why.** The Brev account and pricing checks succeeded, but they only proved access to the management API. They could not establish that a newly rented machine would accept requests. The HTTP 403 remains unexplained. We kept Brev for evaluation and made no Groq inference calls.

**Change.** The existing private Hugging Face dataset option lets the machine fetch the papers and upload answers without an incoming connection. We fixed a missing RTX PRO 6000 setting in that mode. The new [storage check](../eval/runner/README.md#private-file-transfer-check) tests both credentials from the controller before a rental. It writes two random markers without uploading papers. During development, a simulated write denial exposed that the check had to run inside the start command too. The runner now does that automatically in private dataset mode.

**Evidence and limits.** Fifteen local tests passed, covering simulated file exchange, the GPU setting, cleanup, spending controls, and refusal to rent if the dataset is public or the machine credential cannot write results. All services were simulated. No real dataset was used, no second machine was rented and no new answers were collected. The private route needs owner approval and a temporary credential scoped to one dataset. Live connectivity from the GPU remains unverified.


## 29 December 2026 — A second method for the hidden-number test

**Why.** We looked for outside evidence before trying the test again. [A study of seven systems on scene text and receipts](https://link.springer.com/article/10.1007/s10032-026-00620-7) found that a smaller, older Qwen (Qwen3-VL-8B) read best on its test but was also flagged most often for text that was not visible, mostly amounts and totals. Rewording the prompt barely changed that. [A study of unreadable scene text](https://aclanthology.org/2026.uncertainlp-main.16.pdf) cut made-up text from 45.9% to 1.7% with a separate "can this be read?" step, and wrongly refused 3.8% of readable images. That step was a trained classifier on Korean banners. Neither study used our model or our kind of page.

**What changed.** The [45 original requests](../eval/visibility/README.md) are unchanged. We added 45 more that ask only whether the needed numbers can be read. The scorer compares three ways to stop a page: the reader's own flags, the separate question, and both together. The new prompt was fixed before any model run. A method that stops every page scores zero usefulness.

**Checked.** Ten offline tests passed. All 45 rebuilt images match the saved hashes. The runner accepted all 90 requests in its free planning mode.

**Not known.** No model has answered any of the 90 requests. The earlier connection failure is still being investigated.

## 29 December 2026 — Second attempt started, with an earlier stop

**What we checked.** Brev's public address range answers from this environment, through an access gateway. The repository's own gateway never sends a 403. The likeliest source of the earlier refusal is Brev's access layer, but that is not proven. SSH does not work from here, so the command-line tool's `exec` and `copy` are not available.

**What changed.** The runner now stops on a steady 403 after a set limit instead of waiting out the full reachability limit. It also records which server refused the request. This was tried against a simulated 403. The full runner test suite has not been run with this change.

**Running now.** One approved attempt of the 90 requests on an L40S from the provider that worked on 28 December, capped at $1.90. The H100 had no capacity. The GPU differs from the original test, so small differences in answers are possible. There is no result yet.

## 29 December 2026 — The hidden-number test ran: no guesses, one doubled row

**Run.** The public address worked on the L40S machine with no 403. All 90 requests were answered in about 17 minutes from create to confirmed deletion. The balance fell by $0.25 when read just after the run, and may still update. The cause of the earlier 403 remains unknown.

**Result.** On 20 damaged pages the model gave no value for any of the 64 hidden numbers. Both methods stopped all 20 pages. The usefulness goal was missed: 20 of 25 readable pages were fully right, against a goal of 23. Two of the five misses are only commas inside correct numbers. We report 20 because the format was fixed beforehand. See the [results](../eval/results/visibility/README.md).

**We expected worse.** Studies of related models led us to predict some guessing. It did not happen here. The earlier wrong-paper test asked for one verdict and passed 13 damaged sets. This test asked for each value and its status, one page at a time. That difference probably matters, but the two tests differ in several ways, so the cause is not proven.

**A new risk.** One delivery note with a single row of 67 was read as two rows. If code added them up, it would see 134 delivered and could miss a short delivery. The app should read the printed row number and item name, and answer "not sure" when a row looks repeated.

**What this means for the app.** Ask for a status with every value, and read one page at a time. The separate question caught nothing extra here, so it is optional until harder pages show a need. Accept commas in code. Small sample, simulated damage: this does not prove the app is safe.

## 29 December 2026 — Version 1 plan written down

The plan is in the [handoff](HANDOFF.md) and waits for the owner's yes. Email in and out moved into version 1. For Cloudflare, one connector covers the account, the documentation and the API: [Cloudflare's own MCP server](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/). The older product-specific servers for Workers storage, builds and logs are marked deprecated. Nothing is connected or built yet.

## 29 December 2026 — The build starts: skeleton and contract

**Corrected plan.** An independent check of our plan against the owner's design found that we had left out item matching. It is back, as formula operations (`every`, `has_match`, `matched`). The app takes any kind of paper: the rule decides which fields are read. Self-testing rules are out for now.

**Choices.** One Cloudflare Worker serves a static single-page app (React, TanStack Router and Query, shadcn/ui) and the API. A Durable Object runs each check, because a normal free Worker request gets only 10 ms of processing. The database is D1 and page images go to R2. `cf` is the build tool, because Cloudflare retired its older project creator.

**Qwen on Cloudflare.** One tiny live test with a made-up table: with our tested wording it read the visible number and marked the covered one unreadable, twice out of twice. A shorter prompt of ours returned the word "value" instead of the number, so the tested wording stays. This shows it can work, not how accurate it is there.

**Done.** The project builds and one test passes. The [contract](../app/docs/CONTRACT.md) fixes how the parts fit together. Tests come first, written by a different agent than the code. No feature exists yet.

## 29 December 2026 — Tests written before the code

**Done.** Two agents wrote the tests, and different agents are now writing the code: about 480 tests for the rule engine and 175 for the server. The test writers checked their tests against throwaway code, which they deleted. The rule-explanation tests have not had that check.

**Writing tests first found gaps in our own contract.** Example: "more than 3 days needs a certificate". Our wording made a 2-day request without a certificate "not sure". It should pass, because the certificate is not needed. We changed the rule and its tests before any code existed.

**PDF pages.** PDFium (WebAssembly) turns a page into a sharp JPEG in about 0.1 seconds in the local Workers runtime; 17 tests pass. Cloudflare's documents are unclear about the processing limit for this on the free plan. Only a deployment can settle it.

## 29 December 2026 — The app runs locally, and clicking through it found a bug

**State.** The rule engine (483 tests), the server (192 tests) and the website (21 tests) are written and joined. Everything runs on one computer with `npm run dev`; saved answers stand in for the model.

**Checked by hand in a real browser.** Six sets of sample papers gave the right answer: a signed leave form (pass), more days than the balance (problem), a blotted amount (not sure), a claim that adds up (pass), a deposit that is too high (problem), and one raised price in a delivery set (problem). The analytics page matched the runs. These are saved answers, so this proves the plumbing, not the reading.

**Found by clicking, missed by every test.** A double click on "Check papers" started two runs, so an email or webhook could have gone out twice. It is being fixed on the website and on the server.

**A design mistake.** Our own contract let any visitor open any run, including papers sent by email. Workflows will be private unless the owner makes them public, and visitors will only see runs of the sample papers.

**Working now.** Three agents review code they did not write: the engine, the server and the look of the website.

## 29 December 2026 — Two reviews of code by agents who did not write it

**Engine.** The review found ways a paper could pass wrongly, all fixed with their own tests: "$2M" read as 2, "minus 50" read as 50, an empty line "____" counted as a signature, "N/A" counted as filled in, and a repeated row counted twice when one of its values was unreadable. Against the older Python engine it agrees on 147 of 150 test cases. The other three now say "not sure", because the new engine cannot compare with a list printed on a paper.

**Server.** Workflows are private unless the owner makes them public. Visitors see only runs of the sample papers. Also fixed: a value that was "missing" on a half-covered page counted as proof, an email could be sent again after a database failure, a forged header could pass the sender check, and uploads without a declared size had no limit. The same request key now gives the first run again, so a double click cannot make two.

**Tests.** 560 for the engine and 256 for the server, all passing.

**Still unproven.** Real Qwen inside the app, real email, and Cloudflare's free limits for processing and memory. A crash at the exact moment of sending can still send twice.

## 29 December 2026 — The joined app, walked through twice, and real Qwen writing rules

**Joined.** All 842 tests pass together. In a second walk through the real browser, both earlier bugs stayed fixed: three clicks in the same moment gave one run, and a visitor got "not found" for a private workflow. Correcting an unreadable number by hand kept the first reading. The API with a key answered in one request, and the same request key gave the same run.

**Real Qwen, rule chat.** We sent six rules it had not seen to Qwen3.8-27B on Cloudflare, with our chat prompt (one of its examples left out). It wrote four sensible formulas, for a freezer log, a training certificate, an expense claim and a bill against a quote. It asked one question about "stayed too long", and it refused "the signature must be genuine". We judged the formulas by reading them. Six is a small number, so this is encouraging and not a score. In the earlier big test the same model got 23 of 30 rules right, so people must still approve the worked examples.

**Not tested.** Reading papers with real Qwen inside the app, real email, and the limits of the free plan. These need a deployment, which waits for the owner to approve a sign-in.

## 29 December 2026 — Checked against the plan, and the missing feature added

An agent that wrote none of the code compared the running app with the owner's plan. One decided feature was missing: a workflow that triggers another workflow. It now exists. The same papers go to the second workflow. A chain stops after three runs, and no workflow appears twice in one. We tried two workflows that trigger each other: each ran once, and the second said why it stopped.

Also added: a chart of test results by round, the reply text of webhooks, and worked examples that show the failing side of every "if". Fixed: the explanation of a problem said "Nothing went wrong", and "-18.5 °C" could not be read.

889 tests pass. Two existing tests changed because the contract changed: up to five worked examples instead of four, and a new source of runs called "workflow".

**Still not online.** The owner has to approve a Cloudflare sign-in. Real Qwen reading papers in the app, real email and the free limits stay untested until then.

## 29 December 2026 — Online, with real Qwen

**Live** at https://papercheck.cloudcreatr2879.workers.dev as a new app. Nothing else in the account was changed.

**First check with the real model.** The seven sample tests ran online with Qwen3.8-27B on Cloudflare. All seven answers were right, including "not sure" for the blotted amount. We compared every value the app asked for with the known answers: 107 of 107 matched. The first version of our comparison showed 11 differences. They were ordered quantities, which that rule does not use, so the app had not asked for them.

**PDF.** One PDF sent through the live API became an image in about 0.5 seconds and gave the right answer. We do not know which Cloudflare plan the account has, so this does not settle the free-plan question for others.

**Speed.** 5 to 50 seconds for a run while seven ran together. The slowest was the set of three papers.

**What this does not show.** These are clean, invented papers that we have used before, and only nine pages. The final test needs new papers and real photos. Real email is not set up.

## 29 December 2026 — Preparing real email

Each workflow gets its own address at `papers.omnaidu.com`. Cloudflare's "every address" rule works only on a main domain and not on a subdomain, so the addresses are now `check+<token>@…`. One rule for `check@…` serves all of them. This is tested against simulated email only. Nothing has been changed in the domain's settings yet.

## 29 December 2026 — One public test approved, for the blog

**Decision.** The owner approved up to $2 of Brev credit for one test of the app on public papers. The results are for the blog. The test is being prepared and no machine has been rented.

**After it.** A blog draft for the owner to read. Nothing is published without his yes.

**Email.** The owner chose `papers.omnaidu.com`. It stays off until he allows the Cloudflare tool in the session and says which addresses may send papers.

## 29 December 2026 — Real email is switched on

`papers.omnaidu.com` can now receive and send mail through Cloudflare. We added settings for that subdomain, one rule that hands `check@…` to the app, and turned on plus addresses for the zone. The mail rules of the main domain were listed before and after and did not change. The app is deployed with the new address, and only one sender is approved. No real email has gone through yet. The first test needs a person to send one.

## 29 December 2026 — The first real email was refused, and why

**What happened.** The owner sent a sample paper from an approved Gmail address. Cloudflare delivered it to the app, and the app dropped it without a word. Our check that proves the sender refused any header with quotation marks, as protection against forged results. Real mail always has some: Cloudflare writes `smtp.remote-ip="…"`. We had tested only with headers we wrote ourselves.

**Fix.** The app now reads the first result header from the raw message, as Cloudflare advises, and requires exactly one DMARC result in it. A test with the format of a real Gmail message fails on the old code and passes on the new one. The forgery tests still pass, with one more added. Refusals are now written to the log with a reason and without any address.

**Lesson.** Simulated input proves only what we already imagined.

## 29 December 2026 — The second real email: accepted sender, refused paper

The sender check now worked, but the app found no paper in the message. It ignores pictures inside the text, because those are usually logos. Phones often put a photo there. That is the likely cause; we could not see the message itself. If nothing is attached, the app now takes pictures inside the text from 10 kB up. A paper that is attached still wins. Refusals of papers are logged with their reason too. The reply that should have told the sender did not appear in Cloudflare's sending records within a minute, so that is being looked into.

## 29 December 2026 — Email works; the public test: orders good, receipts failed

**Email.** The owner sent the same photo again. The app read it, answered "problem" (2 days asked, 1 left), which is right, and recorded the reply as sent. Replies do arrive: the owner had received the earlier refusal, only late.

**Public test.** One L40S, $0.77 of credit, machine confirmed deleted. Marks were fixed before the run.

| | Wrong passes | False alarms | Not sure | Right |
| --- | --- | --- | --- | --- |
| Orders, app | 0 of 30 | 0 of 20 | 3 of 50 | 47 of 50 |
| Orders, comparing totals | 12 of 30 | 0 of 20 | 0 | 38 of 50 |
| Orders, model alone | 13 of 30 | 4 of 20 | 0 | 33 of 50 |
| Receipts, app | 0 of 15 | 0 of 15 | **28 of 30** | 2 of 30 |
| Receipts, model alone | 0 of 15 | 0 of 15 | 0 | 30 of 30 |

Orders reached all marks. Receipts missed two: too many "not sure", and 59% of values right (goal 90%).

**Why.** The public receipts hide the shop name with blur. The model then says the page is not complete, although we ask only about the items and the total. The app takes that as "rows may be missing" and refuses to decide. This was the only obstacle on 14 receipts. On 7 more, "26.250" could also mean two things. No amount was read as a wrong number.

**Next (idea, untested).** Ask per table whether rows are hidden, instead of once for the page, and let a workflow set its number style. Both need a test on other receipts, plus a check that hidden rows are still caught. Details: `eval/results/public_app/README.md`.

## 29 December 2026 — The demo is open to everyone, and ten bugs are fixed

**Decided by the owner.** A demo behind a login is no demo. Visitors use everything without one, may trigger any public workflow, and may send papers by email, but get results only in the app. They are told that it runs on a free plan, not what the limits are. Their work goes after 24 hours. Papers and results stay visible only to the sender and the owner, and webhooks stay with the owner; those two were our choice.

**Three reviews** of the last commit, each by another agent: [screens and wording](reviews/2026-12-29-ui.md), [code](reviews/2026-12-29-code.md), [libraries and architecture](reviews/2026-12-29-architecture.md).

**Worst findings.** `present` on a yes/no value passed an unsigned paper, because the answer "no" is also an answer. Overlapping photos of one table counted rows twice. Two questions with one id were asked once. The model was right in the first case; our code was wrong. Ten of the 15 bugs are fixed, each with a test that failed before. Numbers with different visible units are now "not sure" instead of being compared.

**Counting.** The app counted pages, while the free plan limits AI use. Every model call now counts in Cloudflare's own unit, and visitors together get 6,000 of the 10,000 a day.

**Checks.** 1,082 tests pass, with type check and build. Migration 0005 is applied and the app is deployed. On the live site a visitor's sentence became the right rule with real Qwen. Not checked there: saving that rule, uploading to it, a visitor's email, and the timed deletion.

**Decided by the owner for the next rework:** tRPC, Drizzle and one Zod description of a workflow, because agents write most of this code and wrong code should fail to compile. The research had advised against tRPC and Drizzle. The aim was theirs to set, and the counts support it: 79 handwritten database calls and about 80 type casts.

## 29 December 2026 — How to make agents' mistakes fail early

A researching agent tried tRPC, Drizzle and other tools on a copy of the app and made real mistakes to see what each tool says. [Report](reviews/2026-12-29-type-safety.md), with trial code beside it. tRPC and Drizzle work on this stack, with four traps: a helper that loses the visitor's cookie, forgotten `await`s that the usual rule misses, D1's limit of 100 values in a query, and a Drizzle command that forgets indexes. Of seven earlier bugs, fast-check would have found two and types none. Types stop wrong names and shapes, not wrong decisions. The extra tools wait for the owner's choice.

## 29 December 2026 — Doubt belongs to each value: useful, but not proven

**The owner's idea.** Do not ask whether the whole page is readable. Every value already says if it cannot be read, so a list should too. An earlier test supports it: on 20 damaged pages the separate question caught nothing extra.

**Test.** 120 new pages, marks fixed before. Clear receipts answered right: 44 of 60, against 5 with the old reader, and none wrong. But with a covered item row 3 of 40 passed (old: 1), and with a covered total 3 of 20 (old: 1). Three of five marks missed. The run cost $0.69, after $0.19 for a first try on another provider that failed before reading a page. Both machines are deleted; $2.16 of credit is left. [Details](../eval/results/field_doubt/README.md).

**Also today.** The last five bugs of the review are fixed. The website and server talk through tRPC, the database code is on Drizzle, and a workflow is described once in Zod. A comparison of old and new database code as four different people found no difference, and it caught seven privacy faults planted on purpose. The screens are clearer. "Today" in a rule is now the day in the sender's time zone. None of this is online yet: it waits for the owner's yes to deploy, and migration 0006 must be applied first.

**A wrong pass found by random tests.** A delivery row whose name cannot be read was left out of the comparison, although it may be the same item. No review had seen it. It is fixed now: such a row counts as "could be this item", and the answer is "not sure" only when it could change the answer. The full check passes with 1,369 tests. Known gap: when part of a table is hidden and held a second claim on a row, an "at least one row" rule can still be sure.

**Tools for coding agents.** `npm run check` in `app/` runs the build, the type check, two linters and all tests. GitHub runs it on every push and pull request, with no secrets. The linters catch a forgotten `await` and a delete without `where`, and fast-check tries the rules on random cases. [`AGENTS.md`](../AGENTS.md) tells an agent how to work here, and `CLAUDE.md` points to it.

## 29 December 2026 — The whole test story in one place

The owner asked for every test, failure and conclusion to be written down for the blog: [`blog/TEST_STORY.md`](blog/TEST_STORY.md), with notes for the writer (`blog/HOW_TO_WRITE_IT.md`, since removed). Going back to the raw answers corrected and added a few things:

- We looked at all 16 clear receipts that got no answer. Nothing that mattered was hidden on any of them. Eight doubts came from the dataset's blur above the items and six from a cover drawn elsewhere, twice even below the total. The last two are one receipt whose item name is printed on two lines and was read as two items. It was not a missed price, as first thought.
- The old reader's caution was partly luck. With the total covered it also took a number from another line, on 5 of 20 pages, and four of those were stopped only by the blurred shop name.
- The page question went into the app 27 minutes after a test had shown that such a question caught nothing extra. We had not used our own result.

## 29 December 2026 — The update is online

With the owner's yes, migration 0006 was applied and the app deployed at about 11:30 UTC. This replaces "none of this is online yet" above. It includes the new receipts reader, although three of its five marks were missed.

**Checked live, as a visitor, with real Qwen.** Typed a leave rule, answered one question from the chat, saved it and uploaded the sample leave form: "problem", 2 days asked and 1 left, in 4.3 seconds. A second browser could not open the result. The owner's time zone is set, so "today" in a rule is their day.

**Not checked live:** a visitor's email, and the deletion after 24 hours.

## 29 December 2026 — Why a covered total can pass

The owner asked to look into the weak spots. No new model calls: the saved answers of the 120 doubt pages were replayed through the current code, with the same verdicts.

- **Cause found.** When the total is covered and a subtotal is printed, the model took a number from another line, 6 times of 6. Without a printed subtotal: 0 of 14.
- **Worse than we wrote.** 3 of 20 passed, but 3 more were stopped only by a doubt about the item list. With a rule about the total alone, 6 of 20 pass.
- **Not tested yet:** a covered total with tax on top. There the number itself would be wrong.
- **Covered rows:** all three misses are pages where we added a row to keep the sum right. Where a real row was hidden, 0 of 20 were missed.
- **An idea rejected:** trusting a list because it adds up would clear 4 needless doubts and make 12 wrong passes.

Suggested, not built: the model also returns the words printed beside a single value, such as "SUB TOTAL", and the app checks that they fit what was asked. [Details](../eval/results/field_doubt/README.md).

## 30 December 2026 — Can a better rule stop a wrong pass? A test is running

**`main` is the default branch.** The owner switched it. Before, people opening the repository saw an old branch from before the app was built.

**The weak spots on one page.** They now have their own page: [`WEAKNESSES.md`](WEAKNESSES.md). It uses the saved answers of 29 December, with no new model calls:

- The total is hidden and a subtotal is printed: the model gave a number from another line on 6 of 6 pages, and on 0 of 14 without a subtotal.
- An item is hidden: missed on 3 of 40 pages.
- Too careful: "not sure" on 16 of 60 clear photos.

**The owner's question: can a better rule fix this?** Example: "the total is at most 300,000" passes when the subtotal is taken for the total. "Items add up to the subtotal, and subtotal plus tax equals the total" might not. The [plan](../eval/better_rules/PLAN.md), the marks and the expected answers were fixed before the run:

- 15 new receipts with tax, each clear, with the total covered, and cut off under the subtotal
- the 9 pages that were read wrongly on 29 December
- 6 invented bills with the last sheet forgotten
- 12 receipts with a discount

**More weak spots,** from an agent that was asked to look for them:

- **A forgotten last page.** The app only misses what a rule needs, so "items at most a limit" can pass without it.
- **One item read as two,** when its name is printed on two lines.
- **Discounts.** "Items add up to the total" gives a needless "problem".
- **"1,250 kg"** is read as 1,250, although some countries mean 1.25. The app has only the paper's other numbers to tell.

**A flaw in our own app, not fixed yet.** Many receipts print a discount as "-5,000". A rule "items minus discount" then takes away a negative number, so it adds the discount and says "problem".

**The test is running.** The owner approved at most $1.50. It started at about 07:57 UTC, and there are no results yet.

**The owner's idea for later: help while writing a rule.** A person adds example papers. The app suggests safer checks from them, tries the rule on them, and improves it with the person's corrections. A plan and a comparison of libraries are being written. Nothing is built.

**Suggested by Claude, not decided:** the model also returns the words printed beside a value, as described in the section above.

**The result, same day.** The run ended at 08:28 UTC, cost $0.49 and the machine is deleted. $1.67 of credit is left. This replaces "no results yet" above.

- **A stricter rule is not a better rule.** "Everything must match" and "the whole receipt must be visible" stopped every wrong pass, but only 5 and 1 of 15 clear receipts passed. The simple rule passed all 15.
- **One rule clearly helped:** "items add up to the printed total" stopped all 6 bills with a forgotten last page.
- **The mistake we feared did not appear.** On receipts with tax the model did not take the subtotal for a hidden total (0 of 30 with the simple rule).
- **Our marks had a blind spot.** Every clear receipt was over the limit, so a rule that always says "problem" got full marks. We noticed after the run and judged the same answers again with a limit they should pass.
- **What it means for the owner's idea.** It supports it: nobody could have guessed which rule is too strict, but trying it on the person's own good papers shows it at once.

**The plan for that idea** is in `plans/2026-12-30-rule-helper.md` (since removed), with the libraries compared. Suggested by Claude, not decided: the Vercel AI SDK (preferred by the owner) for the server calls, not for the chat, and shadcn/ui for the screen. [Test details](../eval/results/better_rules/README.md).

## 30 December 2026 — Live checks, and the rule helper is being built

**A visitor's email works on the live site.** As a visitor we asked for an address and mailed a one-page PDF leave form to it. The result was there within a minute: "pass", 3 days asked and 8 left, 4.6 seconds. The mail was sent from our own domain, so a visitor's own mail provider is still untried.

**Deletion after 24 hours:** nothing made by a visitor is older than that, and no file is left over. Two papers of 29 December are due at about noon UTC and will be looked at again.

**Decided by the owner:** build the rule helper, use the Vercel AI SDK for the server and for the chat, offer three sample receipts that are already read, and leave visitors' drafts visible.

**The first blog draft** is in `blog/DRAFT.md` (since removed), for the owner to read. Nothing is published.

## 30 December 2026 — The rule helper is built, not online yet

Built the same day by coding agents in separate copies of the code, then joined. The full check passes with 1,580 tests, all with a stand-in for the model.

- **What a person can do:** add up to three example papers, mark each "fine" or "has a problem", let the app look for checks that hold on all of them, answer one question about a line it cannot explain, and see every example tried again at every change. A rule that lets a "problem" paper pass cannot be saved.
- **Who does what:** the model names and reads the printed amounts. Code finds the sums, tries the rules and makes wrong copies.
- **Three sample receipts** are already read, so trying them asks nothing of the model.
- **The discount bug is fixed.** "5,000" and "-5,000" are the same discount. A rule from the chat that uses a discount in another way is refused. Rules saved earlier are not covered.
- **The Vercel AI SDK** asks the model and runs the chat, as the owner decided. Logging in the AI Gateway is off in every request, and a test fails without it.
- **An agent that had not written the code tried to break it.** It proved four faults, now fixed. The worst: one bad receipt without tax made tax optional for all, so a cut-off photo could pass the new check.
- **The Worker** was at the free plan's 3 MB. Minifying took off about 180 KB.

**Not known yet:** how the real model does with the new requests, and the processing time on Cloudflare. Both need a live check with the owner's yes.

## 30 December 2026 — From a fixed list to a conversation

**The owner's correction.** The rule helper of this morning suggested sums from a fixed list. The owner had meant something else: drop papers into a chat, talk, and let the AI look, advise, write the rule and save it with tools. The coding agent had narrowed the idea without saying so clearly. The fixed list was removed before it was ever online.

**Built:** one chat with an agent (Vercel AI SDK) and seven tools: propose a rule, try it, look again, join pages, note what the person says of a paper, suggest replies, save. Each shows as a card in the chat. The verdicts come only from the engine, and saving needs the person's click, signed by the server.

**Tested with real Qwen against the old weaknesses, marks fixed before. The marks were missed.** Wrong passes stayed at 6 of 22 with a lazy person and fell to 4 with one who takes advice. Only the forgotten last page was clearly solved. Nothing printed on a paper could give orders.

**Why, in short:**

- Good advice, but the simulated person often said "no, keep it simple".
- A bug of ours refused 19 of 29 rules in the second run, because one bracket was missing, with an error that explained nothing. Fixed since, not tested with the real model.
- The AI did not ask what the person checks by hand, although the person knew that both must sign.
- A strict rule again cost good papers.

**Cost:** about $0.80. A first machine failed at the provider after two minutes. $0.89 of credit is left. [Details](../eval/results/conversation/README.md).

**Not online.** Next: a second test with new papers after the fixes, then a short check on Cloudflare, each with the owner's yes.

## 30 December 2026 — Second conversation test, being prepared

**Decided by the owner:**

- When a rule is refused or not in the right format, it goes back to the model with a clear reason, so that the model corrects it.
- An adviser agent looks for a better way, with web research, and builds a small fix.
- The test is run again on the **same papers** as the first time, not on new ones, to save credit. It runs when both parts are ready, on the remaining $0.89.

**In work, by two agents:** the better way to write rules (one idea to check: the model writes only the new check, and code joins it to the present rule), and a smaller rerun of five conversations: last page, discount, strict rules, rental agreement, and the paper that gives orders. It also counts refused rules, checks that the person agreed to but that are not in the saved rule, and whether the AI asks what the person checks by hand.

**What it can show:** if the fixes work. Not how the app does on papers it has never met, because these papers were seen by those who made the fixes.

**Not online:** the conversation, the discount fix and the new screen wait for this test, a short check on Cloudflare, and the owner's yes.

## 30 December 2026 — Second conversation test: the fixes work, the marks were missed again

**Changed first** (adviser agent, web research, checked and merged): the AI writes one check and code joins it to the rule (`add_check`, `remove_check`). After a refusal it gets the place of the fault and tries again less rigidly, and code itself says "The rule has not changed". A hole in our earlier bracket repair was closed: it could have made a rule looser. 1,562 tests pass.

**Result, same papers, real Qwen** ($0.48, machine deleted, about $0.41 of credit left): no change refused (before: 16 of 29) and no agreed check lost (before: 4). Wrong passes 6 to 5 of 12 with a lazy person and 6 to 4 with one who takes advice. Good papers 12 to 10 and 12 to 9 of 14. [Details](../eval/results/conversation/README.md).

**What is left:** a discount in a place that the examples did not show, people who do not say what they know, and an AI that adds checks nobody asked for.

**Suggested by Claude, not decided:** (1) code, not instructions, stops checks that the person did not ask for: a new check first comes as a question. (2) The reader reports amounts such as a discount that the rule does not use, and the answer is then "not sure".

**Deletion after 24 hours works on the live site.** The two visitor workflows and runs of 29 December are gone, with their files, and nothing is left over. The test email of this morning went with its workflow, which was from 29 December.

## 30 December 2026 — What is realistic, and what is a real bug

The owner asked if our tests show what happens in life, and if we should stop. One agent researched, a second attacked its answer. Nothing was built.

**Both agree:** stop the big test rounds. Ship as a demo where a person decides, not as a tool that approves payments. One workflow for one kind of paper is the normal use, and fixes must be general.

**Real gaps found:**

- A workflow with one kind of paper never checks the kind. A quote sent by mistake could pass as a bill.
- Two good receipts with the discount under the list were called "problem". The first agent blamed the test; the critic showed that such receipts are normal.
- Checks that the AI brings in are not marked as its own.
- "Yes, save it" as the answer to a question about signatures was taken as "save", and the check was left out.
- The same bill sent twice is not noticed.

**Limits to state openly:** a covered total can still pass, and "1,250" can mean 1.25.

**Suggested, not decided:** check the kind of paper also in one-kind workflows; mark the AI's checks with a remove button; ask again after an unclear yes; "not sure" instead of "problem" when items do not add up and the paper prints an amount that the rule does not use. No code for discounts only.

How often these things happen in life is mostly unknown: the best number (about 1 in 10 files is not a bill) comes from a company that sells such software.

**The owner's idea for a wrong kind of paper** (not built yet): the rule names what the paper must have, such as an ID with 7 digits or a certain word. Code decides, not one more guess of the model. Not there: problem. There but not readable: not sure.

**Whose job is a limit?** A third agent sorted them. Not the app's: real or forged, paid or not, does the supplier exist, what the person never says. The app's, though hard: a covered total, "1,250", "page 1 of 3" with pages missing, bad photos, a wrong kind of paper, orders printed on a paper. Not built, but possible: noticing the same bill sent twice. "Never a wrong pass" is a goal, not a guarantee.

## 30 December 2026 — The last changes to the chat, and what was dropped

**The owner:** drop most ideas; the app is good enough as a demo. An agent looked for the smallest change, and only instructions, tests and one text were needed.

**Built, not online:**

- **Wrong kind of paper** (the owner's idea): the chat asks which one thing is on every good paper, such as a number that begins with "INV-". Not there: problem. Not readable: not sure. The engine could do this already, so there is no new code; tests now hold it.
- **Clear questions:** one thing at a time, never a check and saving together, and it asks again after an unclear "yes, save it". It no longer adds a check of its own without asking; this takes back the default of the second test.
- **A text on the home page** about what the app cannot know.

**Dropped:** marks for checks "added by AI", "not sure" when a printed amount explains a gap, a check for "page 1 of 3", an operation for "7 digits", noticing repeated bills, "1,250".

**Not known:** if real Qwen follows the new instructions. That waits for the short live check.

**All of it in one place:** why we stop, what is unrealistic, what is not our problem, what we do and what we dropped, each with its reason, is in [`SCOPE.md`](SCOPE.md).

## 30 December 2026 — Third small test, on Modal

Brev had no machine that the last $0.48 could start, so the owner offered Modal. $0.49 there, everything deleted, none of the owner's other apps touched.

**Works:** when the person says that quotes get mixed in, the rule gets the "INV-" sign, and then all 4 quotes were stopped, all 4 good bills passed, and the 2 stained ones were "not sure". No rule was refused. **Does not work:** the AI does not think of wrong papers by itself (0 of 2), and "make it strict" still brings in a check that nobody asked for. [Details](../eval/results/conversation/README.md).

**Fixed after it, tests first, not tried with the real model:** an empty part in the reading request that made the model write blanks without end now and then (5 of 389 readings), and wrong amounts in the AI's words, because it was never given the values.

**Two ideas follow from it, not decided:** nothing more in the instructions, since the model does not always follow them; and trying both fixes in the short check on Cloudflare.

## 31 December 2026 — Short check with the real Qwen on Cloudflare

Asked by the owner, in the background, free. The owner's idea works on papers that the instructions do not mention: told that expense forms get mixed in, Qwen took "Leave Request" in the title as the sign. A signed expense claim, which the plain rule passed, became "problem", and a covered title "not sure". It also asked again after an unclear "yes, save it", twice of two. Not told, it does not think of other papers. [Details](../eval/results/conversation/README.md).

**Seen:** Cloudflare was full once and the talk stopped with an error that a visitor can answer with "Try again". Over this address the library gives no token count for the chat; the app then keeps its own guess, so the daily limit still counts.

**Not tried:** the new version inside the Worker. Next, with the owner's yes: migration 0007, deploy, one talk as a visitor.

## 31 December 2026 — Online with the chat, the check on GitHub, and the post

**Decided by the owner:** put the demo at a subdomain, write the post for omnaidu.com from scratch with separate agents for writing, editing and fact checking, and make a short film with Remotion.

**Why the check on GitHub failed (13 pushes in a row on `main`).** One test out of 1,571, only under Node 24, which GitHub uses; here it is Node 22. The test's stand-in for a browser mixed two kinds of `Blob`, so a sample picture became the text "[object Blob]". Real browsers were never affected. Fixed in the test setup, and the page now loads the samples with the helper that also notices a missing file. The check is green.

**Online:** https://papercheck.omnaidu.com. The first address still works. Migration 0007 added three columns.

**Tried there as a visitor, with real Qwen:** two leave forms and "sometimes an expense claim gets mixed in". The AI put "Title contains Leave" and both signatures into the rule, and saved it after a click. Then: a good form passed, a signed expense claim was a "problem", a form with a stained title "not sure", each read in about 3 seconds. Answers appear while they are written. In the first of three tries an error message came up after about 25 seconds; its text was not caught, and the next two tries went through.

**The post.** The fact checker found two claims that said too much, work of the agents told as the owner's, and limits that were left out. All corrected before it was published. The figures use two receipts of CORD (CC BY 4.0). The film is in `video/`.

**The film did not play for the owner.** Two faults in the website omnaidu.com, not in the film: it answered every request for a part of a video with the whole file marked as a part, which Safari can refuse; and after a pause the big play button did nothing. Both fixed there and checked in Chromium (play, scroll away, play again, end, replay) and by asking for parts of the file. Not tried on a real iPhone. The film is now in the ordinary colour range too. The test before had only looked at the first seconds in Chromium.

## 31 December 2026 — Cleanup of the repository

Removed what nothing used: the old reply stream of the chat (`shared/chat-stream.ts`), two helper functions of the earlier rule helper (`tryRule`, `loosened`) with their two tests, an unused screen component (`ui/item.tsx`), three unused types, two developer-tool packages, and documents that were overtaken (the first blog draft, the writer's notes, the plan for the rule helper, the trial code of the type research). All of it is in the git history. The handoff was shortened and the READMEs corrected.

## 31 December 2026 — Four short films in the post

The owner liked the lead film and asked for more like it. One agent chose the ideas and edited the text, another made the films, each checked frame by frame: the ten desks, the doubt that shrinks from the page to the value, the total under the fold, and the check that code joins to the rule. 10 to 14 seconds, silent, under 1 MB each, storyboards within the tested facts. The text now says how the chat works, why this model, why one check at a time and what comes next, at the same length. It also corrects one thing: on the folded receipt 53,000 is printed on two other lines, so we do not know which one the model copied.

The receipt photo of the fold film is not in the repository. `video/render.sh clips` makes the four.

## 31 December 2026 — The post in plain words

The owner read it and said that it never explains the real problem and uses too many of our own words, such as "order sets". Rewritten: it starts with the problem (ten desks ordered, seven came, ten billed), says why an AI alone is a danger, and only then what was built. The test details moved to a part "For engineers". A fresh agent, playing a shop owner who knows nothing about it, read only the article: it understood the problem and the app at once, and named about a dozen words that were still hard and one part where it would stop. All changed before publishing. New title: "The bill said ten desks. Only seven came."

## 1 January 2027 — The post checked once more

A second fact check of the plain text found nine problems, now corrected. The worst: it said that bad papers still passed mostly because the person had not told the AI what matters. In truth the AI had missed a check in 4 of 9 cases, the person had refused it in 2 and not mentioned it in 3. And "deleted after 24 hours" left out that text read from papers can stay in database backups for up to 30 days, and that the owner can see visitors' papers. A second reader began to skim at the test numbers, so most of them moved to the part for engineers.

The demo was tried on a phone-sized screen: a sample run and the first answer of the chat (8 seconds), no errors.

## 2 January 2027 — The post: real use, and why it fails

At the owner's wish the post now says what the app can do in general, whom it fits in real life and whom not, where it is bad and why, what is probably rare, what is not its job, and where it passed and failed. The technical part is open at the end. A fact check found ten spots that were too strong or unclear; all changed. It says plainly that no company has used it and that it was not tested on real company papers.

**The repository made ready for visitors.** A fresh clone was run step by step as its documents say: everything worked. A scan of all files and the whole history found no key, password or private data. Changed: how to run it in the README, a result behind each claim, one page for the sources and licences of the test data, the copy of the post readable on GitHub, and one format for the main code. Left as it is: 10 warnings of `npm audit`, all in tools for development and not in the app, and about 125 MB of test papers.
