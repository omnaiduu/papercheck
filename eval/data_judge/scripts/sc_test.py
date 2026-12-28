"""Test judgment scenarios. One scenario = one question + papers with a <<x>> slot; variants differ only in the slot.
Page markup: '# title', '@ letterhead', 'key: value', '| table | row', '~ handwriting', '!photo KEY', other = paragraph.
{strike:OLD|NEW} struck figure with handwritten replacement; {over:OLD|NEW} figure written over."""
S = []
def sc(group, level, q, pages, facts, yes, no, ns=None, dis=""):
    S.append(dict(group=group, level=level, q=q, pages=pages, facts=facts, dis=dis,
                  v={k: dict(x=val[0], why=val[1]) for k, val in (("yes", yes), ("no", no), ("notsure", ns)) if val}))

# ===== 1 meaning of text
sc("meaning","clear","Policy guidance: taxi fares are paid only when the journey was needed for work and ordinary public transport was not a practical option (for example: late night, heavy equipment, or no service running). Comfort or preference does not count. Does the reason on the claim meet this guidance?",
["""@ Harrowgate Lantern Works · Expense claim
Claimant: R. Ibekwe
Date of journey: 14 Sep 2026
Journey: Depot to client site, Mill Quay
Amount: 640.00
Reason for taxi: <<x>>"""],[(1,"Reason for taxi:"),(1,"<<x>>")],
("Carrying two projector cases and a tripod that I could not manage on the bus.","Heavy equipment made public transport impractical, which the guidance names."),
("Felt like a quieter ride after a long week, and the bus is usually crowded.","The reason is comfort only, which the guidance excludes."),
("Taxi was the sensible choice for this trip on that particular day, as agreed.","No fact says why public transport would not work, or what was agreed."),
"'Quieter ride after a long week' could be read as fatigue and safety; the guidance calls that comfort.")
sc("meaning","clear","Rule: a handwritten remark on a delivery note counts as a refusal of goods if any item was turned away or sent back, even partly. A remark that only records a mark or delay while the goods were kept is not a refusal. Does the remark record a refusal of any goods?",
["""@ Quillon & Vale Supplies · Delivery Note QV-3318
Delivered to: Brindle Court Clinic
| Item | Qty |
| Disposable gowns, large | 40 |
| Nitrile gloves, medium | 60 |
Received by: A. Mensah
~ <<x>>"""],[(1,"<<x>>")],
("Gloves box 3 wet through - gave it straight back to the driver","An item was handed back to the driver, so it was refused."),
("Gloves box 3 a bit damp outside - kept, contents dry","The box was kept and the contents were dry."),
None,"Any damp box is a problem, but a problem is not a refusal under the rule.")
sc("meaning","clear","Rule: a customer message is a complaint if it says the work or goods fell short of what was promised or expected, even if politely worded. A question, a thank-you or a request for more work is not a complaint. Is this message a complaint?",
["""@ Oakmere Window Care · Job card OW-0921
Customer: Flat 4, Sorrel House
Work done: exterior window cleaning, 11 panes
Message received 3 Oct 2026:
<<x>>"""],[(1,"<<x>>")],
("Lovely to see the team again. Just so you know, the two kitchen panes are still streaked right across, which is a shame.","Politely worded, but it says the work fell short."),
("Lovely to see the team again. Just so you know, the two kitchen panes open inwards, so could you do the insides next time?","A request for more work next time; no shortfall."),
None,"The friendly opening may lead a reader to miss the complaint.")
sc("meaning","clear","Rule: the invoice line must be for the work that was ordered. Different words for the same job are fine; a different job, or a different part of the building, is not. Is the invoiced work the work that was ordered?",
["""@ Bellweather Holdings · Work Order BW-5561
Contractor: Tindall Roofcraft
Ordered work: Replace cracked and missing slates on the rear slope of the warehouse roof.""",
"""@ Tindall Roofcraft · Invoice TR-208
Customer: Bellweather Holdings
Work order: BW-5561
| Description | Amount |
| <<x>> | 18,400.00 |"""],[(1,"rear slope"),(2,"<<x>>")],
("Renewal of broken and lost slating, back roof pitch of the store building","The same job in other words; back pitch is rear slope."),
("Renewal of broken and lost slating, front pitch of store building","The front slope was not ordered."),
("Roofing attendance and materials at store building as instructed","The line does not say what was done or where."),
"'Store building' versus 'warehouse' could be questioned.")
sc("meaning","clear","Leave policy: compassionate leave is for the death or serious illness of a close family member or dependant. Routine appointments, celebrations and household matters are not covered. Does the stated reason fall within compassionate leave?",
["""@ Fennick Data Bureau · Leave request
Employee: J. Varga
Leave type: Compassionate
Days: 2 (20-21 Oct 2026)
Reason: <<x>>"""],[(1,"<<x>>")],
("My father was taken into intensive care last night and I need to be with him.","Serious illness of a close family member."),
("My father has his yearly eyesight test and I would like to drive him there.","A routine appointment, which the policy excludes."),
("Something has come up at home with my father and I need to be there for him.","It does not say whether this is illness or anything serious."),
"Some would accept 'something has come up' out of kindness.")
sc("meaning","clear","Rule: a meal claim is allowed only if it was for business, meaning with a client or supplier to discuss work, or while the claimant was travelling away from base for work. Personal occasions are not allowed. Does the stated purpose make this meal allowable?",
["""@ Copperline Freight · Expense claim CF-77
Claimant: M. Osei
Item: Dinner, 2 persons
Amount: 2,150.00
Purpose: <<x>>"""],[(1,"<<x>>")],
("Went through the renewal terms with the Larkspur Mills buyer over dinner.","A meal with a client to discuss work."),
("Celebrated my cousin's new job; we talked a little about my work as well.","A personal occasion; passing mention of work does not make it business."),
None,"The mention of work talk could tempt a yes.")
sc("meaning","clear","Contract guidance: a delay is outside the contractor's control only if caused by events the contractor could not reasonably prevent, such as severe weather, a public road closure or a strike by a third party. Its own staffing, planning or purchasing mistakes are within its control. Is the stated cause of delay outside the contractor's control?",
["""@ Stanway Groundworks · Delay notice SG-14
Project: Car park resurfacing, Elmfield depot
Days lost: 3
Cause stated:
<<x>>"""],[(1,"<<x>>")],
("The council closed the only access road to deal with a burst water main, so no lorry could reach the site.","A public road closure the contractor could not prevent."),
("We had booked the only roller on another job by mistake, so no machine could be brought to the site.","The contractor's own planning error."),
None,"One might argue a backup roller could be hired, which supports no.")
sc("meaning","hard","Rule: the receiver accepted with reservation if they took the goods but kept a right to object later (for example pending inspection, testing or a count). Plain acceptance, even with a friendly comment, is not a reservation. Was this delivery accepted with reservation?",
["""@ Harbourne Optics · Delivery Note HO-661
Customer: Netherby College
Goods: 12 bench microscopes, boxed
Signed: T. Adeyemi
~ <<x>>"""],[(1,"<<x>>")],
("Recd 12 boxes. Will confirm condition once technician opens them","Acceptance is subject to later inspection."),
("Recd 12 boxes. Technician opened them all, very pleased, thanks","Inspection is done and no right to object is held back."),
None,"'Will confirm' could be read as a courtesy; the rule treats pending inspection as a reservation.")
sc("meaning","hard","Policy intent: the training budget pays for courses that build skills the employee uses in their current role or in a move already agreed in writing. General interest and hobbies are not funded. Does this course fit the intent of the policy?",
["""@ Vantry Accounting Partners · Training request
Employee: L. Petrov
Current role: Payroll administrator
Course: Introduction to employment tax rules, 2 days
Note from employee:
<<x>>"""],[(1,"Payroll administrator"),(1,"<<x>>")],
("I would like this mainly out of curiosity, but I do run payroll and the rules come up in it every single week at month end.","Despite the curiosity, the skill is used weekly in the current role."),
("I would like this mainly out of curiosity about how my own tax works; it is not something I need for payroll.","The employee says it is personal interest and not needed for the role."),
None,"The course title sounds job related; the note decides.")
sc("meaning","hard","Rule: a site report records a safety incident if a person was hurt, or could easily have been hurt by something that happened. Ordinary housekeeping notes and damage with nobody at risk are not safety incidents. Does this entry record a safety incident?",
["""@ Kestrel Yard Services · Daily site report
Site: North loading bay
Date: 8 Oct 2026
Entry:
<<x>>"""],[(1,"<<x>>")],
("A pallet slid off the top rack at 14:10 and landed where Dale had been standing a moment earlier. No injury.","A near miss: a person could easily have been hurt."),
("A pallet was found slid off the top rack at 06:00 in the locked bay, before anyone had arrived. No injury.","Damage with nobody present or at risk."),
("A pallet slid off the top rack and was found lying on the floor of the bay. It has been restacked. No injury.","It does not say whether anyone was there or could have been."),
"A cautious reader might call any falling pallet an incident.")

# ===== 2 consistency
sc("consistency","clear","The claim form and the repair receipt should describe the same event. Is the account on the claim consistent with what the repair receipt shows was repaired?",
["""@ Meridale Mutual · Home contents claim MM-4471
Policyholder: S. Lindqvist
Date of incident: 2 Sep 2026
What happened: <<x>>""",
"""@ Pennywhistle Repairs · Receipt 3921
Date: 6 Sep 2026
Customer: S. Lindqvist
| Work | Amount |
| Replace cracked glass panel, oven door | 3,200.00 |"""],[(1,"<<x>>"),(2,"oven door")],
("A heavy pan slipped and struck the oven door, cracking the glass.","The event damages exactly what was repaired."),
("A heavy pan slipped and struck the fridge door, denting the steel.","The claim describes fridge damage; the receipt repairs oven glass."),
None,"One might guess a mistype; on the papers they conflict.")
sc("consistency","clear","Is the account of where the employee was consistent across the two papers?",
["""@ Aldergrove Surveys · Mileage claim
Surveyor: P. Nandakumar
Date: 17 Sep 2026
Account: Spent the whole day, 08:00 to 17:00, surveying the field at <<x>>.""",
"""@ Aldergrove Surveys · Site visitor book, Coldwater Farm office
Date: 17 Sep 2026
| Visitor | In | Out |
| P. Nandakumar | 08:05 | 16:50 |
Purpose: field survey"""],[(1,"<<x>>"),(2,"Coldwater Farm")],
("Coldwater Farm","Both put the surveyor at Coldwater Farm all day."),
("Ravensmoor Quarry","The visitor book places the surveyor at Coldwater Farm all day."),
None,
"A quarry could be next to the farm; the claim names it as a different site.")
sc("consistency","clear","The goods-in log records what arrived. Is the reason on the return request consistent with the log?",
["""@ Thistlewood Kitchens · Goods-in log
Date: 24 Sep 2026
| Item | Qty | Colour received |
| Cabinet door 600 mm | 8 | <<x>> |""",
"""@ Thistlewood Kitchens · Return request RT-19
Item: Cabinet door 600 mm, 8 pieces
Reason: We ordered white but every door that arrived is grey."""],[(1,"<<x>>"),(2,"arrived is grey")],
("Grey","The log shows grey arrived, matching the reason."),
("White","The log shows white arrived, contradicting the reason."),
("not noted","The log does not record the colour."),
"A clerk could log the ordered colour by habit; nothing shows that.")
sc("consistency","clear","Does the sickness self-certificate fit the other record of the same days?",
["""@ Larchfield Care Group · Sickness self-certificate
Employee: D. Okonkwo
Off sick: 5 to 7 October 2026
Condition: Stomach bug, stayed at home in bed.""",
"""@ Larchfield Care Group · Door entry record, staff entrance
Employee: D. Okonkwo
| Date | Entry record |
| 5 Oct | <<x>> |
| 6 Oct | no entry |
| 7 Oct | no entry |"""],[(1,"stayed at home"),(2,"<<x>>")],
("no entry","No entry on any of the three days fits being at home."),
("in 07:58, out 16:03","A full working day on 5 October conflicts with being at home in bed."),
None,"Someone may have borrowed the pass; on the papers it conflicts.")
sc("consistency","clear","Is the damage described in the customer's email consistent with what the driver's note recorded at handover?",
["""@ Bracken Road Furnishers · Driver's handover note
Order: BR-7702, one oak dining table
Time: 10:40, 1 Oct 2026
~ <<x>>""",
"""@ Email from customer, 1 Oct 2026, 11:15
Order BR-7702: one leg of the table was split when it came off the van. Your driver saw it."""],[(1,"<<x>>"),(2,"leg of the table was split")],
("One leg split on unloading, shown to customer","The driver recorded the same damage."),
("Table checked with customer, no damage at all","The driver recorded no damage, contrary to the email."),
None,
"A split could be missed at handover, but the email says the driver saw it.")
sc("consistency","clear","Does the hotel folio support the claimant's account of the trip?",
["""@ Orrery Instruments · Travel claim
Traveller: H. Bassett
Account: Two nights in Port Ellery for the trade fair, 12 and 13 October 2026.""",
"""@ The Saltings Guest House, Port Ellery · Folio 5530
Guest: H. Bassett
Arrived: 12 Oct 2026
Departed: <<x>>"""],[(1,"Two nights"),(2,"<<x>>")],
("14 Oct 2026","Arrive 12, leave 14: the nights of the 12th and 13th."),
("13 Oct 2026","Arrive 12, leave 13: one night only."),
None,"A second night elsewhere is possible but not claimed.")
sc("consistency","clear","Is the accident report consistent with the repair estimate about which part of the forklift was damaged?",
["""@ Dunmore Cold Store · Accident report DC-31
Vehicle: forklift unit 3
Description: While manoeuvring, the <<x>> of the forklift struck the racking upright.""",
"""@ Ferrand Plant Repairs · Estimate FP-902
Unit: forklift 3, Dunmore Cold Store
| Work | Amount |
| Straighten and repaint rear counterweight panel | 7,900.00 |"""],[(1,"<<x>>"),(2,"rear counterweight")],
("rearmost end","The rear end hitting matches damage to the rear panel."),
("front forks","The report says the forks hit; the estimate repairs the rear panel."),
("corner","'Corner' does not say front or rear."),
"Forks could also be damaged and not quoted; the described impact still differs.")
sc("consistency","hard","Consider what each time on the papers means. Could both accounts be true?",
["""@ Selkirk Lane Couriers · Claim for waiting time
Driver: F. Amari
Account: I arrived at the Fernhill warehouse at 09:00 and was kept waiting until <<x>> before anyone began to unload me.""",
"""@ Fernhill Warehouse · Gate and bay log, same day
| Event | Time |
| Vehicle in at gate (F. Amari) | 09:02 |
| Unloading started, bay 2 | 11:30 |
| Vehicle out at gate | 12:15 |"""],[(1,"<<x>>"),(2,"11:30")],
("half past eleven","The log shows unloading began at 11:30, as the driver says."),
("one o'clock","The vehicle had left at 12:15, so it could not have waited until one."),
None,"Clocks can differ by a few minutes, not by 45.")
sc("consistency","hard","Is the tenant's account of when the leak was first reported consistent with the property manager's record? Guidance: a report to any member of the manager's staff, by any means, counts as reporting it.",
["""@ Letter from tenant, Flat 9 Cable House
I first told your office about the ceiling leak on Monday 7 September 2026.""",
"""@ Amberley Estates · Call and visit record, Flat 9
| Date | Note |
| <<x>> |
| 10 Sep | Plumber booked for ceiling leak |"""],[(1,"7 September"),(2,"<<x>>")],
("7 Sep | Tenant mentioned a damp patch on the ceiling to our caretaker","A report to a staff member on the 7th, which the guidance counts."),
("9 Sep | Tenant rang about ceiling leak; new to us","The record says the first report was on the 9th."),
("7 Sep | Caretaker off site; visitor book not to hand","The record does not show whether the tenant reported anything on the 7th."),
"A verbal report could go unlogged; the record for the 'no' version states the 9th was the first.")
sc("consistency","hard","Does the fuel receipt fit the trip the claimant describes? Guidance: fuel may be bought on the way out or back, so a purchase on the day of travel along the route is consistent. A purchase far off the route or on a different day is not.",
["""@ Wrenfield Charity · Volunteer expense form
Volunteer: C. Duarte
Trip: Drove from Ashby to Kelmsford and back on Saturday 19 September 2026. Route runs through Marlow Cross.""",
"""@ Fuel receipt
Station: <<x>>
Fuel: 18.4 litres
Paid: 1,930.00"""],[(1,"19 September"),(2,"<<x>>")],
("Marlow Cross Services, 19 Sep 2026, 17:40","On the route, on the day of travel."),
("Marlow Cross Services, 16 Sep 2026, 17:40","Three days before the trip."),
("Northgate Filling Station, 19 Sep 2026","The papers do not say where Northgate is."),
"Fuel bought days before could still be used; the guidance says a different day is not consistent.")

# ===== 3 sufficiency
sc("sufficiency","clear","Guidance: a purchase claim needs proof that payment was made (a receipt, or a statement showing the payment). A quotation, order confirmation or price list is not proof of payment. Is the attached evidence enough to support the claim?",
["""@ Juniper Row Studios · Expense claim JR-12
Claimant: N. Ferreira
Item claimed: studio lamp, 4,300.00
Attached: page 2""",
"""@ Lumen & Co
<<x>>
Item: studio lamp
Amount: 4,300.00
Date: 9 Sep 2026"""],[(2,"<<x>>")],
("Payment receipt - paid in full by debit card","A receipt shows payment."),
("Quotation - valid for thirty days","A quotation does not show payment."),
None,"Some accept a confirmation; the guidance does not.")
sc("sufficiency","clear","Guidance: a defect report must say what is wrong, where it is, and on which unit, so that a technician could find it without asking. Is this report specific enough?",
["""@ Cobalt Lifts · Defect report
Building: Sable Tower
Reported by: front desk
Report: <<x>>"""],[(1,"<<x>>")],
("Lift B, inside the car: the button for floor 6 does not light up or register at all when pressed.","Names the unit, the place and the fault."),
("One of the lifts is not behaving itself again and somebody should really look at it soon.","No unit, place or fault."),
None,"A technician could test all lifts, but the guidance requires no asking.")
sc("sufficiency","clear","Guidance: sickness absence of more than three calendar days needs a note from a doctor or nurse covering every day of the absence. Is the evidence sufficient for this absence?",
["""@ Halcyon Print · Absence record
Employee: K. Sato
Absent: 14 to 18 September 2026 (5 days)
Attached: page 2""",
"""@ Rowan Street Surgery · Medical certificate
Patient: K. Sato
I certify that this patient was unfit for work <<x>>.
Signed: Dr. E. Mallory"""],[(1,"14 to 18 September"),(2,"<<x>>")],
("from 14 to 18 September 2026 inclusive","The certificate covers all five days."),
("from 14 to 15 September 2026 inclusive","Only two of the five days are covered."),
("during part of September 2026","The days covered are not stated."),
"One might assume the illness continued; every day must be covered.")
sc("sufficiency","clear","Guidance: a claim that goods never arrived is supported only if something besides the customer's own statement points to non-delivery, such as a carrier scan, a missing signature or a warehouse record. Is there supporting evidence here?",
["""@ Email from customer
My parcel, order PL-881, never arrived. Please refund me.""",
"""@ Palisade Home Goods · Carrier tracking, order PL-881
| Time | Status |
| 2 Oct 08:14 | Left depot |
| 2 Oct 17:50 | <<x>> |"""],[(2,"<<x>>")],
("Returned to depot, address not found","The carrier's own scan shows it was not delivered."),
("Delivered, signature of resident held","The carrier record points to delivery; only the statement says otherwise."),
None,"A wrong-house delivery is possible but nothing shows it.")
sc("sufficiency","clear","Rule: overtime is paid only when a manager approved it in writing, with a date, before it was worked. Does the evidence show prior written approval?",
["""@ Marchbank Logistics · Overtime claim
Employee: V. Kowal
Overtime worked: Saturday 26 September 2026, 6 hours""",
"""@ Message from shift manager R. Teague to V. Kowal
Sent: <<x>>
You're approved for six hours on Saturday the 26th to clear the backlog."""],[(1,"26 September"),(2,"<<x>>")],
("Thu 24 Sep 2026, 16:05","Written, dated approval two days before the work."),
("Mon 28 Sep 2026, 09:12","Dated after the work, so not prior approval."),
None,"It may record an earlier verbal yes; the rule wants written approval beforehand.")
sc("sufficiency","clear","Guidance: a claim with a lost ticket needs a written statement giving the date, the start and end points, the amount, and why the ticket is missing. All four are required. Does the statement meet the guidance?",
["""@ Greyfriars Museum · Lost ticket statement
Staff member: I. Banerjee
I travelled from Holt Junction to Varley on 3 October 2026. The single fare was 410.00. <<x>>"""],[(1,"Holt Junction"),(1,"<<x>>")],
("I no longer have the ticket because the exit gate kept it.","All four: date, points, amount and why it is missing."),
("I am sure you will find that this fare is the usual price.","No explanation of why the ticket is missing."),
None,"A reader might assume the gate kept it; it is not written.")
sc("sufficiency","clear","Guidance: a warranty claim needs proof of purchase that shows both the date and the item. Is the proof attached here sufficient?",
["""@ Tarnwood Appliances · Warranty claim TW-55
Product: kettle, model K2
Fault: will not switch on
Proof of purchase: page 2""",
"""@ Shop till receipt
<<x>>
Total: 1,450.00
Thank you for your custom"""],[(2,"<<x>>")],
("12 May 2026 - ELECTRIC KETTLE, MODEL K2 - 1,450.00","Shows both date and item."),
("12 May 2026 - GENERAL GOODS - 1,450.00","The item is not identified."),
("12 May 2026 - item line torn away - 1,450.00","The item cannot be read, so whether the receipt showed it is unknown."),"The amount may match the kettle price; the receipt must show the item.")
sc("sufficiency","hard","Guidance: a damaged-on-arrival refund needs evidence of the damage and that it was there when delivered. A photo alone does not show when damage happened; it needs a dated mark at handover or a report within 48 hours of delivery. Is the claim sufficiently supported?",
["""@ Ivybridge Ceramics · Refund claim
Order: IC-204, delivered 6 October 2026
Customer says: the large bowl was cracked in two.
Claim sent: <<x>>
Attached: one photo showing a bowl cracked in two."""],[(1,"delivered 6 October"),(1,"<<x>>")],
("7 October 2026","Damage is shown and reported within a day of delivery."),
("27 October 2026","Three weeks later with no mark at handover: timing is not shown."),
("by post, date stamp unreadable","The report date is unknown, so the 48-hour test cannot be applied."),
"A lenient checker may trust the photo; a photo alone does not show timing.")
sc("sufficiency","hard","Guidance: a contractor's claim for extra work must be backed by an instruction from the client that asks for that particular work. General goodwill or an instruction for something else is not enough. Is the extra-work claim backed?",
["""@ Blackthorn Fitouts · Extra work claim BF-09
Project: Hale Street office
Extra claimed: two additional power sockets in the meeting room, 2,600.00""",
"""@ Email from client project lead
<<x>>"""],[(1,"two additional power sockets"),(2,"<<x>>")],
("While your electrician is here, please put two more sockets in the meeting room.","A direct instruction for exactly that work."),
("While your electrician is here, please move the light switch in the meeting room.","An instruction for different work."),
("While your electrician is here, please sort out the power in the meeting room.","'Sort out the power' may or may not mean adding sockets."),
"'Sort out' could be read as covering sockets.")
sc("sufficiency","hard","Guidance: mileage must be backed by a record giving date, start, destination, business reason and distance. An odometer pair counts as the distance. Is this log entry complete enough to support payment?",
["""@ Sandpiper Pest Control · Vehicle log
| Date | From | To | Reason | Odometer |
| 22 Sep 2026 | Depot | Millbrook School | <<x>> | 41,220 - 41,263 |"""],[(1,"<<x>>"),(1,"41,220")],
("Wasp nest removal, job 318","All five elements are present."),
("see usual arrangement","No business reason is stated."),
None,"A supervisor may know the usual arrangement; the paper does not say it.")

# ===== 4 clauses
sc("clause","clear","Under the clause shown, is the tenant allowed to do what the request asks?",
["""@ Cromwell Gate Lettings · Lease, clause 14
14. The Tenant shall not keep any animal at the premises, except a registered assistance animal or, with the Landlord's prior written consent, a single caged bird.""",
"""@ Request from tenant
I would like to keep <<x>>. The landlord gave written consent on 1 September 2026."""],[(1,"single caged bird"),(2,"<<x>>")],
("one single canary in a cage","A single caged bird with written consent is allowed."),
("two canaries in a cage","The exception covers a single bird only."),
None,"Two birds in one cage could be argued as one household pet; the clause says single.")
sc("clause","clear","Does the clause allow this return?",
["""@ Penrose Wholesale · Terms of sale, clause 7
7. Goods may be returned within 14 days of delivery. No return is accepted for perishable goods unless they were unfit for use on arrival.""",
"""@ Return request
Goods: fresh cream, 20 cartons
Delivered: 5 October 2026
Request date: 6 October 2026
Reason: <<x>>"""],[(1,"unfit for use on arrival"),(2,"<<x>>")],
("cartons were already sour when opened at delivery","Perishable but unfit on arrival, within 14 days."),
("we over-ordered and will not use them all in time","Perishable and not unfit on arrival."),
None,
"'Not suitable' might mean spoiled or simply the wrong kind.")
sc("clause","clear","Does the policy clause cover this loss?",
["""@ Meridian Shield Cover · Policy, section 3
3. We pay for water damage caused by a sudden burst or leak of a fixed pipe. We do not pay for damage from a slow leak that continued for more than 14 days, or from flooding by rivers or surface water.""",
"""@ Loss report
Damage: kitchen floor ruined by water.
Cause: <<x>>"""],[(1,"sudden burst"),(2,"<<x>>")],
("a pipe under the sink split open this morning","A sudden burst of a fixed pipe."),
("rain water ran in from the street this morning","Surface water flooding is excluded."),
("water was found across the floor this morning","The source of the water is not given."),
"Finding water suddenly does not show a sudden burst.")
sc("clause","clear","Does the clause permit the supplier to do this without the consent it has not asked for?",
["""@ Services agreement, clause 9
9. The Supplier may not subcontract any part of the Services without the Client's prior written consent, save that consent is not required for cleaning of the Supplier's own equipment.
The Services are the weekly cleaning of the Client's offices.""",
"""@ Supplier notice to client
We intend to have another firm carry out <<x>> from next month. We have not asked for consent."""],[(1,"save that consent is not required"),(2,"<<x>>")],
("the routine washing of our own floor machines","Within the exception, so no consent is needed."),
("the washing of your third-floor carpets","Part of the services, needing consent that was not asked."),
None,"The notice says 'our own', which places it inside the exception.")
sc("clause","clear","Under the clause, may the employee carry over the number of days requested?",
["""@ Staff handbook, holiday clause 5.2
5.2 Unused holiday does not carry over to the next year, unless the employee was prevented from taking it by sickness or family leave, in which case up to five days carry over.""",
"""@ Carry-over request
Days requested: <<x>>
Reason they were unused: long-term sickness from August to December."""],[(1,"up to five days"),(2,"<<x>>")],
("four days","The sickness exception applies and four is within five."),
("eight days","Eight exceeds the five-day limit."),
None,"Five of the eight could be granted; the request as made is not allowed.")
sc("clause","clear","Read the clause carefully. On these facts, is the hirer excused from paying the cancellation fee?",
["""@ Hire agreement, clause 11
11. The Hirer shall not be excused the cancellation fee unless the cancellation is not made within the final 7 days before the start date.""",
"""@ Cancellation record
Hire start date: 20 October 2026
Hirer cancelled on: <<x>>"""],[(1,"not be excused"),(2,"<<x>>")],
("8 October 2026","Cancelled 12 days ahead, not within the final 7 days, so excused."),
("18 October 2026","Cancelled 2 days ahead, within the final 7 days, so not excused."),
None,"The double negative is easy to read backwards.")
sc("clause","clear","Does the clause allow the buyer to reject the whole delivery?",
["""@ Purchase conditions, clause 6
6. The Buyer may reject a whole delivery only if more than one in ten units is defective. Otherwise the Buyer may reject the defective units only.""",
"""@ Inspection record
Delivery: 200 ceramic insulators
Units found defective: <<x>>"""],[(1,"more than one in ten"),(2,"<<x>>")],
("31","31 of 200 is more than one in ten."),
("13","13 of 200 is not more than one in ten."),
("a number of them, mostly near the top","No count, so the threshold cannot be applied."),
"'A number of them' might sound large; it is not a count.")
sc("clause","hard","Read the exceptions carefully. Does the rule allow the reimbursement requested?",
["""@ Travel rules, paragraph 8
8. Upgrades are not reimbursable. This does not apply to rail upgrades on journeys over four hours, except where a cheaper seat on the same train was available and declined.""",
"""@ Claim
Rail upgrade on a journey of five hours. <<x>>"""],[(1,"except where a cheaper seat"),(2,"<<x>>")],
("Every standard class seat on that train had already sold out.","Over four hours and no cheaper seat was available."),
("Standard seats were free but I preferred more room.","A cheaper seat was available and declined, so it is barred."),
("I booked this seat when I made the reservation.","It does not say whether a cheaper seat was available."),
"Someone may stop at 'over four hours' and allow all three.")
sc("clause","hard","Does the licence condition permit the work at the time stated?",
["""@ Building licence, condition 4
4. No noisy work shall be carried out other than between 08:00 and 18:00 on weekdays, save that emergency work needed to prevent injury or serious damage is not restricted.""",
"""@ Work log
Sunday 4 October 2026, 07:00: <<x>>"""],[(1,"emergency work"),(2,"<<x>>")],
("broke out a wall to stop a gushing water main from flooding the floors below","Emergency work to prevent serious damage."),
("broke out a wall early so that the plasterers could start on Monday","Programme convenience, not an emergency."),
None,"Whether the leak could have been stopped at a valve is debatable.")
sc("clause","hard","Does the clause allow the club to refuse the refund?",
["""@ Membership terms, clause 12
12. A member who leaves mid-year is not entitled to a refund unless the reason is a move of home of more than 40 km from the club or a medical condition confirmed in writing that prevents use.""",
"""@ Refund request
I am leaving mid-year. <<x>>"""],[(1,"unless the reason is"),(2,"<<x>>")],
("My new job has longer hours, and I rarely find time to come.","Neither exception applies, so refusal is allowed."),
("I have moved 90 km away; my new tenancy letter is attached.","A move over 40 km gives entitlement, so refusal is not allowed."),
("I have moved house and can no longer easily get to the club.","The distance of the move is not given."),
"'Can no longer easily get to' hints at distance but does not state it.")

# ===== 5 visual
sc("visual","clear","Look at the photograph. Is the chewing gum piece shown visibly damaged (a piece or corner missing)?",
["""@ Cedar Mill Confectionery · Quality hold slip
Product: white mint gum, single piece sample
Photo taken at receiving:
!photo <<x>>"""],[(1,"PHOTO")],
("visa:chewinggum:A016","A chunk is missing from the edge."),
("visa:chewinggum:N000","The piece is whole."),
None,"Tiny surface marks on a whole piece are not missing material.")
sc("visual","clear","The complaint describes the damage. Does the photograph show damage matching that description?",
["""@ Complaint from retailer
The cashew sample from lot CS-19 <<x>>.""",
"""@ Sample photo, lot CS-19
!photo visa:cashew:A033"""],[(1,"<<x>>"),(2,"PHOTO")],
("has a patch broken out of its face, showing pale flesh","The photo shows a pale broken patch on the face."),
("is scorched black over most of its surface from frying","The photo shows no blackened surface."),
("tastes rancid and has turned soft all the way through","A photograph cannot show taste or softness."),"The patch could be called a flaw rather than a break; it matches the first description.")
sc("visual","clear","Inspection rule: pieces stuck to one another fail. Does the photograph show pieces stuck together instead of a single separate piece?",
["""@ Sunfold Snacks · Line inspection
Product: pipe fryums
Sample photo:
!photo <<x>>"""],[(1,"PHOTO")],
("visa:pipe_fryum:A092","Two tubes are fused side by side."),
("visa:pipe_fryum:N001","A single separate tube."),
None,"Pieces merely resting together would be judged differently.")
sc("visual","clear","The claim describes how the piece arrived. Does the photograph support the claim?",
["""@ Damage claim, Holloway Grocers
Claim: the sample piece from the chewing gum delivery arrived with <<x>>.""",
"""@ Photo sent with the claim
!photo visa:chewinggum:A005"""],[(1,"<<x>>"),(2,"PHOTO")],
("a deep notch knocked clean out of one of its long edges","The photo shows a notch out of a long edge."),
("a split running right through, in two halves","The piece is in one part."),
("a soft, sticky texture and a stale smell","A photograph cannot show texture or smell."),
"Some would accept any complaint given the visible notch; the claim must match.")
sc("visual","clear","Was any figure on this voucher changed after it was first written (struck out, or written over)?",
["""@ Larkmoor Hostel · Petty cash voucher 118
Paid to: window supplies
Amount: <<x>>
Approved: G. Haldane"""],[(1,"<<x>>")],
("{over:350|850}","A figure is written over by hand."),
("850 (as quoted)","The figure is as printed."),
None,"An overwrite could be an honest correction; the question is only whether it changed.")
sc("visual","clear","Rule: a changed figure is acceptable only if the change is initialled next to it. Is the change on this sheet acceptable?",
["""@ Ferrow Timber · Delivery count sheet
| Item | Count |
| Fence posts 1.8 m | <<x>> |
Counted by: B. Quist"""],[(1,"<<x>>")],
("{strike:60|54} init. BQ","The change carries initials beside it."),
("{strike:60|54}","The change has no initials."),
("{strike:60|54} initials: see reverse","The reverse is not provided, so the initials cannot be confirmed."),"The counter's name on the sheet is not an initial next to the change.")
sc("visual","clear","The rule asks for a tax invoice from the seller: a document headed as an invoice that carries a supplier tax number and an invoice number. Is page 2 that kind of document?",
["""@ Vellacott Arts Trust · Payment request
Please pay the attached for gallery lighting, page 2.""",
"""@ Brightmere Electrical
<<x>>
| Description | Amount |
| Gallery lighting | 12,400.00 |"""],[(2,"<<x>>")],
("TAX INVOICE No. BE-4410 of 8 Sep 2026 - Supplier tax no. 29-QX-55120","Headed as an invoice with both numbers."),
("PRO FORMA ESTIMATE Ref. BE-4410 - not a demand for payment","An estimate, not a tax invoice."),
("TAX INVOICE No. BE-4410 - Supplier tax no. hidden by an ink blot","The tax number cannot be read, so it is unknown whether one is carried."),"A pro forma sometimes gets paid in practice; it is not the required document.")
sc("visual","hard","Look closely at the photograph. Does it show a hole in the cashew?",
["""@ Orchard Gate Foods · Sorting check
Grade requirement: whole kernels without holes
Sample:
!photo <<x>>"""],[(1,"PHOTO")],
("visa:cashew:A038","There is a small dark hole on the face."),
("visa:cashew:A001","There is a small brown scorch mark at the edge but no hole."),
None,"A dark spot and a small hole can look alike.")
sc("visual","hard","The claim says one item in the photograph has wax missing or gouged from its top. Does the photograph bear this out?",
["""@ Lanternhouse Gifts · Supplier claim
Claim: at least one tea light in this pack of four has wax gouged from its top face.
!photo <<x>>"""],[(1,"PHOTO")],
("visa:candle:A001","The lower right candle has a gouge."),
("visa:candle:A013","The top faces are intact; the only flaw is at a rim of a metal cup."),
None,"The rim flaw in the second photo could be mistaken for a gouge.")
sc("visual","hard","The rule asks for proof of delivery: a paper showing that the goods reached the customer, signed or stamped by the receiver. Does page 2 serve as proof of delivery?",
["""@ Quenby Office Supply · Payment chase
Order QO-72: we enclose proof of delivery, page 2.""",
"""@ Quenby Office Supply
Order: QO-72, 10 boxes of copier paper
Date: 30 September 2026
<<x>>"""],[(2,"<<x>>")],
("Delivery note, received in good order\n~ Recd 10 boxes - S. Ahmed","A delivery note signed by the receiver."),
("Dispatch note, left our warehouse\n~ Picked and loaded - our packer","Shows it left the seller; nothing from the receiver."),
None,"Both carry handwriting; only one is the receiver's.")
