# 03 · Roles, Security and Privacy

Who may do what, which security controls exist, the checklist for a release, and the privacy safeguards for resident data. **This is a plan and a checklist, not proof the system is secure.** Record evidence for completed checks; passing automated tests means only that the tested checks passed. Open items carry a `(D-xx)` tag ([07-Decisions.md](07-Decisions.md)). Rules a code change must respect are in [05-Developer-Guide.md](05-Developer-Guide.md).

**Labels:** **Core** applies always · **When applicable** only if the feature is used · **Before deployment** verify on the real host and network first.

---

## Part A. Roles and access

The signed brief says **six staff accounts, all with full access**. The system instead has **Staff** and **System Administrator**, an intentional proposal the client has not approved (D-10; confirmed as a proposal Oct 28). There is no self-registration: only an administrator creates accounts (D-11, Nov 7, 2026).

- **Staff:** routine resident-record and issuance work; own activity.
- **System Administrator:** all of that plus accounts, access, configuration, reports, backup/restore and review.

**Implementation.** Each account has `role` = `admin` or `staff` (database constraint; UI label "System Administrator"). The legacy `is_superuser` flag always equals `role = admin` (the database enforces it; the API accepts either field and rejects a conflict). `backend/app/core/permissions.py` holds the role → permission matrix and routes enforce it with `require_permission`. The role is read from the database on every request, so a change or deactivation applies at once. No `status` column: `is_active` is enough to disable an account, `/users/signup` stays off (`USERS_OPEN_REGISTRATION=False`), and no approval endpoints exist.

**Access matrix** (still a proposal, D-10):

| Module / action | Staff | System Administrator |
|---|---|---|
| Dashboard | Operational cards, own recent activity | Same plus system-wide activity |
| Residents: search, view, add, edit | Yes | Yes |
| Residents: archive; Import Masterlist | No | Yes |
| Record a death (`records.death_record`; 397, decision 148) | Yes | Yes |
| Correct, void a death (`records.deceased`; D-49) | View only | Yes |
| Grant or end the Developers Privilege (`records.privilege`; 390, D-146); staff see only that a resident has it, never the note | No | Yes |
| Issuance: create, review, print, correct with reason | Yes | Yes |
| Issuance: void, archive, restore (hide, never delete; reason required; a void also archives; one or several rows at once except Restore; 385, 398, D-143, D-149) | Yes | Yes |
| Update button in the bell, and reading the update status (`system.update`; 400, decision 151) | Yes | Yes |
| Barangay IDs: list, view; create/renew/print through Issuance | Yes | Yes |
| Barangay IDs: override validity, set up the number series, type a number by hand while the series is on (all `id.override`) | No | Yes |
| Assistance health condition | Single record only; masked in lists; each read audited | Same |
| Activity Log | Own | All users, with filters |
| Notification bell | Only notices about their own account (what an admin did to it; their own security events). Never backups, imports, configuration or other accounts | Whole catalog: accounts, security, backups, imports, configuration. Never residents or issuances |
| My Account, User Settings | Yes | Yes |
| Streets, Tricycle Associations, Valid ID and Sector lists (`LOOKUPS_MANAGE`, from Issuance settings) | Yes (since patch 244) | Yes |
| Officials, User Accounts, Management Reports, Backup and Restore | No (manual-backup permission to confirm) | Yes |

If "six accounts, full access" is kept, still review whether deletion, export, account administration and sensitive-data access should be restricted (D-25).

**Audit history.** The `audit_log` table is append-only (a database trigger rejects updates and deletes) and written in the same transaction as the change; the actor's e-mail is copied into the row so history survives account changes. Columns: [06](06-Database-Map.md). Never log passwords, tokens, reset links or unneeded resident data (D-24). Reading the Assistance health condition is itself audited.

**Account lifecycle.**
- The API refuses to demote, deactivate or delete the last active admin. The first administrator comes from `FIRST_SUPERUSER` in `.env`, an optional first staff from `FIRST_STAFF` and `FIRST_STAFF_PASSWORD` (both or neither; created only if missing). **Before real use, create a real admin and delete the seed account.**
- Individual accounts only, never shared. Disable access when staff leave; an account that issued a document **cannot be deleted** (API answers 409), deactivate it.
- No SMTP offline, so set-up and reset are local (D-12): the administrator creates the account or resets it to the default password `ChangeThisPassword`, in person; the default stops working at first sign-in. A temporary password sets a forced-change flag: every page and API operation except reading the own account and changing the password is refused until it is changed. That first change does not ask for the temporary password again, needs 8 characters or more, and then signs the user in (decision 137). The events `user.temp_password_set` and `user.password_change` never contain the password.
- Who holds the administrator role in the office is for the client to name.

---

## Part B. Controls that exist

Implementation, not production approval. Always check CI for the **exact commit** you rely on.

**Passwords and recovery**
- Argon2 hashes (bcrypt supported); JWT bearer tokens; password changes clear lockout state. Reset and access tokens are bound to the current password hash, so a change or reset invalidates earlier links and tokens. Recovery takes the e-mail in a JSON body, never the URL; admin-created account e-mails carry a time-limited setup link, not a password.
- Recovery attempts are counted per normalized e-mail and client IP with keyed HMAC bucket ids (raw e-mails and IPs are not stored); the endpoint answers generically for unknown, throttled and eligible accounts. Expired buckets are cleaned during recovery requests.
- **Recovery by security questions (patch 69; works offline).** Each person picks 3 different questions from a fixed list of 10 (`q01`–`q10`) and types 3 answers (from the bell reminder or Edit Account; saving needs the current password). Answers are normalised (accents, case, punctuation, extra spaces ignored; at least 2 characters; all different) and stored only as Argon2 hashes in `security_answers`. On `/recover-password` the person gives the e-mail and answers all 3; one generic refusal is given, so nobody learns which was wrong. Unknown, inactive or not-set e-mails get 3 stable decoy questions. After 5 failures in the window recovery locks for 30 minutes (HTTP 429), plus a per-network limit (`RECOVERY_QUESTIONS_*`). Success goes through the normal user update (old sessions and links die; the default password is refused). An administrator can clear a staff member's questions in Edit User, not their own. Two-factor is still asked after a recovery. Audit: `auth.recovery_questions_set`, `auth.recovery_failed` (known accounts only), `auth.recovery_success`, `auth.recovery_reset_by_admin`.

**Two-factor sign-in (patch 70; optional, offline)**
- Turn on in My Account > Edit Account: password, then a QR code drawn in the browser, the key in text and the server's clock (a phone off by about a minute gives wrong codes); it turns on only after a correct code, then shows ten one-time recovery codes once. The secret is encrypted with its own `MFA_ENCRYPTION_KEY` (not `SECRET_KEY`), recovery codes stored as hashes only. A password alone returns a 5-minute single-purpose token that every other route refuses. Codes and recovery codes work once; wrong codes count toward the same lock-out. Turning it off or renewing codes needs the password and a valid code. An administrator can turn off a **staff** member's (lost phone); an administrator's own can only be reset on the server with `python -m app.account_recovery_cli` ([08](08-Host-Checks-and-Testing.md) item 9).
- **Asked to use it (patch 77).** A bell reminder (no "Not now") asks every administrator and every staff member until it is on (patch 402; red for an administrator and for a staff member an administrator marked in Edit User, amber for other staff); it never blocks sign-in. While marked, a person cannot turn it off (`POST /users/me/mfa/disable` answers 409). Marking is refused while the server has no `MFA_ENCRYPTION_KEY`; an admin reset or the server command does not clear the mark.
- Audit: `auth.mfa_enabled`, `_disabled`, `_failed`, `_recovery_code_used`, `_codes_renewed`, `_reset_by_admin`, `_required_set`, `_required_cleared`.

**Sessions and browser**
- **Sign-in limits (patch 211):** an account locks for 15 minutes after 5 wrong passwords (`LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_LOCKOUT_MINUTES`); each computer is limited to 20 wrong sign-ins per 15 minutes whether the account exists or not (`LOGIN_MAX_FAILED_ATTEMPTS_PER_IP`, `core/login_throttle.py`, 429). Behind Docker Desktop's network translation every office computer may look like one address, so one person can pause sign-in for everyone for 15 minutes.
- **Real sign-out (patch 211):** tokens carry a `jti`; `POST /login/logout` stores it in `revokedtoken` until expiry. Older tokens simply expire (8 hours). Idle sign-out and the button both call it.
- **Remember my password for today (patch 405, decision 155):** optional box on `/login`; password kept encrypted in the browser until the end of the calendar day, then deleted when the page opens. Sign-in limits, lockout, two-factor and the 30-minute idle sign-out still apply. Not for a shared Windows account.
- **Browser protection (patch 211):** Content-Security-Policy (scripts only from the program plus the hash of the one inline theme script); `/docs` and `/api/v1/openapi.json` exist only when `FASTAPI_ENV=development`; CSV cells starting with `=`, `+`, `-` or `@` get a leading apostrophe.

**Data at rest**
- **Encryption key (patches 213–217; decisions 94–98).** With `DATA_ENCRYPTION_KEY` in `.env`, the assistance `health_condition` and resident photos (`resident_photos.content`) are stored as `enc1:` + AES-GCM ciphertext (`core/field_crypto.py`; `EncryptedText` and `EncryptedBytes`), transparent to the API (masked in lists, readable only on the audited single read). At every start, values saved earlier as plain text or bytes are encrypted (one transaction, each value test-decrypted first). Without the key values stay plain and start-up logs a warning. **Losing or changing the key makes health conditions (`[cannot be read]`) and photos (409) unreadable**, so keep a copy of `.env` on the USB drive. Replace the key with `rotate_secrets_cli --parts data-key` (re-encrypts both together; decision 96). Names, addresses and birthdates stay plain because the program searches and sorts on them; BitLocker and encrypted backups protect them.
- The PostgreSQL port is never published to the LAN; backups are encrypted ([04](04-Architecture-and-Deployment.md)).

**Bell reminders (each written once, from the audit log)**
- The bell reads `GET /api/v1/notifications/` (last 30 days, newest 50). A notice carries action, who, whom (accounts only) and time, never the audit `reason` or `details`, file names, record ids, resident names or issuance data; the temporary password is hidden. Read state is per person in the database (`notification_state`, `notification_reads`). Opening the bell writes no audit row; there is no "Clear all". `auth.account_locked` is written once when a sign-in or wrong code locks an account; `user.update` carries an `is_active` detail.
- Reminders: key missing (orange) or stored values unreadable with the key (red; counts only; decisions 95, 98); only one administrator exists (decision 99); newest successful backup 3 days old (orange) or 7 days or none (red; decision 100); plain HTTP ("This network is not protected"; "Remind me in 2 weeks" hides it for 14 days in that browser; HTTPS is the default for new installs since patch 220, `scripts/enable-https.ps1` switches an installed computer).

**Not verified in CI:** HTTPS, environment variables on the real host, proxy/IP behaviour, database permissions, backup restoration, client data-handling procedures.

---

## Part C. Security checklist

**Secrets and configuration**
- **Core** No secrets in source, bundles, screenshots, logs or docs; placeholders only. Scan git **history**; rotate any exposed secret (removing it from the latest commit is not enough). Never commit dumps, backups, `.env*` (except the two examples), certificates or keys.
- **Before deployment** Replace every default credential and signing key (`SECRET_KEY` ≥ 32 bytes, strong `POSTGRES_PASSWORD` and first-admin password); unsafe defaults must fail clearly; frontend build variables safe to expose; no dev routes, debugging or verbose errors.

**Authentication and authorization**
- **Core** Authenticate **on the server** for every protected operation (hiding a button is not access control); check permissions and record scope on every read, change, export or delete; allowlist fields each role may change; generic login errors; test throttling and lockout; test every role **including direct API calls**; logout and deactivation invalidate credentials.
- **When applicable** RBAC from client-approved roles; rate limits on reset and account creation; review bearer-token storage, expiry, revocation and XSS exposure.

**Database and data**
- **Core** ORM or parameterized queries only; server-side validation (type, length, allowed values, relationships); return only needed fields; integrity in backend logic and constraints; least-privilege database account; the database never reachable from the internet; data minimisation; Data Privacy Act of 2012; synthetic data for development, tests, screenshots and demos.
- **When applicable** Review imports, exports, reports and downloads for excess personal data.
- **Before deployment** TLS across untrusted networks; confirm how volumes and **backups** are protected at rest (D-33); back up, restrict backup access and **test a restore**.

**Input, browser, API**
- **Core** Framework-safe output (XSS); CORS limited to trusted origins (not a CSRF defence); no stack traces, SQL, secrets or paths in errors; security headers; request size, pagination and timeout limits.
- **When applicable** File uploads (the ID photo applies): restrict type, size and count, never trust filename or MIME alone, never execute uploads; validate redirects and external URLs.

**Application and operations**
- **Core** Update dependencies and base images through tested changes; least OS and database privilege; keep logs of authentication failures, permission denials, admin actions and errors, never secrets or unneeded personal data.
- **Before deployment** Use **only** `docker compose -f compose.yml` for the client install (plain `docker compose` loads `compose.override.yml`: Adminer, Mailpit, Playwright, PostgreSQL on all interfaces); Windows Firewall stays on with only the application ports on the Private profile; HTTP is unencrypted on the LAN, so decide whether HTTPS is required (D-33); decide who reviews logs, how incidents are reported and how credentials rotate; document and prove recovery after database loss or a failed deployment.

**Testing and release**
- *During development:* run backend, frontend and end-to-end tests; never disable a security check to get CI green; test allowed and denied requests, invalid and oversized input, attempts to change protected fields or reach another user's records; run dependency and secret scanners; extra review for changes to authentication, permissions, migrations, environment config, CORS, logging and deployment files.
- *Before a release or client deployment:* verify configuration, HTTPS, headers, CORS and exposed ports on the real environment from the user network; test each role, validation, injection resistance, throttling, recovery and token behaviour; resolve critical and high findings or record reason, mitigation, approver and plan; confirm backups, admin ownership, credential handover and incident contacts; get client approval of operating procedures. A passing CI run is not production readiness.

**Security review record (copy per release):** date and reviewers · commit or release and environment · checks done, not applicable and why · findings, severity, fixes · accepted risks, approver, review date · backup and recovery verification · decision (Not reviewed / Changes required / Approved for testing / Approved for deployment).

---

## Part D. Privacy safeguards

Requirements to implement and verify, **not claims that they exist**.

- Collect only what approved workflows need (D-19); confirm whether six accounts truly need full view, edit, delete, export and account administration (D-10, D-25).
- Enforce authorization in the backend; keep an accountability trail for important changes and issuances without logging unneeded personal data (D-24).
- Protect the host, LAN, database, printed documents, exports and backup media; agree physical-access rules and backup ownership; **test a restore before turnover** (D-35).
- Disable access when staff leave, keeping issuance history.
- **No real resident records or secrets** in source control, AI prompts, screenshots or issues.
- Confirm the client's access, retention, correction, disclosure and incident-handling procedures before real data is entered (D-38). Add security and recovery cases to Instrument A.
- Do **not** claim a Privacy Impact Assessment, penetration test, legal approval, privacy-compliance certification or LGUSS-BIMS compliance unless done and evidenced. Encryption at rest covers only health conditions and photos (Part B).

**Gate for real resident data:** client approval of data handling, instructor approval, passing deployment checks, tested backup and restore, and verified backend authorization. Until then the system is suitable for development and controlled testing with synthetic data only (D-40).

**Verification status: pending.** The hosting design moved from Vercel + Supabase to local Docker + PostgreSQL on the office LAN, so only the **actual LAN deployment** remains to verify; the acceptance checklist is in [04-Architecture-and-Deployment.md](04-Architecture-and-Deployment.md) and the host checks in [08-Host-Checks-and-Testing.md](08-Host-Checks-and-Testing.md) (D-39).
