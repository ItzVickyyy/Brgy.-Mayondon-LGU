# 08 · Open Decisions

The single list of everything **undecided, vague or contradictory**. Other files tag these as `(D-xx)`, and code comments cite them, so **never renumber and never delete a row**: closed rows are the decision history.

**When a decision is made:** write the answer, who decided and when in the row; move the answer into the document it affects; mark the row **Closed**. Status: **Open** · **Decided; action pending** (answered, a code change, test or content is still owed) · **Closed**.

**Who:** Client = Barangay Mayondon · Instr. = Prof. Camba / Sir Ramos / Sir Matute · Team = the group. **By:** V1 = Version 1 demo · Test = testing and technology transfer · Data = before any real resident data · Final = final report.

---

## A. Academic and process

| ID | Question and current state | Who | By | Status |
|---|---|---|---|---|
| D-01 | Do we hold the approved request letter (instructor signatures, client's receiving copy)? Yes; include it in the final report | Team | Final | **Closed** (Nov 1) |
| D-02 | The brief was signed by the **professor**; the Guide heading says "signed by the client" and the approval block still has blank client and leader lines. Has the client reviewed and approved requirements and architecture? | Instr. / Client | Test | Open |
| D-03 | Bracketed Guide values: mockup pages [5], mobile pages [2], presentation [15 min], respondents [10], photos per narrative [4], paper [A4 / short bond], submission [Google Drive], grading weights | Instr. | V1 | Open |
| D-04 | What do Sir Ramos (Networking 2) and Sir Matute (Client-Server) require beyond the Guide? | Instr. | V1 | Open |
| D-05 | Timeline conflict: the brief says development Nov 1–8 and testing Nov 9–13; the Guide has Version 1 in Week 15 and testing and transfer in Week 16. The Guide wins | Team / Instr. | V1 | Open |
| D-06 | **Week 14 deliverables** (wireframes, full-colour mockups, mobile mockups, one-page style guide, client feedback): **not produced**; the design was coded directly as a prototype. Follow-up below | Team | V1 | Answered; gap open (Nov 1) |
| D-07 | Instrument A cases and the 12 Instrument B statements: starter files exist in [Testing-Instruments.md](Testing-Instruments.md); the statements must be copied from the Final Project Guide, never invented. `Questionnaires.docx` (Filipino interview questions) is not in the repository | Team | Test | Decided; content pending |
| D-08 | Branch plan: `master` holds code and docs; `Foundation` is frozen; `Production` is the release branch. `draft/admin-portal` was merged into `master` (PR #9, Nov 7); the Branch sync check workflow was retired | Team | V1 | **Closed** |
| D-09 | `site.ts` pointed to a missing `docs/ROADMAP.md`; pointer removed from the code | Team | Final | **Closed** |

**D-06 follow-up (proposed, not decided).** (1) Ask Prof. Camba whether the coded prototype satisfies Week 14 or the separate artifacts are still required (add to D-03). (2) If required, produce them from the prototype rather than redesigning: screenshots as the [5] main-page and [2] mobile mockups, a one-page style guide from [03](03-Design-and-UI.md) section 3, simple wireframes if insisted; fictional data only. (3) Show the prototype to the client and record comments and changes; this is the missing evidence and can close D-10, D-11, D-13, D-20 and D-23 if put to the client at the same time.

## B. Accounts, roles and access

| ID | Question and current state | Who | By | Status |
|---|---|---|---|---|
| D-10 | Brief: **six accounts, all full access**. System: **Staff vs System Administrator**. Does the client approve the split? If not, the role UI and access matrix must be removed or reduced. Start: present the matrix and record the answer | Client | V1 / Test | Open |
| D-11 | Self-registration with approval vs admin-created accounts only. Owner decided admin-created only; UI removed. Not a client approval | Client / Team | V1 | **Closed** (Nov 7) |
| D-12 | Offline account set-up and recovery: the System Administrator creates the account with, or resets it to, the default password `ChangeThisPassword` (changed Nov 10); forced change at next sign-in. Security questions and optional two-factor added later. Not a client approval | Client / Team | Test | **Closed** (Nov 7) |
| D-25 | Even if all six keep full access: may staff delete, export, import, manage accounts, back up or restore? Proposed: staff cannot import, archive, void or restore. Decide per action, not per person | Client | Test | Open |
| D-39 | Backend authorization: `role` (admin/staff), `require_permission` on user, resident, lookup, official, issuance, activity, dashboard, report and backup routes, and the append-only audit log are **built**. No account `status` is needed (D-11). Still to do: direct-API authorization tests wherever a new route is added; the rest waits on D-10 | Team | Data | Mostly done |

## C. Scope, documents and printing

| ID | Question and current state | Who | By | Status |
|---|---|---|---|---|
| D-13 | **Final document list.** The brief says confirm the list and do not add documents because a sample exists; the app also has Damayan (assistance), Residency and First-Time Jobseekers. Exact name of the assistance form? Confirm the types in [04](04-Documents-and-Printing.md) section 2 | Client | V1 | Open |
| D-14 | Required fields, purposes, sectors, ID types, receipt values, default remarks and "addressed to" wording per document. The workbook has different purpose lists per sheet (`BRGY CLEARANCE` vs `CLEARANCE POSTAL`); the app uses one shared list. Start: `BRGY CLEARANCE` as provisional | Client | V1 | Open |
| D-15 | Residency certification: approved wording, editable text, residency duration entered or calculated | Client | Test | Open |
| D-16 | First-Time Jobseekers: which parts to generate (all three always print today), data source, who witnesses; never auto-approve eligibility | Client | Test | Open |
| D-17 | Print specs: paper and card sizes, orientation, margins, scaling, printer models, photo size, field coordinates, same settings on every workstation. Overlay printing exists for seven templates with a calibration dialog; positions are estimates and **nothing is verified on a real printer**. Needed: blank forms, printer details, ID card stock | Client / Team | Test | Open |
| D-18 | **Barangay ID rules:** 1-year vs 6-month validity, proof of voter registration, the separate 2019+ newer-resident list with registered/unregistered remarks, expiry reminders. **Photos:** taken with a camera at the counter (client, Nov 3); background removal runs on the same computer (MediaPipe, about 12 MB, no internet); Upload photo exists as an alternative. Resident photos are never uploaded externally. Still open: photo size and cut-out quality with the real camera and real faces. Numbering moved to D-43, layout to D-44 | Client | Test | Open |
| D-19 | Masterlist import: field mapping, which fields are truly needed (data minimisation), duplicate and outdated record handling, validation, who may import. Import is built end to end; only these answers are open | Client | Test | Open |
| D-20 | Family, beneficiary and marginalized-sector details: actual fields and categories; tab on the profile or a separate screen (start: tab) | Client | V1 | Open |
| D-21 | Dashboard and reports: expiry thresholds; which reports are needed (Management Reports are not in the brief; start: keep only the brief's dashboard) | Client | V1 | Open |
| D-22 | Where the purposes list is maintained: Issuance settings, administrators and staff edit, all read (patch 144). D-14 still decides the shared-list question | Owner / Team | V1 | **Closed** |
| D-23 | Officials module (not in the brief): needed? Signatures stay manual; the list feeds signatories and witnesses. Start: cut unless the client asks | Client | V1 | Open |
| D-24 | Audit and activity log: which actions, who reviews, retention (not in the brief). Built: issuance, corrections, imports, account changes, security events, sign-ins and failed sign-ins; denied permission attempts are not recorded | Client / Team | Data | Open |
| D-26 | Deletion vs archive, corrections, retention periods. Start: archive instead of delete; corrections need a reason | Client | Data | Open |
| D-27 | Public `/welcome` page is out of scope; now only redirects to `/login` | Team | V1 | **Closed** |
| D-28 | Look and feel: the brief says Arial; the app defines no font; palette (navy `#0C2F52`, white, light grey) is "suggested". Confirm colours, font, print styling, logo rules | Client | V1 | Open |
| D-29 | Mobile: responsive, desktop-first, not prioritised | Team | V1 | **Closed** (Nov 1) |
| D-43 | Barangay ID numbering: the current series and the rule for the next number. An optional automatic series exists (off by default) | Client | Test | Open |
| D-44 | Approved ID card layout (photo placement, scaling, card size). No layout file exists, so Barangay ID has no print template. Start: a physical card and the Publisher layout | Client | Test | Open |
| D-45 | "Print" on an ID row: reprint an existing ID, or start a new issuance as now? Keep the latter until D-44 is settled | Client / Team | Test | Open |
| D-46 | Real barangay contact e-mail and phone: placeholders were removed and nothing is shown until the barangay gives official ones (no example addresses in placeholders). The slogan in `frontend/src/config/barangay-profile.ts` still has a TODO to confirm. **Do not decide it** | Client | V1 | Open |
| D-47 | Client-approved dark/light palette: dark mode got a `brand` token and a lighter primary for contrast (Nov 2026), not from a client brief, and has not been checked in a real browser in both modes. Related to D-28 | Client | Test | Open |
| D-48 | Resident type values: `resident_type` has no documented allowed values. A new `residency_type` (regular, new, renting) now drives ID validity and the old free-text column is hidden (patch 61). Open: whether the office wants old values converted | Client | Test | Open |
| D-49 | **Deceased residents.** Built: administrators record, correct and void a death (staff can view); no password or confirm step; no cause of death (left out on purpose); earlier documents may still be reprinted; nothing happens to a franchise held by the deceased. Unknown: who may record, whether someone confirms, accepted proof, extra fields (place, informant, certificate number, burial date), reports, documents about the deceased (burial assistance, heirs, social pension). Start: ask for one photo (names covered) of a logbook or RBI page showing a death entry and a sample of any document issued after a death | Client | Data | Open |

## D. Deployment, backup and operations

| ID | Question and current state | Who | By | Status |
|---|---|---|---|---|
| D-30 | Handover and ownership: what code, deployment files, docs, support and usage rights go to the client (the repository is MIT). Record the arrangement in writing | Client / Instr. | Test | Open |
| D-31 | Host computer: which PC, OS (docs assume Windows 10/11), specs, owner, night-duty staff (host must be on), use as a clerk workstation | Client | Test | Open |
| D-32 | LAN: one network? router that can reserve the host's IP, firewall rules, printer sharing, who administers it | Client | Test | Open |
| D-33 | HTTPS vs HTTP on the LAN and protection of data at rest including backups. Owner chose HTTPS by default (patch 220, decision 101); close after the second-laptop check and the client's confirmation | Team / Client | Data | Decided; to be verified |
| D-34 | Startup: Docker Desktop at Windows **sign-in** (decided Nov 1); the manual says someone must sign in first; no promise before sign-in until a real reboot test passes; licence check for the client's use still owed | Team | Test | Decided; verification pending |
| D-35 | **Backup:** the brief requires scheduled and manual backups to an external drive. Built: manual backups in the app, a scheduled task, encryption; backup scripts ran on Windows Nov 15–16 and the first unattended run is unreported; restore has **not** been run on a Windows host. Decide frequency, drive custody, retention, who restores, and complete a recorded restore test. Start: daily plus manual before big changes, drive kept by a named person | Client / Team | Test | Open |
| D-36 | Maintenance after turnover: who restarts, updates, supports and handles incidents. Start: one client contact and one student maintainer | Client | Test | Open |
| D-37 | `/docs` API page needs CDN assets and need not work offline | Team | Final | **Closed** (Nov 1) |
| D-38 | Data Privacy Act procedures (purpose, access, retention, correction, disclosure, incident handling, notice or consent wording); the app's Terms and Privacy text is a draft pending barangay review | Client | Data | Open |
| D-40 | Real-data gate: which approvals (client and instructor) and passing checks must exist before real data is entered; see [05](05-Roles-Security-and-Privacy.md) Part D | Client / Instr. | Data | Open |
| D-41 | Testing participants: Instrument B needs about [10] respondents including the client. Working roster set Nov 25, 2026 (decision 106: 10 respondents, in [Testing-Instruments.md](Testing-Instruments.md)); client names, dates and staff-training attendees pending | Client / Team | Test | Open |
| D-42 | Certificate of Utilization: name and position of the client's head who signs, letterhead, turnover date | Client | Test | Open |

---

## Still missing from the documentation

- **Wireframes, full-colour mockups, mobile mockups and client feedback** (D-06).
- **Interview notes and attendance sheets** for the report appendices (kept in the group's separate interview document).
- **The 12 Instrument B statements** (D-07).
- **User manual:** blocked until the system is deployable; outline in [01](01-Project-and-Scope.md) and [06](06-Architecture-and-Deployment.md).

Owner design and scope decisions that answer no numbered question here (PhilHealth removed, purpose note and "c/o" removed, IDs merged into Records Management, dark-mode brand token, database design gaps on photos, ID history, health-condition access, time zones, derived values, account deletion and the audit table) are recorded in [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md) and [09-Issuance-Form-Data-Map.md](09-Issuance-Form-Data-Map.md); they narrow D-24, D-26 and D-39 and open D-43 to D-48.
