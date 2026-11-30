# 04 · Documents and Printing

Which documents the system produces, what each prints, and how printing onto the barangay's **pre-printed forms** works. Use synthetic data only; never copy real rows, names, addresses or ID numbers from the source files into the repository. Open items carry a `(D-xx)` tag ([08-Open-Decisions.md](08-Open-Decisions.md)). Not client approval.

## 1. Source files

The client's files are **not in the repository**. The Word forms contain real residents' information and were removed from the whole git history (Nov 29, 2026); keep them offline, outside any clone. Only blank copies may ever be used (no resident data on any page).

| Source | Informs |
|---|---|
| `Barangay ID Layout.pub` | ID front and back |
| `Certification.xlsx`, `Clearance Issuing.xls` | Current workflow, typed lines and fonts per form |
| Word forms (Clearance, Franchise, Electrical/Water, Indigency, Assistance, Residency, First-Time Jobseekers) | Form images and wording; Residency may hold sensitive narratives, do not reuse them as defaults |

The workbook has **different purpose lists on different sheets** (D-14). In the app, the administrator-maintained purposes list is shared by Clearance and Indigency; Residency hides the three assistance-purpose names (`residencyExcludedPurposes`). That is an implementation choice, not barangay approval, and the `CLEARANCE POSTAL` list still needs a mapping decision.

## 2. Documents

The brief says to confirm the final list and **not add documents merely because a sample exists**. Damayan and other client forms are provisional until confirmed (D-13). Business and building clearances (municipal) and BIR/PhilHealth documents stay excluded.

| Document | Template | Paper | Status |
|---|---|---|---|
| Barangay Clearance | `clearance` | Letter | In brief |
| Certificate of Indigency (barangay's own) | `indigency` | Letter | In brief |
| Clearance, Electrical and Water Connection | `utility` | Letter | In brief |
| Barangay Franchise Clearance (tricycle) | `franchise` | Letter | In brief |
| Certification for assistance request (likely Damayan; also replaces the retired Marginalized Sector certificate) | `assistance` | Letter | Provisional |
| Residency certification | `residency` | Letter | Provisional (D-15) |
| First-Time Jobseekers packet (3 sheets) | `jobseeker` | Long | Provisional (D-16) |
| Barangay ID front and back | none yet | ID stock | In brief; no layout file (D-44) |

PhilHealth Certification was removed from the app entirely.

## 3. Printing rule (every form)

The system prints **typed values only**, as a transparent overlay on the client's existing paper. It must **not** recreate or print: letterhead, logos, watermark, title, fixed paragraphs, pre-printed labels and colons, the signatory's signature, the DRY SEAL label or the footer. Staff apply the dry seal; residents sign and thumbmark by hand; the system never creates signatures or seals. Leave thumbmark, resident-signature and signatory areas blank. Browser print must use **actual size / 100%** with headers and footers off.

**Print mode** (arrow beside the Print button on an issued row; remembered in the browser as `print-mode`):
- **Data only (pre-printed paper):** the rule above; the default.
- **Form and data (blank paper):** the page is the image of the barangay's own blank Word file (exported to PDF by Word, turned into page images by `scripts/build-print-forms.py` into `public/assets/print-forms/`, listed in `src/lib/print/formBackgrounds.ts`), with the typed values at the same positions as data-only mode. Never retype or redraw a form: if the barangay changes a Word file, export it again and run the script. A form without an image falls back to the typeset copy in `PrintForm.tsx`, a stopgap. Residency is `blankStock` and always prints in form mode.
- The first page images were made with LibreOffice (no Arial Narrow, so Cambria was substituted and blank paragraphs were trimmed to fit one page), so bottom blocks sit 16–80 pt higher than in Word and some images still show a clipped seal. For the best match, export the BLANK files from Word, run `python3 scripts/build-print-forms.py <folder>`, then re-check coordinates with `--words <id>`.

**Rule: measure positions on the form image, never on a LibreOffice render of the .docx.**

**Paper sizes (owner decision, Nov 18, 2026).** Short = Letter 8.5 × 11 in. Long = the Philippine long bond 8.5 × 13 in (not US Legal, 8.5 × 14); change `paperDimensions.long` in `frontend/src/lib/print/paperSizes.ts` if the office stock is 14 in (the only place that decides it). The size is set per document (`paper.size` in `documentMeta`) and per template (`paperSize` in `templates.ts`); `@page`, the screen page box, the form image and the calibration sheet all read it. Only Jobseeker is Long (images 612 × 936 pt). Long has not been tried on the EPSON L3250: set the matching size in the driver (user-defined if needed), 100% scale, tray set accordingly.

## 4. What each form prints

**Barangay Clearance:** date (top right); name, address, **age calculated from birthdate**, birthdate, birthplace, civil status; purpose; under PURPOSE two lines as in the xls: `NOT APPLICABLE FOR LOAN PURPOSES` (Arial Narrow bold 14 pt, red `#ff0000`, key `purposeNote`) and the remarks `NO DEROGATORY RECORD ON FILE` (Cambria bold 14 pt). The form has no box for the note, so it prints unless the purpose contains "loan" (assumption; a real box needs a payload field and migration). Photo in the box on the right; bottom: valid ID, ID number, place and date of issue, official receipt number. **Free certificates print `FOC`** at the receipt line (Clearance, Utility, Franchise). Never in the thumbmark box or signature line. Pre-printed: two-month validity text, Punong Barangay signature, watermark, letterhead, labels, footer.

**Certificate of Indigency:** date, name, address, age, sector (one or two), purpose, "Addressed to the office of [office]" (no colon, Arial 10 pt, `font: "note"`). The `SECTOR :` label is not pre-printed, so three fields print it (`sectorLabel` x 51, `sectorColon` x 123.5 in Arial Narrow Bold 12 pt 1.2 pt lower than the value, `sector` x 135 in Cambria Bold 12 pt); none prints without a sector.

**Electrical and Water Connection:** date; check marks for Electric and/or Water; name; address; one of New/Reconnection and one of Residential/Commercial; location, CTC number, place and date of issue, receipt number. Use the paper variant with the different letterhead e-mail; never print a letterhead.

**Franchise Clearance:** date, name, address, tricycle association; vehicle block (make, type of body, motor number, color, plate number); CTC number, place and date of issue, receipt number. Every value is Cambria bold 12 pt. Row positions: `y` = label baseline on `franchise-0.png` minus 11 pt (NAME 332.4, ADDRESS 351.9, ASSOCIATION 371.3, MAKE 406.6, BODY 426.0, MOTOR 445.5, COLOR 464.9, PLATE 484.4; CTC rows 629.8, 645.3, 661.1, 676.6). No signatory field. The "23" beside the name on the form is treated as age and not printed. Issuance bugs and dead input boxes are still open (see the handover file `BMIRMS-V20.md`, kept outside the repository).

**Assistance certification:** its own layout, not a clearance. Logo pre-printed, no watermark, no DRY SEAL label. Print on the underlines or in the parentheses: name after Mr./Ms.; address after "resident of"; years/months of residency; sector; **one** assistance choice (financial, medical, burial); **one** recipient choice (oneself or a relationship); name the assistance is requested under; day, month, year in "Given this". Signatory is a Barangay Kagawad. The health condition is never printed.

**Residency:** values on the blank form image (Letter, one page). The typed name and position sit above the CTC rows because the form has no signatory line (confirm). The additional statement is six unruled lines. Wording varies by purpose: never hard-code example narratives or incident details; confirm default wording, editable text and purposes; blotter stays out of scope (D-15).

**First-Time Jobseekers:** values on three blank Long sheets; all three always print (the "Parts to print" box was removed, decision 105). Applicant sheet: name, birthdate, age, complete address, years/months of residency, sex/gender, civil status, educational attainment, course, JobStart beneficiary yes/no; the resident's photo prints under "Signature of Applicant" when one is on file (box x 107.6, y 692.6, w 146.9, h 155.2 pt; no Photo step in New Issuance). The Oath and Certification print the witness name (the issuer, capitals) and the date, with a typed or looked-up "Witness designation". Values are Verdana Bold 11 pt lifted 1.5 pt (`font: "form"`), except the date and the witness designation on the Oath and Certification, which are Verdana regular (`formRegular`). Decisions 118–124 in [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md) hold the details, including the one open spacing item on the Certification page. Do not infer legal eligibility or auto-approve a request (D-16). Built by `scripts/make-blank-print-sources.py` and `scripts/build-print-forms.py`.

**Barangay ID front (no template yet):** only the remaining ID number after the pre-printed `ID No. 18-128-3597-` prefix, full name and address in the light-blue block above `MAYONDON, LOS BAÑOS, LAGUNA`, and the photo. **Back:** birthdate, birthplace, sex, civil status, valid-until date, emergency contact name, address and number. Never printed: logo, heading, prefix, blue block, labels, signatures, footer band, warning text.

## 5. Issuance metadata

Document type, purpose, issue date, resident reference, unique issuance reference, ID/CTC presented where applicable, receipt number (or a non-applicable value), issuing account, status, correction reason where required, and expiry date **only where an approved rule exists**. Not every field applies to every document (D-14).

## 6. Template requirements

- **One template per form**; never a shared generic print page.
- Field positions and photo boxes are template configuration in `frontend/src/lib/print/templates.ts`, relative to the paper size. Defaults are estimates until calibrated on real paper.
- Compute age from birthdate; define behaviour for a missing or invalid one.
- For choice fields print the mark only in the matching box or parentheses, never both options.
- Photos: client-approved size, placement and aspect ratio.
- **Calibration:** **Issuance settings → Printing setup** selects a template, saves per-template X/Y offsets in browser local storage, prints a calibration sheet on plain paper and resets offsets. Test on plain paper before official stock; confirm the printer does not scale, crop or shift; record printer model, paper size, orientation, scaling and template revision. Verify every template on actual paper (EPSON L3250).
- Keep templates and generation resources **local** so printing works offline. Never print from a generic preview.

## 7. Questions for the client

1. Are Residency and Jobseeker as values on the barangay's blank forms the output they want, and is the Residency wording approved? (D-15, D-16)
2. Should all three Jobseeker parts always be generated, and who witnesses the oath?
3. Is residency duration typed or calculated from an approved start date?
4. Which fields are mandatory per document? (D-14)
5. Paper dimensions, orientation, printer models and photo size per template; do all workstations use the same settings? (D-17)
6. Approved purposes, sectors, ID types, receipt values, default notes and "addressed to" wording. (Valid ID and Sector lists are administrator-editable; the form stores the chosen item's id, so removing a list item cannot shift another name onto a printed document.)
7. Exact name and fields of the assistance certification: is it the Damayan form? (D-13)
8. Where the birthdate comes from, and whether the photo is captured, uploaded or taken from the resident record. (D-18)
9. Physical samples of both ID sides for calibration; account permissions (D-10).
