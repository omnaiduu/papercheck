# Scoring kit

Turns the test papers into model requests, picks the prompts on practice papers, and scores the answers.

    python3 evalkit.py build --data ../data --out out     # the request lists (build the page images first, see each data set)
    python3 evalkit.py choose --out out PRACTICE_RESULTS  # picks one prompt per skill, from practice answers only
    python3 evalkit.py score --help                       # scores the answers
    python3 -m pytest tests                               # needs the built data sets

- **Six skills:** reading, sorting, matching, judgment, full rules, trust.
- **Prompt choice:** the rule is written at the top of `pc_eval/choose.py` and was fixed before any result.
  The plain prompt `P0` is always reported next to the chosen one.
- **Left out of every run:** the list with reasons is `EXCLUDED` in `pc_eval/adapters.py`.
- `out/` is not stored here, because `build` makes it again.
