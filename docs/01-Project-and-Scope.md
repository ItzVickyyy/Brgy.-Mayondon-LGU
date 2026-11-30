# 01 · Project and Scope

What the project is, who the client is, what is in and out of scope, and what the course requires. Undecided items carry a `(D-xx)` tag and are tracked in [08-Open-Decisions.md](08-Open-Decisions.md).

**Precedence if documents conflict:** the instructor's *Final Project Guide* → the signed Creative Brief (client scope) → these documents. Fix the lower-ranked one.

**Status labels:** *Proposed* (idea, not approved) · *Confirmed* (client said so; record who and when) · *Approved* (in the signed brief or a client-reviewed document) · *Deferred* · *Rejected* (record why) · *Pending verification* (built or planned, not yet tested where it will run). A template page, mockup, AI suggestion or developer assumption is never a client requirement.

---

## 1. Project at a glance

| | |
|---|---|
| System | **Barangay Mayondon Records and Document Issuance System** |
| Client | Barangay Mayondon LGU, Los Baños, Laguna (assigned by Prof. Camba) |
| Contacts | Ma'am Margarita R. Rivera (Admin Assistant), Sir Kelly Renz G. Villegas (Barangay Clerk) |
| Users | Six clerical staff (about 30–60 years old, mixed computer skills, one on night duty). Residents are the subjects of records, not users: **no public access was requested** |
| Scope source | Client interviews on Oct 19–20, 2026, written up in the Creative Brief (signed by the professor; client sign-off not recorded, D-02) |
| School | Laguna State Polytechnic University – Los Baños · BSIT, Major in WMAD, Section 3A. One project replaces the final projects of four subjects (see section 8) |
| Team | Vic John O. Salen Jr. (leader, full stack) · Justin Adrian P. Reboton (backend, technical writer) · Jean Mervin G. Fajardo (full stack) |

**Project rules:** build a few modules that fully work; never invent client facts, ask the client; resident data is sensitive (Data Privacy Act of 2012): least-privilege access, no real data or secrets in git, no real data in demos.

## 2. The problem

Staff keep resident records, ID details and document requests in Google Sheets, Excel and document templates. Reusing templates means retyping data and makes past issuances hard to find; staff reported spreadsheet errors, saving problems and missing files.

For clearances staff type details into an Excel workbook (one worksheet per form) that prints **only the typed details onto a blank pre-printed form** (official header, labels, signature area and dry-seal space already on the paper). The system must keep this workflow, with print positions calibrated so text lines up. Barangay IDs are prepared in Excel and Publisher with manual size adjustments.

The office has slow internet, prefers an offline system, has **no dedicated server**, and its computers share a local network.

## 3. Objectives and success criteria

1. Keep resident records in one structured system.
2. Let staff search and retrieve resident and Barangay ID records.
3. Keep a separate history of requests and issuances (with issue and expiry dates), never overwriting earlier ones.
4. Cut repeated typing; make preparing and printing documents and IDs easier.
5. Provide a local backup and recovery procedure.

| ID | Criterion | Proposed check | Status |
|---|---|---|---|
| GOAL-01 | Centralize records | Create, edit, search and retrieve sample residents | In brief |
| GOAL-02 | Keep history | Issue several documents to one resident without overwriting | In brief |
| GOAL-03 | Less retyping | Fill approved layouts from stored data and verify the print | In brief |
| GOAL-04 | Works offline | Run the workflow with internet off on the agreed LAN | Not validated |
| GOAL-05 | Backup and recovery | Back up and restore synthetic data | Procedure open (D-35) |

These checks are proposals; confirm them with the client before using them as acceptance criteria.

## 4. Scope

**Included:** staff login (six accounts; the brief says all full access, D-10) · dashboard of issued documents and clearances/IDs nearing expiry · resident records, search and masterlist import · family, beneficiary and marginalized-sector details where the workflow needs them · resident and Barangay ID numbers (one year validity; **six months** for new or renting residents until voter registration is proven; D-18) · document requests with an editable purposes list · issuance history · auto-filled printing of documents and IDs, including ID photo · local backup and restore.

**Excluded:** public resident accounts, announcements, website content, online applications or payments · blotter, incident and tanod records · building and business clearances handled by the municipality · documents of other agencies (BIR, PhilHealth); the barangay's own Certificate of Indigency **is** in scope · creating or imitating signatures or dry seals (stay manual) · cloud hosting, sync or any internet-dependent service · buying hardware, network equipment or internet · integration with, replacement of, or compliance claims about LGUSS-BIMS.

Confirm any change to this list with the client before coding.

**Proposed additions (not approved by the client):** Staff vs System Administrator roles (D-10) · Officials management (D-23) · Activity Log (D-24) · Management Reports (D-21) · document types beyond the brief: Damayan, Residency, First-Time Jobseekers (D-13). Self-registration was removed: only an administrator creates accounts (D-11, Nov 7, 2026).

**LGUSS-BIMS (client update, Oct 27, 2026):** the barangay contact said it is an old system no longer used. Record this as the contact's statement only. This system is separate; never call it a replacement for, certified against, or integrated with LGUSS-BIMS, and no data exchange with it is in scope.

## 5. Platform and look

- **Preferred:** fully offline on the office LAN. One designated office computer runs the application and local PostgreSQL; other computers use a browser. The host must stay on during service hours (D-31). Backups go to an external drive. Technical details: [06-Architecture-and-Deployment.md](06-Architecture-and-Deployment.md).
- **Unconfirmed:** internet reliability, actual devices and printers, concurrent use, LAN/Wi-Fi restrictions, who maintains it after turnover (D-36).
- **Look and feel:** simple, formal, modern, quick to navigate; navy blue, white and light gray from the barangay logo (confirm); official logo supplied by the client; clean sans-serif; readable for senior users. Details: [03-Design-and-UI.md](03-Design-and-UI.md) (D-28).

## 6. Requirements

| ID | Functional requirement | Open item |
|---|---|---|
| FR-001 | Staff login; only administrator-created accounts, no public sign-up | Role model (D-10) |
| FR-002 | Dashboard: issuance counts, clearances/IDs nearing expiry | |
| FR-003 | Resident records: add, edit, search, import approved masterlist fields | Field mapping (D-19) |
| FR-004 | Family and sector details, only where the workflow needs them | Fields (D-20) |
| FR-005 | ID records: existing numbers and agreed validity rules, nothing invented | Exceptions (D-18) |
| FR-006 | Each request or issuance is a separate transaction | |
| FR-007 | Print approved formats from stored data, keeping the approved layout | Final list and layout (D-13, D-17) |
| FR-008 | Barangay ID preparation with photo input | Photo workflow (D-18) |
| FR-009 | Local backup and a tested restore | Frequency and custody (D-35) |

| ID | Non-functional requirement | How to verify |
|---|---|---|
| NFR-001 | Usability: simple navigation, readable text, clear labels | Client walkthrough; Instrument B |
| NFR-002 | Performance practical for daily use | Representative synthetic data; agree response times |
| NFR-003 | Security: staff-only features, unauthorized access blocked | Login and permission tests at UI and API level |
| NFR-004 | Privacy: minimal data, restricted access, agreed retention | Client review of fields, permissions, backups |
| NFR-005 | Recovery: backups restorable | Documented restore test |
| NFR-006 | Runs on existing office computers, browsers, printers | Verify real devices with the client |
| NFR-007 | Normal use needs no internet | Disconnect and test on the LAN |
| NFR-008 | Maintainable: operating instructions, user manual, backup/restore docs | Review at technology transfer |

## 7. Client-supplied materials

Reported received: hard copies of Barangay Clearance, Franchise Clearance, Certificate of Indigency and the electrical/water connection clearance, and the clearance-issuing Excel sheet (Oct 19) · logo and Barangay ID layout, ID Number Masterlist, ID System-Mayondon, marginalized-sector sheets, Residency and First-Time Jobseeker documents (Oct 20). Other samples: to be confirmed.

Treat all resident and ID data as confidential. The barangay's Word forms are kept **offline, outside any clone**; never commit them or real resident data.

## 8. Course requirements

**Subjects:** ITST301 Principles of Web Design (Prof. Merardo Arenas Camba, Jr.; requirements, brief, UI/UX; wrote the *Final Project Guide*) · Integrative Programming (Mike Philip Ramos; back end, database, integration) · Client-Server Technologies (Alejandro V. Matute Jr.; deployment, data exchange) · Networking 2 (Mike Philip Ramos; network and security at the client site). Requirements of the last three are not confirmed (D-04).

**Schedule (2026).** Where it conflicts with the brief's timeline, the Guide wins (D-05).

| Week | Dates | Milestone | Submit or show |
|---|---|---|---|
| 13 | Oct 19, 22 | Interview and Creative Brief | Approved request letter, interview notes, brief |
| 14 | Oct 26, 29 | Initial design | Sitemap, wireframes, mockups |
| 15 | Nov 2, 5 | Version 1 | Working demo |
| 16 | Nov 9, 12 | Testing and technology transfer | Instruments A and B, user manual, signed Certificate of Utilization |
| 17 | Nov 16, 19 | Presentation | Live demo and slides (about [15] min plus Q&A) |
| 18 | Nov 23, 26 | Final report | Hard and soft copy, Peer Evaluation Sheet |

Bracketed values `[ ]` in this section are unconfirmed (D-03).

**Week 14 design deliverables** (sitemap, wireframes, at least [5] full-colour mockups, one-page style guide, [2] mobile mockups, client feedback): everything except the sitemap and style guide was **not produced as a separate deliverable**; the design was coded directly as a prototype (D-06). Whether the instructor accepts this is unconfirmed; follow-up steps are in [08-Open-Decisions.md](08-Open-Decisions.md).

**Testing (Week 16):** Instrument A (test case form, filled by the group) and Instrument B (user survey, at least [10] respondents; D-41). Working files and rules: [Testing-Instruments.md](Testing-Instruments.md). Survey means are read as 4.21–5.00 Strongly Agree/Excellent · 3.41–4.20 Agree/Very Good · 2.61–3.40 Neutral/Good · 1.81–2.60 Disagree/Fair · 1.00–1.80 Strongly Disagree/Poor.

**Technology transfer:** install at the client site, let real users try it, train them, hand over the user manual (printed and soft copy, screenshots with fictional data, numbered steps, one screenshot per instruction) and logins, photograph it, and have the client sign the **Certificate of Utilization** (system title, the three students' names, installed/tested/turned over date and purpose, the four subjects, date and address, signature, name and position of the client's head; D-42). Daily-operation content for the manual is outlined in [06-Architecture-and-Deployment.md](06-Architecture-and-Deployment.md); Docker commands belong only in an administrator troubleshooting section.

**Final report (Week 18):** title page, contents, approved request letter, signed brief, initial design with client feedback, system overview, test instruments and results, user manual, signed Certificate, narrative reports (interview, testing, technology transfer: 1–2 pages each with at least [4] captioned photos), appendices. Format [A4 / short bond], Arial or Times 12, 1.5 spacing, 1-inch margins, printed and bound plus soft copy (PDF, source code, database) via [Google Drive].

**Grading (ITST301, suggested):** brief and initial design [20%] · web system [30%] · testing and transfer [15%] · presentation [15%] · report [10%] · peer evaluation [10%]. The leader rates each member 1–10 on the Peer Evaluation Sheet, confidential.

## 9. Where things stand

Done: group and client; interviews; signed brief; sample forms and data received; Docker self-hosting path and LAN guide; authentication, roles, lockout and security controls; the application with real database, issuance, printing, backups and updates (`master`, release branch `Production`); Version 1 demo.

Open: Week 14 design deliverables (D-06) · offline LAN setup tested at the client site and approved · print layouts calibrated on the real forms and approved · testing and technology transfer · presentation and final report. The running list of unverified items is in the handover file, not here.

## 10. Decisions already made (project level)

| Date | Decision |
|---|---|
| 2026-10-15/18 | Start from the Full Stack FastAPI Template, tailored |
| 2026-10-19/20 | Offline-first, local-network operation (client interviews) |
| 2026-10-25 | Docker Compose + local PostgreSQL replaces Vercel/Supabase |
| 2026-10-27 | Print only variable details onto pre-printed forms; never recreate the form |
| 2026-11-01 | Public `/welcome` dropped, entry goes to staff login (D-27); desktop-first, phone not prioritized (D-29); Docker Desktop starts at Windows sign-in, to be proven by a reboot test (D-34); `/docs` API page need not work offline (D-37) |
| 2026-11-01 | Design coded directly as the prototype; no wireframes or mockups exist (a fact, not an approval; D-06) |
| 2026-11-07 | No self-registration; offline password reset by a temporary password that must be changed (D-11, D-12). Owner design decisions, not client approvals |
| 2026-11-07 | `draft/admin-portal` merged into `master` (PR #9) |

Branching and release rules: [07-Developer-Guide.md](07-Developer-Guide.md). Decisions to never revert: [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md).

## 11. Approval

| Client representative | Group leader |
|---|---|
| Signature over printed name: ______________ | Signature over printed name: ______________ |
| Date: ______________ | Date: ______________ |

The Creative Brief was signed by the professor (final); keep the signed copy for the final report. Architecture and deployment are approved and verified separately from requirements.
