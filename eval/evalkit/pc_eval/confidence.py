"""How sure was the model? Uses vLLM token log-probabilities on the decided tokens only (the class, the yes/no,
the matched line numbers). Needs results lines to carry "logprobs": the runner does not send them yet.
A record without them is simply not counted here."""
import math
import re

BINS = [(0.0, 0.5, "under 50%"), (0.5, 0.7, "50-70%"), (0.7, 0.85, "70-85%"), (0.85, 0.95, "85-95%"),
        (0.95, 1.01, "95-100%")]
PATTERNS = {"classify": r'"class"\s*:\s*"([^"]*)"', "judgment": r'"answer"\s*:\s*"([^"]*)"',
            "mixed": r'"(?:q\d+|class)"\s*:\s*"([^"]*)"',
            "match": r'"(?:order|delivery_note|invoice)"\s*:\s*(\d+|null)\s*[,}]',
            "full": r'"(?:order|delivery_note|invoice)"\s*:\s*(\d+|null)\s*[,}]'}


def confidence(req, rec):
    """Probability of the least certain decided value, or None if the record carries no log-probabilities."""
    lp = (rec or {}).get("logprobs")
    if isinstance(lp, dict):
        lp = lp.get("content")
    if not lp or req not in PATTERNS:
        return None
    text, spans = "", []
    for t in lp:
        spans.append((len(text), len(text) + len(t["token"]), t["logprob"]))
        text += t["token"]
    worst = None
    for m in re.finditer(PATTERNS[req], text):
        a, b = m.span(1)
        p = math.exp(sum(s[2] for s in spans if s[0] < b and s[1] > a))
        worst = p if worst is None else min(worst, p)
    return worst


def table(pairs):
    """pairs: [(confidence, right)] -> {bin: (right, n)}"""
    out = {}
    for lo, hi, name in BINS:
        got = [r for c, r in pairs if lo <= c < hi]
        if got:
            out[name] = (sum(got), len(got))
    return out
