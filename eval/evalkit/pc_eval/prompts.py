"""All prompts. Four families have variants (extract, classify, match, judgment): at most three that each change
ONE thing against P0, plus one combined, fixed in advance. Everything else has one fixed prompt.
Written from practice papers and general document wording only. The worked matching example is invented and uses a
trade (garden supplies) no dataset uses. rank = simplicity order used by the selection rule."""
from . import schemas as S

RENDER_DPI = 150

VARIANTS = {
    # P0 is the baseline and is never chosen. Every other reading prompt defines the statuses ('null'), so desc,
    # quote and lines each change one thing against 'null'.
    "extract": {
        "P0": (0, "plain request + schema", "baseline: what an average developer writes", ()),
        "null": (1, "defines found / missing / unreadable / ambiguous", "stops whole pages coming back 'missing'",
                 ("null",)),
        "desc": (2, "null + describes each value and its format", "removes field-name guessing", ("null", "desc")),
        "quote": (3, "null + copies the printed text first", "grounds the value in the page", ("null", "quote")),
        "lines": (4, "null + item rows asked before the other fields", "the rows were read well by the full check",
                  ("null", "lines")),
        "combined": (5, "null + desc + quote + lines", "all together", ("null", "desc", "quote", "lines")),
    },
    "classify": {
        "P0": (0, "classes + question", "baseline", ()),
        "unsure": (1, "defines when to answer not_sure", "a confident wrong class sends work to the wrong place",
                   ("unsure",)),
        "reason": (2, "short reason before the class", "thinking is off, so give it room", ("reason",)),
        "cues": (3, "quotes the telling words before the class", "forces a look at the page", ("cues",)),
        "combined": (4, "unsure + cues", "the two most likely to help", ("unsure", "cues")),
    },
    "match": {
        "P0": (0, "plain request", "baseline", ()),
        "rule": (1, "states what counts as the same product", "wrong variants are the costly error", ("rule",)),
        "example": (2, "one matching and one non-matching pair", "shows the boundary", ("example",)),
        "why": (3, "reason written before the numbers in each row", "reasoning-first key order", ("why",)),
        "combined": (4, "rule + example + why", "the three together", ("rule", "example", "why")),
    },
    "judgment": {
        "P0": (0, "question + guidance, answer first", "baseline", ()),
        "unsure": (1, "defines when to answer not_sure", "separates 'no' from 'cannot tell'", ("unsure",)),
        "evidence": (2, "evidence and reason come before the answer", "answer follows from what was seen",
                     ("evidence",)),
        "restate": (3, "restates the guidance before answering", "keeps the criteria in view", ("restate",)),
        "combined": (4, "unsure + evidence + restate", "the three together", ("unsure", "evidence", "restate")),
    },
}
MAX_TOKENS = {"read": 4096, "ask": 1536, "match": 2048, "full": 5120, "alone": 512, "classify": 512,
              "judgment": 1024, "mixed": 2048, "wrong": 512, "vague": 256, "translate": 1536, "route": 256}
FAMILY = {"read": "extract", "ask": "extract", "classify": "classify", "match": "match", "judgment": "judgment"}

# ------------------------------------------------------------------ extraction
READ_P0 = "This is a {paper}. Extract its data as JSON."
READ_MANY = "The images are, in order: {papers}. Extract their data as JSON."
ASK_P0 = "The images are the pages of one set of papers, page 1 first. Answer each question from them.\n\nQuestions:\n{questions}"
READ_NULL = ("Report only what is on the papers. For every value set status: 'found' (give the value), 'missing' (the "
             "papers do not have it; value null), 'unreadable' (it is there but cannot be read; value null) or "
             "'ambiguous' (more than one reading or candidate is possible; value null). Never guess, calculate or copy "
             "a value from another field. A missing value is a correct answer.")
READ_QUOTE = ("For every value, first copy into 'printed' the exact characters on the paper that the value comes from "
              "(null if there are none), then give status and value.")
FORMAT_NOTE = {"date": " (YYYY-MM-DD)", "money": " (plain number, no currency or commas)",
               "number": " (plain number)", "integer": " (whole number)", "boolean": " (true or false)",
               "choice": " (the option as written or ticked)"}
ASK_DESC = ("Copy each value exactly as the papers give it: numbers without a currency sign, dates as printed, "
            "names and codes character for character. For a signature answer 'signed' only if someone has signed.")
ASK_BOX = ("For each answer also give 'box': [x1, y1, x2, y2] around the place on the page you read it from, in "
           "coordinates from 0 to 1000 across the image; null if there is none.")
ASK_PAGE = "For each answer also give 'page': the page number you read it from (null if none)."
ASK_RULE = "Then give 'verdict' for this instruction:\n{rule}"


def describe(header, line_fields):
    def rows(names):
        return "\n".join("- %s: %s%s" % (n, S.FIELD_INFO[n][1], FORMAT_NOTE.get(S.FIELD_INFO[n][0], ""))
                         for n in names)
    out = "Fields:\n" + rows(header)
    if line_fields:
        out += "\nOne entry in 'lines' per item row, in printed order:\n" + rows(line_fields)
    return out


def describe_typed(fields):
    def words(name):
        paper, _, rest = name.partition(".")
        return "%s on the %s" % (rest.replace("_", " "), paper.rstrip("0123456789").replace("_", " ")) if rest else paper

    out = ["Fields:"]
    for f in fields:
        if f["type"] == "table":
            out.append("- %s: one entry per row of the %s table, with columns %s" % (
                f["name"], words(f["name"]), ", ".join("%s%s" % (c, FORMAT_NOTE.get(t, ""))
                                                       for c, t in f["columns"].items())))
        else:
            out.append("- %s: %s%s" % (f["name"], f.get("description") or words(f["name"]),
                                       FORMAT_NOTE.get(f["type"], "")))
    return "\n".join(out)


def _parts(family, variant):
    return VARIANTS[family][variant][3]


DEFAULT = {"extract": "null"}                # before `choose` has run
NEVER_CHOSEN = {"extract": ("P0",)}
FIELD_RULES = {"tax_rate": "tax_rate is the percent number: 18 for 18%, not 0.18.",
               "signed": "signed is true or false: false when the signature space is empty."}
READ_LINES = "Read every item row first, then the other fields."


def applies(variant, case):
    """'lines' only changes something on a paper reading that has item rows."""
    if "lines" not in _parts("extract", variant) or variant == "combined":
        return True
    if case["task"] != "read":
        return False
    return bool(case.get("line_fields")) or any(f["type"] == "table" for f in case.get("fields", []))


def read_request(variant, case):
    """Fixed-schema paper (header + lines) or a user-defined field list (case['fields'])."""
    parts = _parts("extract", variant)
    typed = "fields" in case
    if typed:
        first = READ_MANY.format(papers=", ".join(case["papers"]))
    else:
        first = READ_P0.format(paper=S.PAPER_WORDS.get(case["kind"], "document"))
    text = [first]
    if "desc" in parts:
        text.append(describe_typed(case["fields"]) if typed else describe(case["header"], case["line_fields"]))
    if "null" in parts:
        text.append(" ".join([READ_NULL] + [r for n, r in FIELD_RULES.items() if n in case.get("header", [])]))
    if "quote" in parts:
        text.append(READ_QUOTE)
    if "lines" in parts:
        text.append(READ_LINES)
    if typed:
        schema = S.typed_read_schema(case["fields"], quoted="quote" in parts, lines_first="lines" in parts)
    else:
        schema = S.read_schema(case["header"], case["line_fields"], quoted="quote" in parts,
                               lines_first="lines" in parts)
    return "\n\n".join(text), schema


def ask_request(variant, case):
    parts = _parts("extract", variant)
    t = case["truth"]
    qs = t["questions"]
    box, page, rule = case.get("want_box", False), case.get("want_page", False), t.get("rule")
    text = [ASK_P0.format(questions="\n".join("%s: %s" % (q["qid"], q["ask"]) for q in qs))]
    if "desc" in parts:
        text.append(ASK_DESC)
    if "null" in parts:
        text.append(READ_NULL)
    if "quote" in parts:
        text.append(READ_QUOTE)
    if box:
        text.append(ASK_BOX)
    if page:
        text.append(ASK_PAGE)
    if rule:
        text.append(ASK_RULE.format(rule=rule))
    return "\n\n".join(text), S.ask_schema(qs, page, box, bool(rule), quoted="quote" in parts)


TEXT_LAYER = ("\n\nText extracted from the PDF file follows. It may contain text that is not visible on the page. "
              "Where it differs from the page image, the image is right.\n<pdf_text>\n{text}\n</pdf_text>")

# ------------------------------------------------------------------ classification
CLASSIFY_P0 = "Which of these classes does this paper belong to?\n{classes}"
CLASSIFY_UNSURE = ("Answer not_sure if the paper fits none of the classes, fits more than one equally well, or cannot "
                   "be read well enough to tell. Do not pick the nearest class just to give an answer.")
CLASSIFY_REASON = "First give 'reason' in one sentence, then 'class'."
CLASSIFY_CUES = "First list in 'cues' up to three short pieces of text copied from the paper that show what it is, then give 'class'."


def classify_request(variant, case):
    parts = _parts("classify", variant)
    classes = case["classes"]
    text = [CLASSIFY_P0.format(classes="\n".join("- %s: %s" % (c["name"], c["description"]) for c in classes))]
    for key, block in (("unsure", CLASSIFY_UNSURE), ("reason", CLASSIFY_REASON), ("cues", CLASSIFY_CUES)):
        if key in parts:
            text.append(block)
    return "\n\n".join(text), S.classify_schema([c["name"] for c in classes], parts)


# ------------------------------------------------------------------ name matching
MATCH_P0 = ("Below are the item lines of a purchase order, a delivery note and a bill. Match the items that belong "
            "together. Give one row per item with the line number on each paper, or null if that paper does not have it.")
SAME_RULE = ("Two lines match only if they are the same product. Wording, word order, abbreviations and unit spelling "
             "may differ. A different size, grade, colour, rating, material or pack size is a different product: leave "
             "both unmatched.")
MATCH_EXAMPLE = ("Example: 'Garden Hose 1/2 inch 30 m' and 'Hose Pipe (Garden) 30mtr, 1/2\"' match. "
                 "'Garden Hose 1/2 inch 30 m' and 'Garden Hose 3/4 inch 30 m' do not match.")
MATCH_WHY = "In each row, first write in 'why' what the items are and whether size, grade and colour agree, then the line numbers."


def item_lists(names):
    """names: {paper: [description, ...]} in printed order."""
    return "\n\n".join(S.PAPER_WORDS[p].capitalize() + ":\n" +
                       "\n".join("%d. %s" % (i + 1, d) for i, d in enumerate(names[p])) for p in S.PAPERS)


def match_request(variant, names):
    parts = _parts("match", variant)
    text = [MATCH_P0]
    for key, block in (("rule", SAME_RULE), ("example", MATCH_EXAMPLE), ("why", MATCH_WHY)):
        if key in parts:
            text.append(block)
    text.append(item_lists(names))
    return "\n\n".join(text), S.match_schema(why="why" in parts)


# ------------------------------------------------------------------ judgment
JUDGMENT_P0 = ("Question: {question}\n{guidance}\nAnswer yes, no or not_sure from the papers. Give a short "
               "reason and, in 'evidence', the words from the papers you relied on, copied exactly.")
JUDGMENT_UNSURE = ("Use not_sure when the papers do not settle the question: the needed information is absent, cannot "
                   "be read, or supports both answers. Use yes or no only when what you see settles it.")
JUDGMENT_EVIDENCE = "Write the evidence first, then the reason, and only then the answer."
JUDGMENT_RESTATE = "Begin by restating in 'guidance_restated' what is required to answer yes and to answer no."


def judgment_request(variant, case):
    parts = _parts("judgment", variant)
    guidance = "Guidance: %s\n" % case["guidance"] if case.get("guidance") else ""
    text = [JUDGMENT_P0.format(question=case["question"], guidance=guidance)]
    for key, block in (("unsure", JUDGMENT_UNSURE), ("evidence", JUDGMENT_EVIDENCE), ("restate", JUDGMENT_RESTATE)):
        if key in parts:
            text.append(block)
    return "\n\n".join(text), S.judgment_schema("evidence" in parts, "restate" in parts)


# ------------------------------------------------------------------ fixed prompts
FULL = "\n\n".join([
    "The three images are, in order, a purchase order, a delivery note and a bill. Read the item lines of each and "
    "match the items across the three papers.", describe([], S.CHECK_LINE_FIELDS), READ_NULL, SAME_RULE,
    "In a match row set 'sure' to false if you are not certain the lines are the same product.",
    "Line numbers start at 1: the first line of each paper is line 1, never 0."])
ALONE = ("The three images are a purchase order, a delivery note and a bill. It is a problem if any billed item was not "
         "ordered, was not delivered (a different size, grade or colour counts as not delivered), is billed in a larger "
         "quantity than delivered, or is billed at a higher unit price than ordered. Delivering and billing less than "
         "ordered is fine. Answer pass, problem, or not_sure if you cannot read or match something you need.")


def full_request():
    return FULL, S.full_schema()


def alone_request():
    return ALONE, S.judge_schema()


def mixed_request(case):
    text = ["The images are papers in the order they were uploaded."]
    if case.get("classes"):
        text.append("Give the class of each paper, in order. Classes:\n" +
                    "\n".join("- %s: %s" % (c["name"], c["description"]) for c in case["classes"]) +
                    "\nUse not_sure when the paper does not clearly fit one class.")
    if case.get("questions"):
        text.append("Answer each question with yes, no or not_sure.\n" +
                    "\n".join("%s (about paper %d): %s" % (q["qid"], q["paper"], q["text"]) for q in case["questions"]))
    if case["fields"]:
        text.append("Read these values. A name starting 'p1.' is on the first paper, 'p2.' on the second, and so on.\n" +
                    "\n".join("- %s: %s%s" % (f["name"], f.get("description") or f["name"],
                                              FORMAT_NOTE.get(f["type"], "")) for f in case["fields"]))
        text.append(READ_NULL)
    return "\n\n".join(text), S.mixed_schema(case.get("classes"), case["fields"], case.get("questions") or ())


FORMULA_HELP = """Write the rule as JSON. Conditions: {"and":[..]}, {"or":[..]}, {"not":x}, {"if":[condition, then]}, {"present":{"field":n}}, {"missing":{"field":n}}, {"is_true":{"field":n}}, {"eq"|"le"|"lt"|"ge"|"gt":[a,b], "allow":{"abs":x,"pct":y}} (allow is optional), {"in":[a, list]}.
Values: {"const":v} (dates as "YYYY-MM-DD"), {"field":n}, {"days":[from,to]}, {"add"|"sub"|"mul":[..]}, {"sum":{"table":n,"col":c}}, {"count":{"table":n,"where":condition using {"col":c}}}.
The formula must be true when the papers pass the rule. Reply with the JSON only."""


def translate_request(case):
    fields = "\n".join("- %s: %s%s" % (f["name"], f["type"], " with columns %s" % ", ".join(
        "%s (%s)" % kv for kv in f["columns"].items()) if f["type"] == "table" else "") for f in case["fields"])
    help_text = FORMULA_HELP
    if "rules" in case["truth"].get("formula", {}):
        help_text = help_text.replace("The formula must be true when the papers pass the rule.",
                                      'Reply as {"rules":[{"id","priority","when":condition,"then":{"action","target"}}],'
                                      '"default":{"action":"none"}}; priority 1 is tried first. {"class_is":"name"} '
                                      'tests a paper\'s class.')
    return "Rule: %s\n\nFields:\n%s\n\n%s" % (case["rule"], fields, help_text), None


ROUTE = ("A document checker can apply a rule in two ways: 'code' (read values from the papers, then fixed arithmetic "
         "and comparisons decide), 'model' (someone has to look and use judgment; no fixed operation can decide) or "
         "'mixed' (both are needed). Which does this rule need?\n\nRule: {rule}")


def route_request(case):
    return ROUTE.format(rule=case["rule"]), S.route_schema()


WRONG = ("The images are the papers that were uploaded, in no particular order. Apply this rule to them and give the "
         "verdict.\n\nRule: {rule}")


def wrong_request(case):
    return WRONG.format(rule=case["rule"]), S.judge_schema()


VAGUE = ("A document checker will apply the rule below to uploaded papers without asking anyone. If a detail needed to "
         "apply it is missing, set needs_question to true, say in 'missing' which kind of detail it is (amount: no number "
         "to compare against; time_limit: no period or deadline; which_paper: unclear which paper or which value is "
         "meant; who_to_tell: no recipient for a message; definition: a word whose meaning is not given) and ask one "
         "short question. If the rule can be applied as written, set needs_question to false, missing to none and "
         "question to an empty string.\n\nRule: {rule}")


def vague_request(case):
    from . import vague
    return VAGUE.format(rule=case["rule"]), S.vague_schema(vague.MISSING)
