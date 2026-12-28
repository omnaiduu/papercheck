"""Practice judgment scenarios: 2 per group, one of them with a not-sure variant. No company, person or photo shared with test."""
S = []
def sc(group, level, q, pages, facts, yes, no, ns=None, dis=""):
    S.append(dict(group=group, level=level, q=q, pages=pages, facts=facts, dis=dis,
                  v={k: dict(x=val[0], why=val[1]) for k, val in (("yes", yes), ("no", no), ("notsure", ns)) if val}))
sc("meaning","clear","Guidance: parking is repaid only for visits made for work, not for the normal commute to the usual office. Does the reason given make this parking repayable?",
["""@ Yarrow Bridge Design · Parking claim
Claimant: E. Halvorsen
Amount: 180.00
Reason: <<x>>"""],[(1,"<<x>>")],
("Parked at the Weir Road site to run the client walkthrough.","A work visit away from the office."),
("Parked by our own office on an ordinary day as the bus was late.","Ordinary commute to the usual office."),
("Parked near Weir Road for a while in the course of the day.","No reason connected to work is given."),
"'Weir Road' sounds like a site; the reason has to say it was for work.")
sc("meaning","hard","Rule: a note is a cancellation if the customer withdraws the order. A request to delay or change it is not a cancellation. Is this note a cancellation?",
["""@ Mossbank Joinery · Order note MB-31
<<x>>"""],[(1,"<<x>>")],
("Please do not go ahead with the shelving after all; we will manage without it.","The order is withdrawn."),
("Please do not go ahead with the shelving until June; we will be ready for it then.","A delay, not a withdrawal."),
None,"Both begin the same way.")
sc("consistency","clear","Is the number of attendees on the claim consistent with the sign-in sheet?",
["""@ Yarrow Bridge Design · Catering claim
Lunch for <<x>> attendees at the design review, 4 Sep 2026.""",
"""@ Sign-in sheet, design review, 4 Sep 2026
| Name |
| E. Halvorsen |
| T. Quill |
| B. Oduya |"""],[(1,"<<x>>"),(2,"B. Oduya")],
("three","Three people signed in."),
("nine","Only three people signed in."),
("all the","No number is claimed, so it cannot be compared."),
"Late arrivals might not have signed.")
sc("consistency","hard","Could both of these accounts be true?",
["""@ Mossbank Joinery · Fitter's note
I fitted the kitchen door on <<x>> and it closed properly when I left.""",
"""@ Customer message dated Friday 11 September 2026
The kitchen door fitted on Tuesday 8 September has begun to stick."""],[(1,"<<x>>"),(2,"Tuesday 8 September")],
("Tuesday 8 September","Same day; a door can start to stick later."),
("Monday 14 September","The customer describes it fitted and sticking before that date."),
None,"A door closing properly and sticking days later do not conflict.")
sc("sufficiency","clear","Guidance: a booking claim needs a confirmation that shows the traveller's name. Is this evidence sufficient?",
["""@ Yarrow Bridge Design · Travel claim
Claimant: T. Quill""",
"""@ Ferry booking confirmation
Passenger: <<x>>
Sailing: 2 Sep 2026"""],[(1,"T. Quill"),(2,"<<x>>")],
("T. Quill","The traveller is named."),
("(not shown)","No name is shown."),
None,"The claimant may have booked it; the guidance wants the name.")
sc("sufficiency","hard","Guidance: a sample must be identified by both batch number and date taken. Is the sample sufficiently identified?",
["""@ Elderflower Dairy · Sample label
Product: yoghurt
<<x>>"""],[(1,"<<x>>")],
("Batch EF-22, taken 3 Sep 2026","Both batch and date."),
("Batch EF-22, taken by J. Moss","Date taken is missing."),
("Batch EF-2?, taken 3 Sep 2026 (ink run)","The batch number cannot be fully read."),
"One might guess the smudged digit from stock records.")
sc("clause","clear","Does the clause allow the borrower to take the item off the premises?",
["""@ Equipment loan terms, clause 3
3. Loaned equipment shall not leave the premises unless the duty manager has signed it out.""",
"""@ Loan slip
Item: projector. <<x>>"""],[(1,"unless the duty manager"),(2,"<<x>>")],
("Signed out by the duty manager.","The exception is met."),
("Signed out by a fellow borrower.","Only the duty manager can sign it out."),
("Signed out; signature unreadable.","Who signed cannot be told, so the exception may or may not be met."),"A deputy might count; the slip does not name one.")
sc("clause","hard","Does the clause forbid the charge?",
["""@ Storage terms, clause 8
8. No late charge is payable unless payment is more than 10 days overdue.""",
"""@ Account note
Payment was <<x>> overdue when the late charge was added."""],[(1,"more than 10 days"),(2,"<<x>>")],
("6 days","Not more than 10 days, so no charge is payable."),
("16 days","More than 10 days, so the charge is not forbidden."),
("some days","The number of days is not stated."),"'Forbid' flips the usual direction.")
sc("visual","clear","Is the chewing gum piece in the photograph whole, with no corner or chunk missing?",
["""@ Elderflower Dairy · Vending check
!photo <<x>>"""],[(1,"PHOTO")],
("visa:chewinggum:N001","The piece is whole."),
("visa:chewinggum:A023","A chunk is missing at the lower edge."),
None,"A very small chip is still missing material.")
sc("visual","hard","The complaint says the cashew is broken at its edge. Does the photograph support it?",
["""@ Complaint, Pinfold Stores
The sample cashew arrived broken at the edge.
!photo <<x>>"""],[(1,"PHOTO")],
("visa:cashew:A014","A bite is broken out of one edge."),
("visa:cashew:N002","The outline is complete."),
None,"Irregular natural outlines can look like small breaks.")
