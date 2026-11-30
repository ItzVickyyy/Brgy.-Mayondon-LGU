# Testing Instruments

Working files for the two instruments the Final Project Guide requires in Week 16 (testing and technology transfer; D-07): **Instrument A**, the Test Case Form filled in by the group, and **Instrument B**, the User Evaluation Survey filled in by the client and real users. Scope and grading context: [01](01-Project-and-Scope.md) section 8; open items in [08](08-Open-Decisions.md) (D-07, D-41).

**Rules**
- Use **fictional data only**. Never put real resident data, passwords, tokens, two-factor codes, recovery answers or backup keys in a test case, result or screenshot.
- Leave **Actual result** and **Pass/Fail** blank until the test is really run; never pre-fill. A test that was not run is not a pass.
- Fix every failed test, retest, and record both results; keep failed attempts as history. Record each defect wherever the team tracks them (the repository's bug log was removed Nov 1, 2026) and reference it in Remarks.
- The starter cases come from the Guide plus the safeguards the project added; the Guide is the authority, so correct these files if they differ.
- Host, backup, restore, network and reboot checks have their own step-by-step sheet, [11-Host-Checks.md](11-Host-Checks.md); copy each result into Instrument A.
- Automated tests (backend `pytest`, frontend checks, CI) show that the code still behaves as written. They do **not** replace Instrument A, which is a hand test of the running system by a person.

---

## Instrument A — Test Case Form

Filled in by the group. Columns follow the Guide: test no., feature/module, test steps, expected result, actual result, pass/fail, remarks.

**Status:** starter cases only. **No test has been run.** Steps and expected results are drafts to adapt to the screens as they now exist and to the client-approved fields. Fictional data only.

Environment for each run (fill in when testing): date/time (Asia/Manila) · tester · branch and commit · host and browser · internet connected or not · seeded fictional data or a clean database.

Roles used below: **Admin** is the System Administrator; **Staff** is a staff account. Whether the Admin/Staff split is approved is still open (D-10, D-25), so the expected results for Staff may change.

### A. Starter cases from the Guide

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| A-01 | Login | Enter a correct email and password | Signed in; dashboard opens | | | |
| A-02 | Login | Enter a correct email and a wrong password | Generic error; not signed in; no hint whether the account exists | | | |
| A-03 | Resident record: add | Fill all required fields with valid fictional data, save | Record saved and appears in search | | | Required fields pending D-14, D-19 |
| A-04 | Resident record: add | Leave a required field empty, save | Save blocked; clear message on the missing field | | | |
| A-05 | Search | Search for an existing fictional resident | Matching record found | | | Search fields pending client confirmation |
| A-06 | Search | Search for a name that does not exist | Clear "no results" state; no error | | | |
| A-07 | Resident record: edit | Change a field, save | Change saved and shown on reopening | | | |
| A-08 | Delete / archive | Archive a record | Confirmation asked first; record archived, not permanently deleted | | | Archive-not-delete proposed (D-26) |
| A-09 | Document issuance and printing | Issue a document for one resident, then print it | Issuance saved with its own history entry; printout lines up with the form | | | Print positions are estimates until calibrated on the real printer (D-17) |
| A-10 | Responsiveness | Open main pages on a phone-width screen (375 px) | Pages usable; tables scroll or collapse | | | Desktop-first (D-29) |
| A-11 | Logout | Log out, then open a protected page by URL or Back button | Redirected to login; protected data not shown | | | |

### B. Additions required by the project's own safeguards

These come from [05-Roles-Security-and-Privacy.md](05-Roles-Security-and-Privacy.md) and [01-Project-and-Scope.md](01-Project-and-Scope.md).

#### B1. Authentication and accounts

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-01 | Authentication | Call a protected API endpoint with no token | Rejected (401); no data returned | | | |
| B-02 | Authentication | Repeat failed logins past the lockout limit | Account locks; matches the documented limit; the person sees a notice in the bell | | | |
| B-03 | Authentication | Sign in with the default or a weak password when changing a password | Default password refused; weak password refused with a clear message | | | |
| B-04 | Two-factor sign-in | Turn on two-factor for a test account, sign out, sign in with a valid code, then with a wrong code | Valid code signs in; wrong code is refused; repeated wrong codes lock the account | | | Never write a real code or secret in this sheet |
| B-05 | Password recovery | Use "recover password" with the 3 security answers for a test account | New password accepted; one generic refusal when any answer is wrong; unknown e-mail gets the same kind of screen | | | Two-factor is still asked afterward |
| B-06 | Sessions | Change a password, then use the old session or reset link | Old session and reset links stop working | | | |

#### B2. Authorization

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-07 | Authorization | As Staff, call an admin-only API endpoint directly (not through the UI) | Rejected (403) | | | Role model: D-10, D-39 |
| B-08 | Authorization | As Staff, try to change a protected field (role, active status) of any account | Change rejected | | | |
| B-09 | Authorization | As Staff, open the Backup and Restore, Activity Log and account-management pages by URL | Not available to Staff; nothing leaks in the page or the API reply | | | Per the access matrix in docs/05 |
| B-10 | Notification bell | As Staff, open the bell after an admin changes that account | Staff sees only notices about their own account; no backups, imports or other people's accounts | | | |

#### B3. Data handling and issuance

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-11 | Input validation | Send oversized, empty and unexpected values to a create/update endpoint or form | Rejected with a safe error; no stack trace or SQL shown | | | |
| B-12 | Document issuance | Issue several documents for the same resident | Each is a separate record; none overwrites another | | | GOAL-02 |
| B-13 | Document issuance | Correct an issued document | A reason is required; the original is preserved; the correction is recorded | | | Correction rules pending (D-26) |
| B-14 | Document issuance | Switch resident or document type in the middle of a draft issuance | The draft does not carry over the other resident's details | | | Draft-switch behaviour |
| B-15 | Masterlist import | Preview-and-validate a fictional import file with one valid row, one duplicate and one invalid row | Preview flags the duplicate and the invalid row; nothing is saved until confirmed | | | Who may import is pending (D-19, D-25) |
| B-16 | Export | Export a record list (if the feature exists) | Only permitted roles can export; no unnecessary personal data | | | Whether export exists is pending (D-25) |
| B-17 | ID photo upload | Upload a valid image, then a disallowed file type and an oversized file | Valid image accepted; others rejected; nothing is executed | | | |
| B-18 | Activity Log | Perform a sign-in, a record change and an issuance, then open the Activity Log as Admin | Each action appears with who and when; no passwords, codes or recovery answers are shown; rows cannot be edited or deleted | | | |

#### B4. Backup, offline use and restart

These need the real host. Step-by-step instructions and the result sheet are in [11-Host-Checks.md](11-Host-Checks.md); copy each outcome here.

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-19 | Backup | Press **Back up now** with synthetic data | A verified, timestamped dump (encrypted when the public key is present) appears in `backups\` | | | docs/11 section A; run on Windows hosts Nov 15–16, 2026 |
| B-20 | Scheduled backup | Register the task, start it by hand, then leave it two days | `last-run.json` shows `ok: true`; one new scheduled backup per day; no more than the kept number of copies | | | The first unattended daily run has not been reported yet |
| B-21 | Restore | Restore a dump onto a clean database with `restore-db.ps1` | Login, sample records and a document issuance all work afterwards | | | `restore-db.ps1` not yet run on a Windows host; recorded restore test required before turnover |
| B-22 | Offline use | Disconnect the internet, use the system from a second office PC over the LAN | Normal workflow works with no internet | | | Needs the real LAN (D-31, D-32) |
| B-23 | Host restart | Reboot the host, sign in, wait for readiness | App and data come back with no data loss | | | Tests the D-34 plan |

### C. Retest log

| Test no. | Failed on | Defect reference | Fixed in commit | Retest date | Retest result |
|---|---|---|---|---|---|
| | | | | | |

---

## Instrument B — User Evaluation Survey

Answered by the client and real users after they try the system (Week 16). At least **[10]** respondents including the client; the number is unconfirmed (D-03), and who takes part is open (D-41).

**Status:** respondents planned (see Participants; working plan of Nov 25, 2026, decision 106). **The 12 statements are still not in this repository and have not been written.** Copy them word for word from the Final Project Guide. Do not invent or paraphrase them.

### Scale

| Score | Meaning |
|---|---|
| 5 | Strongly Agree |
| 4 | Agree |
| 3 | Neutral |
| 2 | Disagree |
| 1 | Strongly Disagree |

### Participants

Working plan (decision 106, D-41). The client's names and the dates are still to be confirmed; the plan is not a client approval.

| Respondent | Who |
|---|---|
| R1 | The client (the barangay head who signs the Certificate of Utilization) |
| R2 | The administrative assistant |
| R3–R8 | The six clerical staff, including the night-duty staff member |
| R9–R10 | Two more barangay personnel the client names who would use or oversee the system |

- **10 respondents**, the Guide's bracketed minimum (D-03). Fewer only with the instructor's agreement.
- **The group never answers.** Its members built the system.
- **When:** Week 16, after the training session, on the day of the try-out or the next day.
- **How:** each person first uses the system with **fictional data** on the test computer (sign in, find a resident, issue and print a document, open a report, sign out), then fills in their own sheet alone, without discussing the answers. The group only helps if the person is stuck, and notes it.
- Record the role and the date, never the person's name unless the barangay agrees (codes below).

### Statements

12 statements in five categories. Fill the text column from the Guide.

| No. | Category | Statement (copy from the Guide) |
|---|---|---|
| 1–? | Functionality | |
| ?–? | Usability | |
| ?–? | Design | |
| ?–? | Performance and Reliability | |
| ?–? | Security | |

The Guide decides how many statements fall in each category. Update the first column once it is copied.

### Response sheet (one row per respondent)

| Respondent | Role (e.g. clerk, admin assistant, barangay head) | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 | S11 | S12 | Date |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| R1 | client (barangay head) | | | | | | | | | | | | | |
| R2 | administrative assistant | | | | | | | | | | | | | |
| R3 | clerical staff | | | | | | | | | | | | | |
| R4 | clerical staff | | | | | | | | | | | | | |
| R5 | clerical staff | | | | | | | | | | | | | |
| R6 | clerical staff | | | | | | | | | | | | | |
| R7 | clerical staff | | | | | | | | | | | | | |
| R8 | clerical staff | | | | | | | | | | | | | |
| R9 | other personnel | | | | | | | | | | | | | |
| R10 | other personnel | | | | | | | | | | | | | |

Keep respondent names out of the repository if the barangay prefers; use codes.

### Scoring

Compute the mean per statement and per category. Interpret with:

| Mean | Interpretation |
|---|---|
| 4.21 – 5.00 | Strongly Agree / Excellent |
| 3.41 – 4.20 | Agree / Very Good |
| 2.61 – 3.40 | Neutral / Good |
| 1.81 – 2.60 | Disagree / Fair |
| 1.00 – 1.80 | Strongly Disagree / Poor |

Present the results in a table in the final report and explain what they mean. Do not fill in results before real respondents have answered.
