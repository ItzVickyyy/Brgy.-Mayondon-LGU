# 02 · Interface and Printing

Sections 1–7: which documents the system produces, what each prints, and how printing onto the barangay's **pre-printed forms** works. Section 8: the interface (site map, pages, visual style, UI patterns). Use synthetic data only; never copy real rows, names, addresses or ID numbers from the source files into the repository. Open items carry a `(D-xx)` tag ([07-Decisions.md](07-Decisions.md)). Not client approval.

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
- **Form and data (blank paper):** the page is the image of the barangay's own blank Word file (exported to PDF by Word, turned into page images by `scripts/build-print-forms.py` into `public/assets/print-forms/`, listed in `src/lib/print/formBackgrounds.ts`), with the typed values at their own positions for that image: `formFit` in `src/lib/print/templates.ts` (patch 494, decision 181; Clearance, Franchise, Utility, Indigency and Assistance; Residency and First-Time Jobseeker are already measured on their image and have none), used only where a form image is drawn ("Form and data" and Save as PDF / Word); the data-only numbers belong to the pre-printed paper and are never changed by it. Never retype or redraw a form: if the barangay changes a Word file, export it again and run the script. A form without an image falls back to the typeset copy in `PrintForm.tsx`, a stopgap. Residency is `blankStock` and always prints in form mode.
- The first page images were made with LibreOffice (no Arial Narrow, so Cambria was substituted and blank paragraphs were trimmed to fit one page), so bottom blocks sit 16–80 pt higher than in Word and the Franchise seal was clipped by about 6 px at the bottom of the ring (repaired in patch 447 by adding only the missing ring pixels; Clearance and Indigency seals are whole; Residency, Utility, Assistance and the Jobseeker pages carry no round seal, checked Dec 2026). For the best match, export the BLANK files from Word, run `python3 scripts/build-print-forms.py <folder>`, then re-check coordinates with `--words <id>`.

**Rule: measure positions on the form image, never on a LibreOffice render of the .docx.**

**Paper sizes (owner decision, Nov 18, 2026).** Short = Letter 8.5 × 11 in. Long = the Philippine long bond 8.5 × 13 in (not US Legal, 8.5 × 14); change `paperDimensions.long` in `frontend/src/lib/print/paperSizes.ts` if the office stock is 14 in (the only place that decides it). The size is set per document (`paper.size` in `documentMeta`) and per template (`paperSize` in `templates.ts`); `@page`, the screen page box, the form image and the calibration sheet all read it. Only Jobseeker is Long (images 612 × 936 pt). Long has not been tried on the EPSON L3250: set the matching size in the driver (user-defined if needed), 100% scale, tray set accordingly.

**Documentary Stamp only (patch 389, decision 145).** A document with a stamp box (Barangay, Franchise and Utility Clearance, Residency) has a third choice in the History Print pop-up that prints that box alone, at its usual place with the saved calibration offsets.

## 4. What each form prints

**Barangay Clearance:** date (top right); name, address, **age calculated from birthdate**, birthdate, birthplace, civil status; purpose; under PURPOSE two lines as in the xls: `NOT APPLICABLE FOR LOAN PURPOSES` (Arial Narrow bold 14 pt, red `#ff0000`, key `purposeNote`) and the remarks `NO DEROGATORY RECORD ON FILE` (Cambria bold 14 pt). The form has no box for the note, so it prints unless the purpose contains "loan" (assumption; a real box needs a payload field and migration). Photo in the box on the right; bottom: valid ID, ID number, place and date of issue, official receipt number. **Free certificates print `FOC`** at the receipt line (Clearance, Utility, Franchise). Never in the thumbmark box or signature line. Pre-printed: two-month validity text, Punong Barangay signature, watermark, letterhead, labels, footer.
**Clearance positions (patch 360):** measured from a photo of a real test print on the pre-printed paper, not from the xls print preview (that gave a 14.5 pt row pitch; the paper's is 15.75 pt, which left every value 31-37 pt too low). `y` = paper label baseline - 3.7 (this printer's offset) - 0.873 x size. The paper does not match `clearance-0.png` (labels about 4.5 pt higher at the top, 21.5 pt lower at the CTC block). The stamp box is 54 pt high so its fourth line, `Certified by:`, fits inside it.

**Certificate of Indigency:** date, name, address, age, sector (one or two), purpose, "Addressed to the office of [office]" (no colon, Arial 10 pt, `font: "note"`), then "Requested by: [name]" one line below, only when filled in (position not yet measured on paper). The `SECTOR :` label is not pre-printed, so three fields print it (`sectorLabel` x 51, `sectorColon` x 123.5 in Arial Narrow Bold 12 pt 1.2 pt lower than the value, `sector` x 135 in Cambria Bold 12 pt); none prints without a sector.

**Electrical and Water Connection:** date; check marks for Electric and/or Water; name; address; one of New/Reconnection and one of Residential/Commercial; location, CTC number, place and date of issue, receipt number. Use the paper variant with the different letterhead e-mail; never print a letterhead.

**Franchise Clearance:** date, name, address, tricycle association; vehicle block (make, type of body, motor number, color, plate number); CTC number, place and date of issue, receipt number. Every value is Cambria bold 12 pt. Row positions: `y` = label baseline on `franchise-0.png` minus 11 pt (NAME 332.4, ADDRESS 351.9, ASSOCIATION 371.3, MAKE 406.6, BODY 426.0, MOTOR 445.5, COLOR 464.9, PLATE 484.4; CTC rows 629.8, 645.3, 661.1, 676.6). No signatory field. The "23" beside the name on the form is treated as age and not printed. Issuance bugs and dead input boxes are still open (see the handover file `BMIRMS-V20.md`, kept outside the repository).

**Assistance certification:** its own layout, not a clearance. Logo pre-printed, no watermark, no DRY SEAL label. Print on the underlines or in the parentheses: name after Mr./Ms.; address after "resident of"; years/months of residency; sector; **one** assistance choice (financial, medical, burial); **one** recipient choice (oneself or a relationship); name the assistance is requested under; day, month, year in "Given this". Signatory is a Barangay Kagawad. The health condition is never printed.

**Residency (patches 366 and 368):** the page is a blank form image (`residency-0.png`: letterhead, title "CERTIFICATION", "To Whom It May Concern:", the three label rows and the footer; no underlines; made from the barangay's Word file with `compose-residency-image.py`, which is kept outside git). Everything between "To Whom It May Concern:" and "Issued this" is one typed text (`lib/print/residencyBody.ts`), the text saved in `issuances.additional_statement` (up to 1500 characters); an empty text prints the standard wording built from the resident record: "NAME is a registered resident of this barangay with postal address at ADDRESS, Mayondon, Los Baños, Laguna since birth up to present." (no address: "of this barangay"). It follows the Word print measured on paper: Verdana 12 pt, line k centred at y 275.2 + 16.77 k (template `y` 268.6, pitch 16.77), lines cut by measured width (patch 369; `residencyLayout.ts`, run by `layoutOverlay` with the browser's Verdana, 468 pt of room, 432 on the first line of a paragraph, which is indented 36 pt through `PrintFieldBox.dxKey` = `bodyDx<k>`; `buildPrintData` stores the plain text in `bodyText` and a first cut of 66 characters per line), a blank line between paragraphs, at most 15 lines; a longer text keeps its last words on line 15, where the printer shrinks them to the box. "Issued this 1st day of December 2026." (no comma, x 108) is one blank line under the body: `bodyShift` = (lines + 1) x 16.77 pt is added to its `y` through `dyKey`. The signatory prints as in the Word file: the typed name without "HON." and the position, both Verdana Bold 12 pt, centred on x 450 (width 180), the name 8 lines under "Issued this" but never lower than line 18 (`signatoryShift`, so it stays above the footer rows), the position 17.5 pt under it. The ID presented, OR number (or FOC) and Date issued values sit beside the three footer label colons (x 223.5, Verdana 9 pt, row centres 605.3, 617.6, 630.9); Date issued is numeric and unpadded (10/17/2024). The calibration sheet draws the moving fields at their base `y` (body length 0). **Justified (patch 369):** every line that has more of its paragraph after it is stretched to its width by `word-spacing` (`PrintFieldBox.justifyKey` = `bodyJustify<k>`, `OverlayText.wordSpacing`; a line that would need more than 8 pt per space stays left aligned, one a little too wide squeezes its spaces up to 1 pt before the font shrinks). **Documentary stamp box (patch 369):** the template has a `stamp` under the footer rows (x 72, y 645, 217 x 60 pt, Arial 9 pt, rows 13.8 pt apart, values on short rules from x 114, regular weight, "Official Receipt No. :"), filled from the payment (OR number or FOC, date of payment M/D/YYYY, certified by); `PrintStampBox` has optional look fields, the Clearance defaults are unchanged. **Not matched:** the subject's name is not bold; "th" of the day is not a superscript (they need overlay features, a later patch). In the New Issuance form the "Certificate wording" panel only fills the text box (presets and options are not stored); what is in the box prints. Wording varies by person: never hard-code example narratives or incident details; blotter stays out of scope (D-15). **Positions come from the Word print measured on paper (decision 128); still calibrate on the barangay's printer and report offsets.** Patch 370: the subject's name and the purpose print bold inside the justified lines (runs from `residencyLayout.ts`); Residency has the Date of payment and Certified by (initials) fields.

**First-Time Jobseekers:** values on three blank Long sheets; all three always print (the "Parts to print" box was removed, decision 105). Applicant sheet: name, birthdate, age, complete address, years/months of residency, sex/gender, civil status, educational attainment, course, JobStart beneficiary yes/no; the resident's photo prints under "Signature of Applicant" (box x 107.6, y 692.6, w 146.9, h 155.2 pt; New Issuance has the Photo step again, patch 374, decision 133). The Oath and Certification print the witness name (the issuer, capitals) and the date, with a typed or looked-up "Witness designation". Values are Verdana Bold 11 pt lifted 1.5 pt (`font: "form"`), except the date and the witness designation on the Oath and Certification, which are Verdana regular (`formRegular`). In "Data only" the Application and the Oath still print on their form image; the Certification, which the barangay has pre-printed and signed, prints its values alone at its own positions and without a signatory, and the History print dialog can print any of the three sheets on its own (decision 132). Decisions 118–124 in [07-Decisions.md](07-Decisions.md) hold the details, including the one open spacing item on the Certification page. Do not infer legal eligibility or auto-approve a request (D-16). Built by `scripts/make-blank-print-sources.py` and `scripts/build-print-forms.py`. Since patch 394 (decision 147) the pre-printed Certification in "Data only" does not print the witness name or designation, because the paper already carries its witness; the date still prints.

**Barangay ID front (no template yet):** only the remaining ID number after the pre-printed `ID No. 18-128-3597-` prefix, full name and address in the light-blue block above `MAYONDON, LOS BAÑOS, LAGUNA`, and the photo. **Back:** birthdate, birthplace, sex, civil status, valid-until date, emergency contact name, address and number. Never printed: logo, heading, prefix, blue block, labels, signatures, footer band, warning text.

## 5. Issuance metadata

Document type, purpose, issue date, resident reference, unique issuance reference, ID/CTC presented where applicable, receipt number (or a non-applicable value), issuing account, status, correction reason where required, and expiry date **only where an approved rule exists**. Not every field applies to every document (D-14).

## 6. Template requirements

- **One template per form**; never a shared generic print page.
- Field positions and photo boxes are template configuration in `frontend/src/lib/print/templates.ts`, relative to the paper size. Defaults are estimates until calibrated on real paper.
- Compute age from birthdate; define behaviour for a missing or invalid one.
- For choice fields print the mark only in the matching box or parentheses, never both options.
- Photos: client-approved size, placement and aspect ratio.
- **Calibration:** **Issuance settings → Printing setup** selects a template, saves per-template X/Y offsets in browser local storage, lets any single line, the photo box or the stamp box be nudged on its own ("Fine-tune each line", decision 125), prints a calibration sheet on plain paper (every box at its current shift) and resets offsets. Test on plain paper before official stock; confirm the printer does not scale, crop or shift; record printer model, paper size, orientation, scaling and template revision. Verify every template on actual paper (EPSON L3250).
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

---

## 8. Interface design

Site map, navigation, how each page behaves, the visual style, and the UI patterns new screens must reuse. Undecided items carry a `(D-xx)` tag ([07-Decisions.md](07-Decisions.md)). The palette and layouts are the **current implementation, not client-approved brand specs**; the system is staff-facing, so never add public accounts, announcements, online payments or blotter pages without client confirmation, and never put real resident data in screens, screenshots or demos.

### 8.1 Site map and navigation

```mermaid
flowchart TD
    A["System Entry"] --> B["Staff Login"]
    B --> E["Dashboard"]
    E --> F["Records Management"]
    F --> F1["Residents: list, search, profile"]
    F --> F5["Barangay IDs: list, status, Renew / Replace card"]
    F --> F3["Family and Sector Details"]
    F --> F4["Import Masterlist (admin only)"]
    F5 -.->|"opens New Issuance, ID type"| G
    E --> G["Issuance Management"]
    G --> G1["New Issuance"]
    G --> G5["Issuance History"]
    G5 --> G6["Details, correction with reason"]
    E --> I["My Account / User Settings"]
    E --> I3["Change password (forced after a temporary password)"]
    E --> J8["Activity Log (role-filtered)"]
    E --> J["Admin only"]
    J --> J1["Officials"]
    J --> J3["User Accounts"]
    J --> J9["Management Reports"]
    J --> J10["Backup and Restore"]
```

**Sidebar:** Workspace (Dashboard, Activity Log) · Records and Documents (Records Management, Issuance Management) · Administration, System Administrator only (Officials, User Accounts, Management Reports, Backup and Restore). **User menu:** My Account, User Settings, Language, Logout. Staff see only their own activity; administrators see everyone's. Restricted routes show a friendly screen to Staff, but **that is usability, not security**: the backend enforces every protected operation ([03-Security-and-Privacy.md](03-Security-and-Privacy.md)).

### 8.2 Pages

All pages below are connected to the API. Printing and forms: [02-Interface-and-Printing.md](02-Interface-and-Printing.md); tables and columns: [06-Database-Map.md](06-Database-Map.md).

**Dashboard.** Header with the **Issue Document** button (opens `/issuances?new=1`; closing the dialog drops the query value). The **Period** filter sits in the "Document Issuances Over Time" card and drives the whole page; it opens on This Year (This Week runs Sunday to Saturday, one bar per day). Summary cards: issued this month, clearances expiring in 30 days, Barangay IDs expiring in 30 days, pending drafts. Quick Actions row (solid navy cards, light surface on hover; **no per-card colours**). Charts: issuances over time (period "Overall" shows one bar per month up to 24 months, then one per year) and by document type. **Population cards** (active residents, counts only, unaffected by the Period): Total Population, Households, Voters, Gender, Age Brackets, Population per Purok / Sitio, Civil Status, Sectoral Indicators; definitions in [07](07-Decisions.md), "Decisions already made", section 3. "Expiring IDs and Clearances" lists the 5 soonest (`MAX_EXPIRING` in `backend/app/api/routes/dashboard.py`) with a "Showing the 5 soonest of N" line, beside "Recent Activities". Use real database values only; never present invented figures as barangay statistics. Which reports and thresholds the office needs is still open (D-21).

**Records Management** (`/records`; the old `/barangay-ids` only redirects to `?view=barangay-ids`). Tabs: Residents, Archived, Barangay IDs, Import Masterlist (admin only).
- *Residents:* search (case, accents, commas and spaces ignored: `Pena`, `Delacruz`, `Dela Cruz, Juan` all match; `backend/app/core/search.py`, shared with History and IDs), status filter, server paging, profile with sectors and issuance history. The table shows an ID status badge, not the number. **Archive, never delete** (admin only). Adding a resident, or editing a name or birthdate, warns of a possible duplicate (amber box listing who matched, archived included; "Save anyway" confirms a namesake). Save buttons ignore a second click while a save runs.
- *Barangay IDs:* latest issued card per resident, search by name, ID number or reference, status filter, four counts. Admins get an **ID number series** card (prefix, next number, digits, year in number, yearly restart, automatic numbering; starts **off**): while on, staff cannot type a number, a resident keeps an existing number, and an admin override is logged. **No "Create Barangay ID" button**: IDs are issued in Issuance Management. **Renew** and **Replace card** open `/issuances?resident=<id>&type=BARANGAY_ID` (query values are removed when the dialog closes). No Print button until an ID card layout exists (D-44, D-45). Validity: one year, six months for new or renting residents (D-18).
- *Family & Sector:* sectors with active-resident counts, residents per sector, View profile. Family and Beneficiary cards stay disabled until the client lists the fields (D-20).
- *Import Masterlist:* four steps: choose a CSV or XLSX (10 MB, 30,000 rows) → map columns, date format, duplicate rule → preview (new / duplicate / problem counts, problem report CSV) → confirm, one transaction. Staged rows are deleted on import, cancel or after 24 hours. Missing streets show an amber box with "Add N streets and check again"; a plain check never changes the streets list. Known problem messages are translated in `src/lib/importProblems.ts`; the downloaded report stays English.

**Issuance Management.** Resident first, then type and purpose, then only the fields that document needs; drafts save automatically (a draft is not an issuance until issued). History: search by reference, resident or official receipt number, type and status filters, details dialog, Void, Archive and Restore (staff and admins, decisions 143 and 149), discard draft. A void also archives the document; ticked rows in the Active view get **Archive (n)** and **Void (n)** with one reason (no bulk Restore). With no heading clicked, Pending (draft) documents come first (decision 154). Corrections need a reason and an audit entry; the original is never overwritten. **Issuance settings** (gear dialog): Printing setup (calibration) plus editable lists (Valid IDs, Sectors, Streets, Subdivisions, Tricycle associations, Purposes, Addressed offices, Educational attainment) for staff and admins alike. A purpose or street in use cannot be deleted; renaming changes existing labels and reports; addressed-office and education entries are suggestions only.

**Officials** (admin only). Separate from login accounts: add, edit, end term, reinstate; never deleted. Adding an official never creates an account. The New Issuance form reads the same list for signatories and witnesses.

**User Accounts** (admin only). Only an administrator creates accounts; no self-registration, no pending state (D-11). A new account starts with the fixed default password (`backend/app/core/security.py`, `frontend/src/config/site.ts`), shows a "Temporary password" badge, and the user is sent to `/change-password`, which blocks every other page until changed (D-12). Edit User can reset another account to the default; an admin cannot type another person's password.

**Activity Log.** Server-side filters, paging and module list; Staff only receive their own rows; titles shared with the Dashboard in `src/lib/activity.ts`. Never log passwords, tokens or unneeded resident data. Sign-ins and failed sign-ins are recorded (`auth.login`, `auth.login_failed`); denied permission attempts are not (D-24).

**Management Reports.** Summary cards (Documents Issued, Records Expiring, Masterlist Imports), reports by document type, purpose, expiring records (snapshot as of today), account activity, masterlist imports (latest 100), deaths. CSV is built in the browser from the loaded rows and stays English. Needs confirmed with the client (D-21).

**Backup and Restore** (admin only). Manual backups, real history, verify and download. Restore from the screen only checks a backup and shows the offline PowerShell command (type `RESTORE` to continue); the schedule is read-only and set on the server with `scripts\register-backup-task.ps1`. Details: [04](04-Architecture-and-Deployment.md), [08](08-Host-Checks-and-Testing.md).

**Footer and login.** Version, Dev Note, Terms of Use and Privacy Policy popups (the login page also has "About this system"). The legal text is a draft marked "Draft, pending barangay review" (D-38). `/welcome` only redirects to `/login` (D-27).

**Language.** English and Filipino; the Profile menu's Language item sets it, stored in `localStorage` (`app-language`), `<html lang>` follows; the app starts in English. Strings are in `frontend/src/i18n/en.json` and `fil.json` (`tests/i18n.spec.ts` keeps the keys equal). Stored values such as sex or civil status stay English in the database. Printed documents ignore the interface language. **The Filipino text is a draft; a Filipino speaker must review it before staff see it.**

**Notification bell.** One red numbered dot at the top-right (unread notices plus open reminders). The menu lists reminders first under "Needs your attention" (red = urgent: two-factor, backup tool missing; orange = soon: recovery questions and, for staff nobody asked, two-factor; both are shown to staff and administrators alike and cannot be postponed; blue = optional), then the newest notices with "mark all as read". The list comes from the audit log filtered by role, refreshes about every 45 seconds, and follows the language in use. A small dark bubble left of the bell loops through reminders and new notices (about 4 s shown, 2.5 s hidden; stops while the menu is open; not drawn under reduced motion; under 640 px it is fixed under the header without an arrow). Test ids: `notification-bell`, `notification-badge`, `notification-teaser`, `notification-item`.

### 8.3 Visual style

Formal, calm, clean, office-focused. Navy-leaning primary, white and light-grey surfaces, consistent borders, responsive cards and tables, persistent sidebar on desktop and collapsible below that. **Responsive but desktop-first; phone view is not a priority (D-29).** In the icon-only sidebar each icon shows its name on hover and section labels ignore the mouse (`tests/sidebar-collapsed.spec.ts`).

OKLCH tokens in the global stylesheet are authoritative; hex values below are rounded:

| Token | Light | Dark | Use |
|---|---|---|---|
| Background / Foreground | `#FFFFFF` / `#0A0A0A` | `#0A0A0A` / `#FAFAFA` | Page and main text |
| Card | `#FFFFFF` | `#343434` | Cards, panels |
| Primary | `#0C2F52` | `#1D4F82` | Solid fills with white text (buttons, selected chips) |
| Brand | `#0C2F52` | `#79B5F8` | Blue **text, icons, tints, borders, rings** |
| Muted / muted text | `#F5F5F5` / `#737373` | `#262626` / `#A1A1A1` | Quiet surfaces, supporting text |
| Border | `#E5E5E5` | alpha-white | Separators, inputs |
| Destructive | `#E7000B` | `#FF6467` | Errors, destructive actions |
| Sidebar | `#FAFAFA` | `#343434` | Navigation |

Base radius `0.625rem`. **Colour rule:** use `text-brand`, `bg-brand/N`, `border-brand`, `ring-brand` for blue text, icons and tints; `bg-primary text-primary-foreground` only for solid fills with white text; never `text-primary` for text. (In dark mode the old primary was nearly the same lightness as the background, about 1.65:1; the `--brand` token fixed it at about 8.4:1.) Do not change global tokens without a real contrast problem, reviewed in both themes. The palette is not client-approved (D-47) and has not been verified in a real browser in both modes.

**Type and spacing:** no custom font is defined (the brief suggests Arial; D-28). Headings `text-2xl font-bold tracking-tight sm:text-3xl`; form and table text at least 16 px; Tailwind spacing scale, cards `p-4 sm:p-5`, icons `size-4/5/6`; single column on narrow screens.

**Components:** existing shadcn/ui components; visible labels and accessible names on icon-only controls; 44 px minimum for primary touch controls; visible keyboard focus; confirm before archive, void, reject or restore; status as text, not colour alone; wide tables scroll horizontally or become cards; no sample-data badges or prototype banners (all data stays fictional). Contrast must be measured on rendered text before calling the design accessible.

**Print is separate:** screen styling is not print styling; print layouts are built and tested against the real forms.

**Assets:** logo at `/assets/images/Barangay%20Mayondon%20Logo.png` (2 MB, 2047 × 2048; resize to shrink the release ZIP). Confirm brand colours, typography, status colours and logo clear-space with the client (D-28).

### 8.4 UI patterns to reuse

- **Messages under inputs:** the message line always exists with a fixed height; only its text comes and goes, so nothing jumps. Use `FormMessage` (`components/ui/form.tsx`) or `components/Common/FieldError.tsx`, never a conditional `<p>`. `DateField` takes `message` and `messageId` and keeps a two-line (`min-h-8`) line; a form using it passes its message there. **New Issuance window (patch 465):** the message sits at the top right of its box on the label line (`FieldLabelRow` in `Common/FieldError.tsx`, fixed `min-h-5`, with `<FieldError className="min-h-0 text-right">`), so no empty line is kept under the box and the help text starts right under it; its `DateField`s use `reserveMessage={false}` (the line then exists only while a typed date is rejected). Use the same for any new field in that window. **Patch 466:** the "Document issued" step of that window is a small window (`sm:max-w-lg`, height by content) while the form stays full size; both are one `DialogContent` whose class depends on `successRecord`. The login form keeps its own spacing (messages `absolute top-full`). Measure jumps as the distance between two boxes, not viewport positions.
- **Resident form rows** (Add/Edit Resident and the quick-add in New Issuance): first, middle, last name and suffix; birthdate, birth place, sex, civil status; house number, street, purok; resident since with "lived here since birth"; residency type and voter registration; emergency contact (name, address, phone) on one line. On phones every field takes its own row. A new field goes into one of these rows, not a flat grid; full-width blocks must not carry `col-span-*` inside these single-column sections.
- **Lookup list rows** (Streets, Tricycle associations): name and Rename/Delete icons stay on one line on phones; a row stacks only while being edited. Streets and associations refuse names that differ only by case, accents, spacing, punctuation or `St.`/`Street`.
- **Operator tools (no screen):** `python -m app.import_barangay_ids_cli <file> --user <admin e-mail>` (dry run first, `--commit` to save; existing ID numbers are never overwritten; one transaction) and `python -m app.duplicate_report_cli` (read-only counts, never a name; `--show` lists same-birthday groups on the admin's own screen only). Run both inside the backend container; see the docstrings. More rules per area: [05-Developer-Guide.md](05-Developer-Guide.md).
- **Developers Privilege (391, decision 146):** a pale-gold badge (`Common/PrivilegeBadge.tsx`, brass left bar, navy text; tokens `--gold`, `--gold-soft`, `--gold-foreground`) shows for everyone in the New Issuance resident card and the profile header (not in the Records table). In New Issuance a privileged, active subject on a document with payment fields gets a gold note above the payment boxes and the payment locked: Free of charge ticked and disabled, receipt `FOC`, date of payment today (the Wednesday/Friday 1 PM shift is skipped). Another resident or document undoes exactly that lock. If the server answers 409 `privilege_revoked` the form unlocks, shows `privilege.revokedError` and the clerk enters the receipt again. Document History shows "Free of charge (Developers Privilege)" when `free_basis` is `developers_privilege`. Administrators only: Records row menu item and the profile button open `Records/PrivilegeDialog.tsx` (grant needs a note, end needs a reason, 3-500 characters, no `<` or `>`; the error shows after typing or a submit attempt; history of grants and ends below). Staff never see the note or the reason.
- **To follow (399, decision 150):** `documentConfig.ts` field `toFollow` (checkbox, group `payment`) is drawn by `NewIssuanceDialog.tsx` inside the Free of charge cell, at its right (the grid keeps two columns; below 640 px the two boxes still share the line, Free of charge wraps to two lines). It only sets the receipt text `TO_FOLLOW_RECEIPT` (`documentConfig.ts`, same text as the server). `buildPrintData.ts` needs no branch: a non-free payment already prints its receipt number, so `orNumber` and `stampOr` read `To follow`. Tests: `print-data.spec.ts`, `developers-privilege.spec.ts` (last test), `test_issuances.py`.
