"""Plain-English rules, half vague, half clear. Written for this kit; practice and test are separate lists.
label = the one detail a vague rule leaves out ('none' for a clear rule)."""

MISSING = ["none", "amount", "time_limit", "which_paper", "who_to_tell", "definition"]

PRACTICE = [
    ("Flag the claim if the amount is too high.", "amount"),
    ("Fail the leave request if it was sent in too late.", "time_limit"),
    ("The date must be after the date of approval, or fail. Three papers carry an approval date.", "which_paper"),
    ("If the inspection fails, send an email.", "who_to_tell"),
    ("Flag any large purchase that lacks a signature.", "amount"),
    ("Fail if the bill total is more than 50,000.", "none"),
    ("Fail if the claim form is dated more than 30 days after the receipt date.", "none"),
    ("Email accounts@example.com if the bill total is more than the order total.", "none"),
    ("The bill quantity must not be more than the delivery note quantity for any item.", "none"),
    ("Fail if the manager's signature box on the leave form is empty.", "none"),
]

TEST = [
    ("Fail the expense claim if the meal cost is excessive.", "amount"),
    ("Send the order for a second check when it is a big one.", "amount"),
    ("Flag bills that are much higher than the order.", "amount"),
    ("Fail the claim if the deposit is too small.", "amount"),
    ("The claim must be sent soon after the incident.", "time_limit"),
    ("Fail if the certificate is old.", "time_limit"),
    ("Reject the application if the references are not recent.", "time_limit"),
    ("Delivery must happen quickly after the order date.", "time_limit"),
    ("The name must match, otherwise fail. The set has an application, an ID card and a reference letter.", "which_paper"),
    ("Fail if the total is over 10,000. The set has a quotation, a purchase order and a bill.", "which_paper"),
    ("The date must not be in the past compared with the other date on the papers.", "which_paper"),
    ("If the claim is over 5,000, notify someone.", "who_to_tell"),
    ("Send a message when a safety item is marked as failed.", "who_to_tell"),
    ("Fail the rental application if the applicant is not suitable.", "definition"),
    ("Flag the delivery if the goods look unacceptable.", "definition"),
    ("Fail if the expense claim total is more than 2,000.", "none"),
    ("Fail if the bill date is earlier than the purchase order date.", "none"),
    ("The unit price on the bill must not be higher than the unit price on the order.", "none"),
    ("Fail if leave days are more than 10.", "none"),
    ("Call the webhook https://hooks.example.com/review if the insurance claim amount is over 25,000.", "none"),
    ("Email hr@example.com if the leave form has no manager signature.", "none"),
    ("Fail if the certificate expiry date is before the application date on the application form.", "none"),
    ("The rent on the agreement must equal the rent on the offer letter.", "none"),
    ("Fail if any item on the checklist is marked 'not done'.", "none"),
    ("Fail if the receipt is dated more than 60 days before the claim form date.", "none"),
    ("The delivery note must show the same purchase order number as the order.", "none"),
    ("Fail if the deposit is less than two months of the monthly rent.", "none"),
    ("Fail if the applicant's age on the application form is under 18.", "none"),
    ("Email stores@example.com if the delivered quantity of any item is less than the ordered quantity.", "none"),
    ("Fail if the claim form has no policy number.", "none"),
]


def cases():
    return [{"task": "vague", "dataset": "vague", "split": split, "case_id": "%s%02d" % (split[0], i),
             "cluster": "%s%02d" % (split[0], i), "mode": "text", "images": [], "pdfs": [], "rule": rule,
             "truth": {"missing": label}}
            for split, rules in (("practice", PRACTICE), ("test", TEST)) for i, (rule, label) in enumerate(rules)]
