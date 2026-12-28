# Document checker test data

Order (PO), delivery note and bill (invoice) pages with truth, for measuring: reading accuracy, made-up values for
fields that are not printed, item-name matching, missed bad sets and false alarms. All own-set companies are invented.

    sh build.sh      # rebuild everything (downloads ready-made data into downloads/ the first time)
    sh check.sh      # run every check; exit code 0 only if all pass

Needs: uv, Python 3.13, Node 22 with Playwright + Chromium, poppler (pdftoppm, pdftotext, pdfinfo),
curl, and the DejaVu and Liberation fonts. Two rebuilds on this machine gave byte-identical set_a/, set_b/, truth/,
ready/ and mapping.json. Other versions of Chromium, fonts or poppler may render differently (not tried).
Built with Playwright 1.63.0, poppler 24.02.0, the pillow/numpy versions pinned in build.sh.

**In the repository:** the own sets, their truth and the scripts. `ready/` is not included: `build.sh` fetches those two
public sets from their sources. The answers are public on purpose, so a future model may have seen them.

## Contents

| Path | What |
|---|---|
| set_a/ | **practice**: 20 sets (12 bad, 8 good), 60 pages, layouts A1-A2, trades plumbing / paint / cleaning |
| set_b/ | **test**: 100 sets (60 bad, 40 good), 300 pages, layouts B1-B4, trades building / electrical / food / office |
| set_*/pdf, png, photo | clean PDF, clean PNG (150 dpi), simulated phone photo (JPEG) |
| mapping.json | set id -> the nine files. **Do not give this or truth/ to the model** |
| truth/set_*/ID.json | printed fields per paper (null = not on the page), lines, line matches, signed, remark, problem, verdict, tags |
| ready/tern/ | 60 pages (20 PO, 20 delivery note, 20 invoice; 37 clean, 23 damaged), truth.json: reading test only |
| ready/cord/ | 50 real receipts, truth.json: reading test only |
| scripts/ | gen.py, render.js, photo.py, ready.py (build); check.py, check_ready.py (checks) |

Test bad sets: 16 billed more than delivered, 14 price above order, 10 billed not ordered, 10 billed not delivered,
10 wrong variant. Practice: 3, 3, 2, 2, 2. In both, half the sets are signed, half have a handwritten remark and half
use different item wording across papers, spread evenly over good and bad. 25.0% of optional fields are absent.

## Scoring notes

- `matches`: one row per product, `{order, delivery_note, invoice}` line numbers, null = no partner. Only the *same*
  product is matched. A substituted variant is therefore unmatched; `variant_of` says which order line it replaced.
- Wrong variant appears three ways: delivered and billed, billed only, delivered only (bill names the ordered item;
  the verdict is still "problem"). A variant is billed at the ordered price, so a wrong pack size can look oddly priced.
- Verdict rule: problem if a variant was substituted, or a billed line is not ordered / not delivered / more than
  delivered / priced above the order. Short delivery billed for what arrived is a pass, as is an order line neither
  delivered nor billed. Price tolerance is zero.
- Printed delivery-note quantity is what arrived; handwritten remarks agree with it and never change it.
- `signed` and `remark` are about the delivery note only. Orders and invoices always carry an "authorised signatory" scrawl.
- `spec` in a line is a checking regex, not a printed field; `product` is a label for scoring, not printed.
- Units are only respelled (bag/bags, Nos/pcs). There are **no pack conversions** (cases vs pieces).
- Dates in truth are ISO; pages print several formats. Money prints as 1,250.00 / 1250.00 / 1250 / 1,250.
- Clean PDFs keep a text layer, **including the handwriting**. Test reading from images (PNG/photo), not PDF text.
- Tern: money is converted to major units; values not printed (delivery note prices, blank discount) are null.
  `totals.gross` is the printed total, which on a few invoices is deliberately wrong arithmetic. Long item codes wrap
  over two lines, so compare codes ignoring whitespace. Damaged pages are only those its authors mark values-unchanged.
  `extra.Driver`, approvals and e-mail addresses in its truth are invented by its authors.
- CORD: Indonesian receipts, truth is CORD's `gt_parse` with line-item corrections (see ready/cord/CHANGES.json).

## Sources and licences

- Own sets: generated here. Handwriting font Caveat, SIL OFL 1.1 (scripts/assets/OFL-LICENSE.txt); signatures are random strokes.
- [Azzindani/Tern_Business_Documents](https://huggingface.co/datasets/Azzindani/Tern_Business_Documents), CC0-1.0,
  commit 0f88f0cb5d564c129374efecfb77aea2b3d74c93. Fabricated documents.
- [TextLayerAI/cord-v2-line-items](https://huggingface.co/datasets/TextLayerAI/cord-v2-line-items), **CC BY 4.0**,
  commit d2082c1c9c536dea824e81159d32aff1d90406bf: the CORD v2 test split (Park et al., 2019, "CORD: A Consolidated
  Receipt Dataset for Post-OCR Parsing") with corrected line items. Keep ready/cord/ATTRIBUTION.md with the images.
  Changes here: 50 of 100 rows sampled, pictures re-saved as PNG (same pixels). These are real receipts with
  identifying areas blurred or masked by CORD; keep them local.

Research used for layouts, wording and mismatch types (no design, name or identifier copied):

- https://localpos.in/delivery-challan-format/  (challan fields, note shortage on the challan when signing)
- https://www.fundraksha.com/formats/purchase-order-format  and  https://infralens.in/pmc/procurement/purchase-order-po
- https://gstbillpdf.in/gst-bill-templates/construction-materials  and  https://fandbos.com/assets/templates/delivery-challan-format.xlsx
- https://www.astera.com/type/blog/three-way-matching , https://www.mindsprint.com/resources/blogs/three-way-matching-accounts-payable ,
  https://cfologic.com/insights/ai-for-cfos/three-way-match-exceptions/  (common mismatches)
- https://invoicedataextraction.com/blog/invoice-line-items-dont-match-po , https://withtrion.com/guides/invoice-line-item-mapping/ ,
  https://linerecon.com/blog/match-invoice-different-skus/  (wording, units, substitutions)
- Item naming styles: Indian government tender item lists on mkp.gem.gov.in and https://iitk.ac.in/iwd/file/2025/06-Composite-CO-2025-26/ElectricalandLiftBOQ.pdf

## Limits

- Synthetic: six layouts, one page per paper, English, INR.
- Photos are simulated (flat perspective, shading creases, blur, noise, JPEG). Real photos are harder.
- One handwriting font and a small pool of remark phrases; signatures are generated strokes.
- Item wordings were written by hand by the builder. A check enforces that each keeps its distinguishing size or grade,
  but no second person has judged whether every pair is unambiguous.
- Invented company names were not searched for against real businesses.
- Only a sample of the images was looked at by eye; the rest rely on the automatic checks.
- No model has been run on any of it.
