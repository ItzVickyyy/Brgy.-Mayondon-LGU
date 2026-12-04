# 08 · Host Checks and Testing (barangay PC)

This is the checklist for the first time the system is installed on the real server computer. Section H was run in full on a second laptop on November 16, 2026 (see the result sheet); the rest has not been run on the real barangay computer. Each check says what to do, what a pass looks like, and where to write the result. **A check that was not run is not a pass**; record failures too.

Use synthetic data only until the real-data gate (D-40) is passed. Run PowerShell from the repository folder unless a step says otherwise. **If Windows says "running scripts is disabled on this system"**, start the script like this instead: `powershell -ExecutionPolicy Bypass -File .\scripts\<name>.ps1 <options>`. The commands below are written that way. The scheduled tasks already use it. Commands that change the firewall or the network profile need a PowerShell window opened with **Run as administrator** (prompt `PS C:\WINDOWS\system32>`); in a normal window Windows answers "Access is denied".

## A. Backup, wipe and restore (D-35)

Why: a backup that was never restored is not a recovery plan.

1. Start the app: `docker compose -f compose.yml up -d`. Sign in as the System Administrator. Add one test resident ("Test Resident One").
2. Open **Backup and Restore** and press **Back up now**. Pass: a row appears with status **Verified**, and a `mayondon-db-….dump` file exists in `backups\` on the host.
3. Press **Verify file** on that row, then **Download copy**. Pass: both succeed and the downloaded file is the same size as the one in `backups\`.
4. Make a second change that the backup does not contain: add "Test Resident Two".
5. Select the backup, press **Prepare Restore**, type `RESTORE`, press **Check and Show Command**. Pass: the page shows `.\scripts\restore-db.ps1 -BackupFile .\backups\…` and nothing has changed yet (Resident Two is still there).
6. Run that command in PowerShell and type `RESTORE` when asked. Pass: the script ends without an error and restarts the backend.
7. Sign in again. Pass: Resident One is there, Resident Two is gone, issuance history and the Activity Log open normally. (The backup history shows only what the backup knew; that is expected.)
8. Make a new backup after the restore and confirm it is **Verified**.

### Scheduled backup

1. Register the task: `powershell -ExecutionPolicy Bypass -File .\scripts\register-backup-task.ps1 -Time 17:00` (add `-CopyTo "E:\MayondonBackups"` when the external drive is plugged in; use the real drive letter).
2. Start it now: `Start-ScheduledTask -TaskName "Mayondon Database Backup"`. Wait a minute.
3. Pass: `backups\last-run.json` says `"ok": true`, a new row with type **Scheduled** appears on the page, and (with `-CopyTo`) the file is also on the external drive.
4. Leave it for two days. Pass: one new scheduled backup per day, and no more than 14 files in `backups\` (and in the copy folder).
5. Negative test: stop Docker Desktop, start the task again. Pass: `last-run.json` says `"ok": false` with a readable message, no crash.
6. Decide with the barangay: the task runs only while the Windows user is signed in (default). `-RunWhetherLoggedOn` also runs it signed out but only works if Docker Desktop is running then; test it before relying on it.
7. Remove it if needed: `powershell -ExecutionPolicy Bypass -File .\scripts\register-backup-task.ps1 -Unregister`.

Open client answers (D-35): the real schedule, which drive and who keeps it, how many copies, and whether backup files must be protected (D-33). The defaults are daily, 14 copies, `backups\`.

## B. Docker Desktop starts at Windows sign-in (D-34)

1. Check Docker Desktop's licence terms for the client's use.
2. Restart Windows and sign in. Do not open Docker Desktop yourself.
3. Pass: Docker Desktop starts by itself, the containers come up (`restart: unless-stopped`), `Invoke-WebRequest http://localhost:8000/api/v1/utils/health-check/` returns 200 and the login page loads. Write down the time from sign-in to ready.
4. Restart again and do **not** sign in. Record whether the app is reachable from another PC. Availability before sign-in is not promised until this passes.

## C. Access from a second PC (D-31, D-32)

1. On the host, find its IPv4 address (`ipconfig`).
2. On another PC on the same network open `http://<host-IPv4>:8000`. Pass: the login page loads; sign in as staff, open Records, Issuances and the Dashboard.
3. Put the host to sleep, wake it, reload from the second PC. Then restart the host and try again. Record what happens.
4. Ask the network administrator to reserve the host's IP address in the router.

## D. Printer sharing (D-32)

1. Share the printer from the host, or install it on each workstation.
2. Print a test page from the second PC. Pass: it prints. (Aligning real documents is printing step 17, later.)

## E. Firewall (D-31, D-32)

1. Windows Defender Firewall stays **on**. Allow inbound TCP 8000 on the **Private** profile only (the default of `scripts\open-firewall.ps1`). If the office Wi-Fi is classed **Public** by Windows and cannot be changed, run `powershell -ExecutionPolicy Bypass -File .\scripts\open-firewall.ps1 -AllNetworks` in an Administrator window (patch 113): the rule then covers every profile but only computers on the same local subnet. On a shared Wi-Fi that is a wider opening than Private-only (other devices on that subnet can reach the sign-in page, which is still behind the login), so prefer Private where you can.
2. From the second PC: `Test-NetConnection <host-IPv4> -Port 8000` must succeed and `Test-NetConnection <host-IPv4> -Port 5432` must **fail** (PostgreSQL is bound to `127.0.0.1` in `compose.yml`).

## F. First set-up on a new installation (administrator)

A fresh database is empty. Do these once, signed in as the System Administrator, before staff start work.

1. **Streets.** Staff cannot add streets (only the administrator can). Open the resident form and check the street list; if it says no streets have been added, add every street and purok of the barangay first. Without them residents cannot be saved with an address and the masterlist import rejects every street.
2. **Staff accounts.** Add User creates the account with the default password and a forced change at first sign-in. Create each account with the person present, hand over the default password in person and let them change it at once. The account is active by default; untick "Is active?" only to hold an account back.
3. **Locked accounts.** After repeated wrong passwords an account locks for a while. The Users table shows "Locked until"; Edit User has "Unlock this account", which leaves the password alone.
4. **Camera for photos.** The browser allows the camera only on `localhost` or over HTTPS. On the plain-HTTP office network a second PC cannot take photos with the camera (uploading a file still works); take Barangay ID photos on the host PC until HTTPS is set up. Record what you find.
5. **Change every default secret** in `.env` before real data goes in (`FIRST_SUPERUSER_PASSWORD`, `SECRET_KEY`, the database password) and leave `FASTAPI_ENV` and `ENABLE_DEV_ROUTES` blank.
6. **After every update, restart the backend.** If a button answers "Method Not Allowed" or "No API route POST /api/...", the running backend is older than the screens (for example Backup and Restore without the create-backup route). Rebuild and restart it (`docker compose build backend && docker compose up -d`) and try again.
7. **The database updates itself.** Every start of the backend brings the database up to date. When the database is behind and holds data, it first saves a safety copy named `mayondon-premigrate-<time>-from-<revision>.dump` in `backups\` (these files are not listed on the Backup and Restore page and are never deleted automatically; remove old ones by hand when you are sure they are not needed). Check with `docker compose logs backend --tail 30`: you should see `[migrate] Database is up to date` or `[migrate] Database is now up to date`. If the backend keeps restarting, the same log says why (`[migrate] STOP: ...`): a database newer than the program (an old image was started), a failed safety copy (the database was not changed), or a failed migration (rolled back). Nothing is changed in any of those cases. To restore a safety copy use the normal restore procedure in section A. `MIGRATE_ON_START=false` and `PRE_MIGRATION_BACKUP=false` in `.env` turn the steps off; do not use them without a reason.
8. **Forgotten passwords (security questions).** Without e-mail the only self-service recovery is the three security questions. Ask every person, including yourself, to set them right after the first sign-in (the reminder in the notification bell, or My Account > Edit Account). If a staff member forgets the password and has no questions set, or is locked out of the recovery (30 minutes after 5 wrong tries), use Edit User > "Reset the password to the default" in person. If the **administrator** forgets the password, recover with the questions on the sign-in page first; if that fails too, use the server command in item 9 as the last resort. To let a staff member set the questions again after a doubt about their answers, use Edit User > "Clear" next to "Password recovery questions" (the person then sees the banner again). Each of these actions appears in the Activity Log.
9. **Two-factor sign-in and the server command (step 14, patch 70).** Two-factor is optional and each person turns it on in My Account > Edit Account; it needs a smartphone with an authenticator app, and the phone's clock must be right (the set-up screen shows the server's time). *Turning it on for the system:* make a key and put it in `.env` as `MFA_ENCRYPTION_KEY=` (at least 32 random characters; `python -c "import secrets; print(secrets.token_urlsafe(48))"`), then restart the backend. **Keep a copy of this key on the USB drive with the other secrets: without it every authenticator secret is unreadable and each person must have two-factor reset.** Changing the key later: `rotate_secrets_cli --parts mfa-key` re-encrypts every secret in one step (see item 11); changing only `SECRET_KEY` does not affect two-factor. *Phone lost:* the person signs in with one of the ten recovery codes and makes new ones; with no codes left, an administrator turns off a staff member's two-factor in Edit User (the person sets it up again). *Administrator lost phone, codes, password and questions:* on the server computer run `docker compose -f compose.yml exec backend python -m app.account_recovery_cli status <email>`, then `reset-mfa <email> --confirm RESET`, and if needed `reset-password <email> --confirm RESET` (it asks for the new password twice, not shown; open sessions of that account end) or `unlock <email>`; `reset-questions` also exists. Whoever can run it already controls the server computer; every change is written to the Activity Log and shows no secret. The command never turns two-factor on for anyone. Wrong codes lock the account like wrong passwords (5 tries, 30 minutes); `unlock` or the Edit User unlock box ends it. *Who is asked (patch 77):* administrators always see a reminder in the notification bell until two-factor is on; to ask a staff member, open Edit User and press "Ask to use it" (the person then sees the reminder in the bell and cannot turn it off; "Stop asking" withdraws it). It never blocks a sign-in. The administrator does not handle the person's secret: the person sets it up on their own phone.

## G. Protecting the data (step 15)

Done so far (patches 51 to 57 and 62). More items are added here as each patch lands.

1. **Never start the real system with the development files.** On the server computer add `COMPOSE_FILE=compose.yml` to `.env` (the line is in `.env.example`, commented). Then even a plain `docker compose up -d` ignores `compose.override.yml`, which would otherwise publish the Adminer database console on port 8080 to every computer in the office and switch on development mode. Check: `docker compose ps` must show only `db` and `backend`, and `http://<server-ip>:8080` must not open from another computer.
2. **The database port is closed to the network.** `compose.yml` publishes PostgreSQL only on `127.0.0.1`, so only the server computer itself can reach it. Check from another computer: connecting to `<server-ip>:5432` must fail.
3. **A sign-in lasts 8 hours** (`ACCESS_TOKEN_EXPIRE_MINUTES`, default 480), so a screen left open overnight or a copied token stops working the next day. People sign in once each morning. Before this change it was 8 days.
4. **No browser or proxy keeps API answers.** Every `/api/` response carries `Cache-Control: no-store`, so resident data is not stored in a browser cache on a shared computer. Resident photos already had `private, no-store`.
5. **Encrypted backups (patch 52).** Every backup file is locked with a public key, so a stolen backup file, a stolen external drive or a copied `backups\` folder cannot be read. The computer only holds the public key (`backups\backup-public.pem`), which can lock but not open. Opening needs the private key file (`backup-private.pem`) AND the passphrase.
   **Set it up once (administrator, before the first real backup):**
   1. Run `docker compose -f compose.yml exec backend python -m app.backup_cli make-key`. Type a passphrase of at least 16 characters twice (six unrelated words is good). It writes `backups\backup-public.pem` and `backups\backup-private.pem`. It never replaces an existing key.
   2. **Write the passphrase on paper, seal it and keep it somewhere safe. It cannot be recovered; without it every encrypted backup is lost.** Do not store it in `.env`, in a photo or in a file on this computer.
   3. Copy `backup-private.pem` to a USB drive kept away from this computer (a second copy in another place is wise), then delete it from `backups\`. **Only the private file leaves the computer: `backup-public.pem` must STAY in `backups\`, because the program needs it to make every backup. If it is missing while `BACKUP_REQUIRE_ENCRYPTION=true`, every backup is refused and `Check-Mayondon.cmd` shows a PROBLEM.** Without the passphrase the file is useless to a thief, but a copy kept off the computer is the safe habit.
   4. Add `BACKUP_REQUIRE_ENCRYPTION=true` to `.env` (the line is in `.env.example`) and restart: `docker compose -f compose.yml up -d`. From now on a backup, and the safety copy made before a database update, is refused while there is no key, so a plain file can never appear by accident.
   5. Press **Back up now**. Pass: the new file is named `mayondon-db-….dump.enc`, no `.dump` file appeared next to it.
   **Prove it opens (do this now and again every few months):** Docker Desktop often cannot see a USB drive (a drive plugged in after Docker started shows up empty inside a container), so copy the key in for a minute instead of mounting the USB: `Copy-Item <USB>\backup-private.pem .\backups\backup-private.pem`, then `docker compose -f compose.yml exec backend python -m app.backup_cli decrypt --in /backups/<file>.dump.enc --key /backups/backup-private.pem --check` (no `-T`: it asks for the passphrase), then at once `Remove-Item .\backups\backup-private.pem`; `Test-Path .\backups\backup-private.pem` must print `False`. Pass: it says `OK: the passphrase and key open this backup`. A wrong passphrase must say `Wrong passphrase, or this is not the key file.` (This is the method that proved the real key on November 16, 2026.)
   **Restore an encrypted backup:** the page shows `.\scripts\restore-db.ps1 -BackupFile .\backups\<file>.dump.enc -KeyFile <path to your private key file>`; replace the last part with the USB path, run it, type the passphrase from the sealed paper when asked and `RESTORE` to confirm. The script copies the private key (and the backup, if it is kept outside `backups\`) into `backups\` for the few seconds the decryption takes and deletes those copies afterwards, because Docker cannot always see a USB drive; the plain database copy also exists in `backups\` only for the seconds it takes to copy it into the database container (BitLocker, below, protects those moments). A wrong passphrase changes nothing.
   **Notes.** *Verify file* on an encrypted backup checks the checksum and the file structure only; the real proof is the `--check` command above. `scripts\backup-db.ps1` refuses to run once the key exists (it would write a plain file) unless you add `-AllowPlain`. Old plain `mayondon-db-….dump` and `mayondon-premigrate-….dump` files made before the key existed stay readable by anyone: after the first encrypted backup is proven, delete them by hand (and from any external drive). Rotating the key later means making a new pair and keeping the old private key and passphrase for as long as old backups are kept.
6. **Reading and exporting resident data is logged (patch 53).** The Activity Log (System Administrator sees everyone's rows; staff see only their own) now has: `Resident record viewed` (`resident.view`, one row per person and resident per 10 minutes, no personal values), `Resident list viewed` (`resident.list`) and `Barangay ID list viewed` (`barangay_id.list`) when someone browses the whole list WITHOUT typing a name (a name search is a targeted lookup and is not logged; the row holds only the status filter and how many residents the list had), and `Report exported or printed` (`report.export`, module Reports, with the report, period and "CSV file" or "printed"). The Dashboard's recent-activity box hides the read rows so changes stay visible; the Activity Log page shows them (filter by action or module). A report export or print does not start if its row cannot be written. **Check:** open a resident profile, then Reports > Export CSV; as the administrator open Activity Log and see both rows. Opening the same profile again within 10 minutes adds no second row. Not logged on purpose: name searches, the photo itself (it opens with the profile), aggregate Dashboard numbers.
7. **HTTPS on the office network (patch 54; on by default for a new installation since patch 220; an installed computer is switched with `scripts\enable-https.ps1`, `-Off` undoes it).** Without it everything between a browser and the server, passwords and resident data included, crosses the office network readable by anyone plugged into it, and the camera for ID photos only works on the server computer itself (browsers need `localhost` or HTTPS). Patch 54 adds a small proxy (Caddy, container `caddy`, settings in `deploy/Caddyfile`) that makes its OWN certificate authority, so no internet and no outside service is used. **Applying the patch changes nothing by itself**; the proxy starts only after you do this once, on the server computer:
   1. Give the server computer a fixed address (router reservation or Windows setting) and note it, for example `192.168.1.10`. If it changes later the certificate no longer matches and step 3 is repeated.
   2. In `.env` uncomment and fill the four lines `COMPOSE_PROFILES=https`, `HTTPS_HOST=<that address>`, `APP_BIND=127.0.0.1`, `FORWARDED_ALLOW_IPS=*` (they are in `.env.example`). `APP_BIND` makes plain `http://<address>:8000` stop working from other computers; `http://localhost:8000` still works on the server computer. Then `docker compose -f compose.yml build backend` (first time only, for the app change) and `docker compose -f compose.yml up -d`. `docker compose -f compose.yml ps` must now show `db`, `backend` and `caddy`.
   3. Run `powershell -ExecutionPolicy Bypass -File .\scripts\export-https-root.ps1`. It saves `mayondon-office-root.crt` (a PUBLIC certificate, safe on a USB drive) and prints its thumbprint.
   4. On EACH office computer, once: copy that file there and run `powershell -ExecutionPolicy Bypass -File .\scripts\trust-office-https.ps1 -CertFile <path>` (or double-click the file, Install Certificate, Current User, "Trusted Root Certification Authorities"). Compare the thumbprint Windows shows with the one from step 3, answer Yes. Firefox only: `about:config`, set `security.enterprise_roots.enabled` to `true`.
   5. In Windows Defender Firewall (Private profile only) allow inbound TCP **443** and **80** and REMOVE the rule for 8000.
   **Checks:** (a) from another computer `https://<address>` opens the sign-in page with a padlock and no warning; (b) `http://<address>` jumps to `https://`; (c) `http://<address>:8000` no longer opens from another computer; (d) on that computer the camera in New Issuance works; (e) sign in, open Records, issue and print one document as usual; (f) restart the server computer and check (a) again. **If a browser still warns:** the certificate was not trusted on that computer (step 4) or you typed an address that is not `HTTPS_HOST`; use the exact address. **Keep safe:** the Docker volume `caddy-data` holds the authority's private key; if it is deleted (for example `docker compose down -v`, which you must never run) every computer must trust a new authority. The authority itself lasts about ten years; the proxy renews the short-lived server certificate by itself. Sign-ins and `Strict-Transport-Security` (30 days) then require HTTPS from browsers that have seen it; to go back to HTTP, comment the four lines, `up -d`, and wait out or clear the browsers' HSTS memory.
   **HTTPS by name instead of an address (tested on one computer, patch 54).** An address works, but a name survives a change of address, so the certificate never has to be trusted again. Use it when the router can give every computer the same name, or when you accept one line per computer.
   1. Choose a name that ends in `.test` (reserved for testing, never resolves on the internet), for example `brgy-mayondon.test`. Set `HTTPS_HOST=brgy-mayondon.test` in step 2 above instead of the address.
   2. Make every computer, including the server, resolve the name to the server's fixed address. Best: one entry in the router's local DNS (or DHCP host names) if it has one. Otherwise on each computer, as administrator, add the line `192.168.1.10 brgy-mayondon.test` (your server address) to `C:\Windows\System32\drivers\etc\hosts`. Check with `ping brgy-mayondon.test`: it must answer from the server address.
   3. Trust the root certificate on each computer exactly as in step 4 (Edge and Chrome use the Windows list; Firefox needs `security.enterprise_roots.enabled`). Then open `https://brgy-mayondon.test`.
   4. `curl` on Windows needs `--ssl-no-revoke` against this proxy (the local authority has no revocation service; the certificate chain is still checked). Browsers do not need it.
   5. `docker compose -f compose.yml ps` shows `adminer` and `mailpit` only on a computer that uses the development files; on the server always use `docker compose -f compose.yml ...` (item 1) and do not delete containers you have not identified.
   **Not yet tested:** a second computer on the office network and the install at the barangay; run checks (a) to (f) above there.
8. **BitLocker on the server computer's disk (patch 55; Windows setting, no code).** Everything on the server computer is stored readable on its disk: the database (inside Docker's data disk), `backups\`, `.env` with the secrets, and the photos. Someone who steals the computer, or only its disk, can read all of it from another machine without knowing any password. BitLocker encrypts the whole disk so that this fails. The encrypted backups of item 5 protect the backup files only; this protects the live data and the short moment a plain copy exists during a restore. Do this once, as a Windows administrator, **before real resident data goes in** (encrypting an empty disk takes minutes; the same step later takes longer but is safe).
   1. **Find out what you have.** Settings > System > About shows the Windows edition. *Windows Pro, Enterprise or Education:* use BitLocker (Control Panel > BitLocker Drive Encryption, or right-click the drive in File Explorer > Turn on BitLocker). *Windows Home:* BitLocker is not offered; use Settings > Privacy & security > Device encryption if it is listed (it needs a Microsoft account and a TPM); if neither exists, upgrade to Pro, which is the proper fix, and record the decision.
   2. **Which drives.** Encrypt the drive that holds the project folder (`backups\`, `.env`) AND the drive that holds Docker Desktop's data (by default `C:\Users\<name>\AppData\Local\Docker`, see Docker Desktop > Settings > Resources > Advanced > Disk image location). On most computers that is the same `C:` drive, so one drive is enough. If the project or Docker is on another drive, encrypt that drive too. Choose "Encrypt used disk space only" for a new computer and "Encrypt entire drive" for one that has been in use.
   3. **Save the recovery key away from the computer.** BitLocker shows a 48-digit recovery key; choose **Save to a file** or **Print** and put it on the same kind of USB drive or paper as the backup passphrase in item 5, in a different sealed envelope, held by the administrator. Do NOT save it on the encrypted drive and do not leave it only in a Microsoft account. Without it, a motherboard or firmware change, or a failed update, can lock everyone out of the data for good. It cannot be recovered later by anyone.
   4. **Start-up choice (decided for this office, owner may overrule).** The default, TPM only, unlocks the disk by itself at power-on and shows the normal Windows sign-in; it keeps the restart-and-recover behaviour of section B (the server comes back after a power cut with nobody typing a PIN) and protects against a stolen disk or a stolen computer that is switched off. It does NOT protect a stolen computer that is switched on and signed in, or one whose Windows password is guessed; so keep the Windows account on the server computer on a long password, never leave it signed in unattended and use the lock screen. A stronger option, a PIN at start-up (Local Group Policy > Computer Configuration > Administrative Templates > Windows Components > BitLocker Drive Encryption > Operating System Drives > "Require additional authentication at startup"), protects a stolen powered-off computer even from a thief who knows the Windows password, but then someone must type the PIN after every restart, so the system stays down after a power cut until a person arrives. Pick one and write it in the result sheet.
   5. **Wait for encryption to finish.** The computer can be used meanwhile; the Docker containers keep running. When BitLocker Drive Encryption shows the drive as "BitLocker on", restart the computer once and check the system comes back (section B).
   **Checks:** (a) in a PowerShell window opened as administrator run `manage-bde -status C:` (use each drive letter you chose). Pass: `Conversion Status: Fully Encrypted` (or `Used Space Only Encrypted`), `Percentage Encrypted: 100.0%`, `Protection Status: Protection On`, and a `Numerical Password` entry under Key Protectors. (b) The recovery key file or paper exists, is not on this computer, and one person other than the person who set it up knows where it is. (c) After a restart, `docker compose -f compose.yml ps` shows `db` and `backend` running (and `caddy` if item 7 is on) and the sign-in page loads, as in section B. (d) Press **Back up now** and run one restore of a TEST database as in item 5, to confirm nothing about disk encryption broke the backup folder or the Docker volumes. **Notes.** BitLocker does not replace the sign-in rules, the lockout, the audit log or the encrypted backups; it covers the one threat of the disk leaving the building. A copy of `backups\` on an external drive is already encrypted by item 5; BitLocker To Go on that drive is optional. Hibernation and the paging file sit on the encrypted drive and are covered. If Windows asks for the recovery key after an update or a hardware change, that is normal: type it once, then check that the drive still reads "Protection On".
9. **Automatic sign-out after 30 minutes of no activity (patch 56).** A screen left open on a shared computer no longer keeps resident records on view. After 30 minutes with no mouse, keyboard, touch or scroll activity the page shows "Are you still there?" with a one-minute countdown; **Stay signed in** (or Esc) carries on, **Sign out now** leaves at once, and with no answer the person is signed out and the sign-in page (plain `/login`) shows a toast that says why and stays until it is closed (patch 383). Moving the mouse while the warning shows does not hide it, so a bumped desk cannot cancel it. Several tabs of the same browser share the clock, so working in one keeps the others open and they all sign out together. The check compares clock times every second, so a computer that went to sleep signs out as soon as it wakes. **Check:** sign in, leave the screen alone for 29 minutes, see the warning at about 29 minutes 30 seconds, press **Stay signed in**, and confirm the page keeps working; leave it again for 31 minutes and confirm the sign-in page appears with the notice. **Limits to know:** it is a browser-side convenience, not a cancelled sign-in; the token itself still ends after 8 hours (item 3), so a copied token works until then. Unsaved typing counts as activity, but a form left untouched for 30 minutes is lost (an issuance draft already saved on the server is kept). To change the 30 minutes, edit `IDLE_MINUTES` in `frontend/src/hooks/useIdleSignOut.ts` and rebuild the backend image (the screens are built into it).
10. **Old "viewed" rows can expire (patch 57; nothing is deleted unless you run the command).** Patch 53 made the Activity Log record every profile opened and every whole list browsed, so it grows quickly. Rows that record a change, a sign-in, a print, an export or anything else are kept for ever. Only the three READ kinds (`resident.view`, `resident.list`, `barangay_id.list`) can expire, and the database itself refuses to delete any other row, any READ row younger than 90 days, or the whole table (this narrows the old rule "audit_log is append only" in `docs/07` decision 24 to one exception; the owner may overrule it by asking for the old trigger back). **Count first:** `docker compose -f compose.yml exec backend python -m app.audit_cli prune-reads` prints how many "viewed" rows are older than 365 days and deletes nothing. **Delete:** add `--delete`; one row "Old viewed entries removed" (module Activity Log, with the count and the days kept) is written so the clean-up is itself on record. `--keep-days N` changes the 365 (not below 90). Run it by hand when you wish, for example once a year; it is not scheduled. Take a backup first (item 5). **Check:** after a `--delete` open Activity Log as the administrator and find the "Old viewed entries removed" row; the older "viewed" rows are gone and every other row is still there. The database change needs the backend image rebuilt and restarted (`docker compose -f compose.yml build backend` then `up -d`; the start-up saves a safety copy of the database first).
11. **Replacing the secrets (patch 62; nothing changes until you run `apply`).** `SECRET_KEY` (signs every sign-in), the database password and the administrator password were set up during development. Replace them once the masterlist import is checked and before real use. The tool is `backend/app/rotate_secrets_cli.py`; it **never prints a secret**, and it has been tested only on a throw-away database role, not on this system. `--parts mfa-key` (not in the default) makes or replaces `MFA_ENCRYPTION_KEY` and re-encrypts every stored authenticator secret inside one database transaction that is saved only after `.env` is replaced; rollback puts the secrets back under the old key. `--parts data-key` (patch 215, also not in the default) does the same for `DATA_ENCRYPTION_KEY` and the health conditions: it first proves every stored one can be read, re-encrypts them (plain ones too) in one transaction saved only after `.env` is replaced, and says to **copy the new `.env` to the USB drive at once**, because the old copy can no longer open them. Since patch 216 it also re-encrypts the resident photos (they are encrypted in the database under the same key), and refuses to start if any photo cannot be read. Try it on the second laptop with test data first: `plan --parts data-key`, `apply --parts data-key --confirm ROTATE`, open an Assistance Certification and a resident profile with a photo, then `rollback`.
   **What changes.** (1) `SECRET_KEY` in `.env` becomes a new random value: everyone is signed out once and any unused password-reset link stops working. (2) `POSTGRES_PASSWORD` in `.env` (and the password inside `DATABASE_URL` if `.env` has that line) becomes a new random value, and the same change is made inside the running database (`ALTER ROLE`); the tool proves the new password works and the old one no longer does BEFORE it touches `.env`. (3) The administrator types a new password (12 characters or more; not shown, not saved anywhere); `FIRST_SUPERUSER_PASSWORD` in `.env` becomes a random value that belongs to no account. (4) The Activity Log gets two rows: `Password changed` for the administrator and `System secrets changed` (names only). **What does not change:** backup keys and files, residents, issuances, other accounts' passwords (`FIRST_STAFF_PASSWORD` too), HTTPS certificates.
   **Before you start.** Make an encrypted backup with **Back up now** (the tool refuses to start without a backup from the last 2 hours, and without an encrypted one when encryption is set up) and prove it opens (item 5). Choose the administrator's new password and keep it where the passphrase is kept. Do it when nobody is working.
   **Steps (PowerShell in the project folder).**
   1. Dry run, changes nothing: `docker compose -f compose.yml run --rm -v "${PWD}:/work" backend python -m app.rotate_secrets_cli plan`. Read the list. Pass: it ends with `Checks passed`. If it says `It would NOT start yet`, fix what it names (a stale backup, or `.env` and the running database disagreeing: run `docker compose -f compose.yml up -d` first).
   2. Do it: `docker compose -f compose.yml run --rm -v "${PWD}:/work" backend python -m app.rotate_secrets_cli apply --confirm ROTATE`, then type the new administrator password twice. It saves the old file as `.env.before-rotation-<time>` beside `.env`.
   3. Restart so the backend reads the new `.env`: `docker compose -f compose.yml up -d --force-recreate` (the database restarts for a few seconds; its data stays).
   4. Sign in as the administrator with the NEW password. Open Activity Log: the two new rows are there. Make a new encrypted backup.
   5. Move `.env.before-rotation-<time>` to the USB drive of item 5 (it holds the OLD secrets) and delete it from the computer once you are sure all is well. Do not email it or put it in the repository (`.env.*` is ignored by Git).
   **If something goes wrong.** If `apply` itself reports a failure it has already put the old database password back and left `.env` as it was; read its message. If it reports that the old password could NOT be put back, run the rollback below at once. To undo a finished rotation: `docker compose -f compose.yml run --rm -v "${PWD}:/work" backend python -m app.rotate_secrets_cli rollback --old-env /work/.env.before-rotation-<time> --confirm ROLLBACK`, then `docker compose -f compose.yml up -d --force-recreate`. Rollback puts the old `.env` and the old database password back; it does **not** undo the administrator's new password (that is yours; change it in the app if needed). If the backend will not start after a restart: `docker compose -f compose.yml logs backend`; a database login error means `.env` and the database disagree, so run the rollback. As a last resort restore the backup from step 4's predecessor (item 5).
   **Notes.** The new database password is visible to Postgres during the change; the default Postgres setting does not write it to a log. Adminer, if you use the development files on another computer, needs the new password too. A person's own sign-in password is never touched except the administrator's.
12. **Still to do for step 15** (owner's answers of November 11: protect against a stolen host PC, other computers on the LAN, a lost backup copy and staff reading too much; the backup passphrase is kept written and sealed by the administrator): run item 11 on the real system after the masterlist import (owner's written word first); removing the committed dump (step 4); a decision on a private repository.

13. **Health-condition key (patch 213).** The health condition of an Assistance Certification is locked in the database with `DATA_ENCRYPTION_KEY` in `.env`. A new installation gets it from the installer. On a computer installed earlier run once, in the project folder: `powershell -ExecutionPolicy Bypass -File .\scripts\ensure-data-key.ps1`, then `docker compose -f compose.yml up -d`. **Checks:** (a) `.env` now has a `DATA_ENCRYPTION_KEY=` line with a long value (do not paste it anywhere); (b) `docker compose -f compose.yml logs backend --tail 50` shows `Health conditions encrypted: <n>` once (nothing on later starts); (c) open an Assistance Certification with a health condition: it reads as before; (d) **copy `.env` to the USB drive** (same place as the backup key): without this exact key the stored health conditions cannot be read; (e) run it again: it says the key is already set and changes nothing; (f) sign in as an administrator, open the bell: while there is no key an orange "Health conditions are saved without protection" reminder shows, and after the restart in step (a)-(b) it is gone (it can take up to five minutes or a page reload).

## H. One-click install and update (patches 91, 92, 109; run once in full on a second laptop, November 16, 2026; not yet on the barangay's computer)

**Why.** Nobody at the barangay should have to type commands. Two files in the project folder do the work: `Install-Mayondon.cmd` (once) and `Update-Mayondon.cmd` (for every new version). Double-click them; they open a black window that asks plain questions. They run the same PowerShell scripts as the manual steps above (`scripts\install.ps1`, `scripts\update.ps1`), so every step can still be done by hand.

**Before the installer: Docker Desktop and the folder.**
- *Docker Desktop.* Install it with the WSL 2 backend and start it once. If the installer says "Virtual Machine Platform is not enabled": turn on the Windows features `VirtualMachinePlatform` and `Microsoft-Windows-Subsystem-Linux` (Windows Features dialog, `optionalfeatures`, or `dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart` and the same for `Microsoft-Windows-Subsystem-Linux`, as administrator), restart Windows, run `wsl --update`, check that virtualization is on in the BIOS (Task Manager > Performance > CPU shows "Virtualization: Enabled"), then install Docker Desktop and test with `docker run --rm hello-world`.
- *Where to put the project folder.* NOT inside OneDrive (it would upload `.env` and `backups\`); use a plain folder such as `C:\Mayondon`. If the project came as a ZIP, extract it so `Install-Mayondon.cmd` is directly inside the folder (not one folder deeper), then in PowerShell in that folder run `Get-ChildItem -Recurse -File | Unblock-File`. Keep at least 10 GB free (the check flags less than 5 GB as a PROBLEM).
- *ZIP or Git decides how updates work.* A folder made from a ZIP is not a Git clone: `Update-Mayondon.cmd` makes its safety backup and then stops with "This folder is not a Git clone"; use `Update-Mayondon.cmd -From <folder with the new version>` (extract the new ZIP to its own folder first). A Git clone updates with plain `Update-Mayondon.cmd` (needs internet).
- *If the check says the office network is Public.* By default the firewall rule opens port 8000 on Private networks only. In a PowerShell window opened with **Run as administrator** do one of: set the network to Private (Settings > Network > the network > Network profile type, or `Set-NetConnectionProfile -InterfaceAlias "<name>" -NetworkCategory Private`), or run `powershell -ExecutionPolicy Bypass -File .\scripts\open-firewall.ps1 -AllNetworks` (every profile, local subnet only). In a normal window both commands fail with "Access is denied"; the message may also mention Group Policy, but check first that the window is elevated (`([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)` must print `True`). `Check-Mayondon.cmd` no longer warns when a rule that covers Public networks already exists. A manual change on one computer is not repeated by a fresh install: the installer creates the Private-only rule unless `-AllNetworks` is given. The installer's printed address is the one of the real network adapter, not a Docker or WSL one.

**What the installer does** (safe to run again; it never replaces an existing `.env`, a database or a backup key):
1. Checks Docker Desktop is running and starts it if it can.
2. Makes `.env` from `.env.example` with NEW random values for `SECRET_KEY`, the database password and `MFA_ENCRYPTION_KEY`, sets `COMPOSE_FILE=compose.yml` (so the development files and Adminer are never used), and asks for the administrator's e-mail and password (Enter = it makes a strong password and shows it once). It refuses to continue if a database from an earlier installation exists but `.env` is missing (a new password would lock the program out of its data).
3. Builds the program, starts it and waits until it is healthy (the first build needs the internet and takes several minutes).
4. Creates the administrator account (`app.initial_data`).
5. Makes the backup key pair (you type the passphrase; **write it on paper and seal it**), copies the private key to the USB drive you name and removes it from the computer only after the copy is the same size, then sets `BACKUP_REQUIRE_ENCRYPTION=true`.
6. Registers the daily backup task (17:00 by default; `-BackupTime`, `-BackupCopyTo "E:\MayondonBackups"`) and makes a first backup.
7. Opens the firewall for the office network on the Private profile only (`scripts\open-firewall.ps1`, asks Windows for permission): port 8000, or 443 and 80 with HTTPS. It never opens 5432. The installer option `-AllNetworks` passes through to that script (see section E).
8. Puts a "Barangay Mayondon" shortcut on the desktop and prints the address for the other computers.

HTTPS is on by default (the server's LAN address); `-NoHttps` keeps plain HTTP, `-HttpsHost <address or name>` uses another address. By name: `Install-Mayondon.cmd -HttpsHost brgy-mayondon.test`, then item 7 above (trust the certificate on each computer, name in the hosts file or the router).

**Update.** `Update-Mayondon.cmd`: (1) makes a backup and STOPS if it fails; (2) gets the new version, by `git pull` (needs internet) or `Update-Mayondon.cmd -From <folder>` for a newer copy of the project folder on a USB drive (`.env`, `backups\` and the database are not touched); (3) tags the running image `backend:previous` (only when it is healthy) and builds the new one while the old one keeps running; (4) restarts and waits for healthy, and after a healthy result removes unnamed old images (`docker image prune -f`); (5) prints the `[migrate]` line from the log (read from the last 500 log lines; when the backend was not recreated the line can still be missing from older logs, which is not a failure if the result says the program is healthy). On failure it changes nothing further and prints the way back, because the database may already be newer than the old program (restore the backup if the log says so, then put `backend:previous` back with `docker tag backend:previous backend:latest`, which needs no internet; without that image, rebuild the old commit). The program also saves its own `mayondon-premigrate-*` copy before changing the database.

**Start after restart and the health check (patch 92, not yet run on a real computer).** The installer also registers the task "Mayondon Start at Sign-in" (`scripts\register-start-task.ps1`, remove with `-Unregister`): when this Windows user signs in it starts Docker Desktop if needed, waits, runs `docker compose -f compose.yml up -d` and writes `backups\last-start.json`. It does not replace section B: it still starts at sign-in, not at power-on. `Start-Mayondon.cmd` (patch 109) runs the same start script by hand: use it when the check says the program is not started. `Check-Mayondon.cmd` (`scripts\status.ps1`) prints OK, WARNING or PROBLEM lines (Docker, containers healthy, the `[migrate]` line, port 8000, `COMPOSE_FILE` and no development mode or sample secrets in `.env`, backup key and encryption, newest backup age, last backup result, both scheduled tasks, free disk, a private key left on the computer). It changes nothing and prints no secret. Checks: (i) restart Windows, sign in, do not open Docker (on the second laptop Docker Desktop may already have been open; not recorded): after a few minutes `Check-Mayondon.cmd` says everything is fine and `backups\last-start.json` has `ok: true`; (j) stop the backend (`docker compose -f compose.yml stop backend`): the check shows a PROBLEM.

**Automatic update and the portal at sign-in (patch 111; first real test on the second laptop, November 16, 2026: checks k, l and m passed; see the result sheet and "Not seen yet").**
- *Portal at sign-in.* The task "Mayondon Start at Sign-in" now runs `start-mayondon.ps1 -OpenBrowser`: after `docker compose up -d` it waits (up to 5 minutes) until `http://localhost:8000` answers, then opens the program in the default browser (`https://<HTTPS_HOST>` when HTTPS by name is switched on in `.env`). `Start-Mayondon.cmd` does not open the browser. Turn it off with `powershell -ExecutionPolicy Bypass -File .\scripts\register-start-task.ps1 -NoBrowser` (the script replaces the task); the installer takes `-NoBrowser` too. A computer installed before patch 111 keeps its old task until `register-start-task.ps1` is run once. *Other office computers* have no project folder: on each one put a shortcut in the Startup folder: `$s = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Startup'))\Barangay Mayondon.url"); $s.TargetPath = "http://<server address>:8000"; $s.Save()`. If that computer starts before the server is ready the page shows an error; reload it.
- *Automatic update three times a day, and the Update button (patch 206; three windows since patch 384, decision 142).* The installer also registers "Mayondon Auto Update" (`-UpdateTime` is the list of window STARTS, default `17:00,01:00,09:00` (5 PM, 1 AM, 9 AM), each three hours long; a computer registered before patch 384 keeps its single 02:00 window until `register-update-task.ps1` is run again, which replaces the task; `-NoAutoUpdate` skips it). The task starts `scripts\update-watcher.ps1` when this Windows user signs in; the watcher keeps running, hidden, and (1) installs the approved version only inside one of the update windows (each window is tried once), (2) looks at GitHub every 15 minutes (every 3 hours before patch 412; a watcher that is already running keeps the old interval until the next sign-out or restart) and writes `backups\update-state.json` so the program can say "a new version is ready", (3) writes `backups\update-watcher.json` every 20 seconds (the program shows the Update button only while that file is fresh), and (4) installs at once, at any hour, when an administrator presses **Update** in the notification bell (the program leaves `backups\update-request.json`; the watcher runs `auto-update.ps1 -Now` and removes it). Without `-Now`, `auto-update.ps1` outside the night window only records that a version is waiting. The computer must be on, signed in and running Docker during the window; if not, the button covers the gap. **A computer that still has the old daily 12:30 task must run `register-update-task.ps1` once** (until then the old task only records, it no longer installs in the daytime, and there is no Update button). Existing computers: `powershell -ExecutionPolicy Bypass -File .\scripts\register-update-task.ps1`, after a manual `Update-Mayondon.cmd -From <folder>` that brings the new scripts. `scripts\auto-update.ps1` asks GitHub which commit the branch **`Production`** points to (never `master`), compares it with `.installed-commit`, downloads exactly that commit as a ZIP into a temporary folder and runs `update.ps1 -From` on it. `update.ps1` makes an encrypted backup first and stops without changing anything if that fails; `.env`, `backups\` and the database are not touched by the copy. It does nothing on a Git clone, when Docker or the program is not running, when GitHub cannot be reached, or when the installed commit is already the approved one. It refuses a commit that is not a newer version of the installed one (for example after a force-push) and never retries a commit that failed here (it waits for a newer one). If the new version does not come up healthy it puts the previous program image back **only when the database revision did not change**; if the database was changed it leaves everything as it is and says so: ask the developers (the safety copy `mayondon-premigrate-*` and the backup of the update are in `backups\`). The log is `backups\auto-update.log`, the result `backups\last-autoupdate.json` (no secrets), shown by `Check-Mayondon.cmd` (a failure is a PROBLEM). Look without changing anything: `powershell -ExecutionPolicy Bypass -File .\scripts\auto-update.ps1 -CheckOnly`; run it now: `Start-ScheduledTask -TaskName "Mayondon Auto Update"`; stop it for good: `powershell -ExecutionPolicy Bypass -File .\scripts\register-update-task.ps1 -Unregister`.
- *Release rule.* Because the barangay computer installs whatever `Production` points to, pushing to `Production` IS the release (docs/05 section 2). The branch `Production` (capital P; branch names are case-sensitive) was created on November 16, 2026 and a GitHub ruleset blocks deleting it and force-pushing to it. Before it exists the task says "No approved version is published yet". Do NOT tick "Require a pull request" or "Restrict updates" in that ruleset: they would block the owner's own `git push origin master:Production`. The team creates it on purpose, for example `git push origin master:Production`, only for a version that passed the checks. Pointing the task at `master` (`-Ref master`) is possible and not recommended. Choose a time when nobody is working (the program is unavailable for under a minute; the whole update takes a few minutes); if the computer is off then, the update runs when the user signs in. A computer first updated by hand from a ZIP has no `.installed-commit`, so the first automatic run installs the approved version once even if it is the same code (the build is quick, the program restarts once).
- *Seen on the second laptop (ZIP install `C:\Barangay-Mayondon`):* both tasks registered; `-CheckOnly` printed `would_update` ("from unknown to 480905f"); a manual `Start-ScheduledTask -TaskName "Mayondon Auto Update"` made a fresh encrypted backup first, then wrote `last-autoupdate.json` with `updated` and `ok: true`, and `.installed-commit` held the commit; after a Windows restart and sign-in the browser opened the program by itself and `Check-Mayondon.cmd` showed everything fine.
- *Not seen yet:* the rollback (`rolled_back`; simulated in CI by `scripts/test-auto-update.sh`, never seen on a real computer); an update to a NEWER commit (the first run installed the same commit it already had, because there was no `.installed-commit`); `up_to_date` after an update; a release that contains a migration; the night run firing by itself on a night nobody started it, the watcher starting at sign-in, the Update button on a real computer (also while the program restarts); the GitHub download from the real barangay computer. Checks: (k) `Get-ScheduledTask "Mayondon Auto Update"` exists and `powershell -ExecutionPolicy Bypass -File .\scripts\auto-update.ps1 -CheckOnly` prints a result without changing anything (`no_release` before the branch exists, `would_update` or `up_to_date` after); (l) run the task by hand: `last-autoupdate.json` says `updated`, `Check-Mayondon.cmd` is fine and `.installed-commit` holds the commit; (m) restart Windows and sign in: the browser opens the sign-in page by itself; (n) a second update to a newer tested commit: move `Production` forward, run `-CheckOnly` (expect `would_update`), run the task, then `-CheckOnly` again (expect `up_to_date`); (s) after `register-update-task.ps1` and `Start-ScheduledTask -TaskName "Mayondon Auto Update"`, `backups\update-watcher.json` is refreshed every ~20 seconds and `backups\update-watcher.log` says "watcher started"; with `Production` ahead, sign in as an administrator: the bell shows "A new version is ready" with an **Update** button; press it in the daytime: the window follows the update, the program restarts, and **Reload the page** appears; the activity log shows "Program update requested"; a staff account sees nothing.
- *Which version is installed (patch 413, `status.ps1` read, not run on Windows).* Run `Check-Mayondon.cmd` on an installed copy: the line "Installed files: version xxxxxxx" must equal the first 7 characters of the commit that was installed (laptop: `git rev-parse --short origin/Production`). The same commit is shown in the program under footer, Version, "Release" (what the running program was built from). A computer updated by hand with an old `update.ps1` has no `.installed-commit` and the line says `(from frontend\build-info.json)`: that is normal. After a later automatic update the line says `(from .installed-commit)`. A WARNING that the files and the last healthy update differ means an update stopped half way: do not retry blindly, read `backups\auto-update.log`. The "Automatic update" line may say "(an older result ...)" until the next check.

**Checks for patches 113 and 115 (scripts written and read, never run; do them on the second laptop first, with synthetic data).** (o) Open a PowerShell window with **Run as administrator** (prompt `PS C:\WINDOWS\system32>`), go to the project folder and run `powershell -ExecutionPolicy Bypass -File .\scripts\open-firewall.ps1 -AllNetworks`; pass = it prints "Allowed inbound TCP 8000 on every network profile, from the local subnet only", and `Get-NetFirewallRule -DisplayName "Mayondon web 8000" | Get-NetFirewallAddressFilter` shows `LocalSubnet`. (p) Run `Check-Mayondon.cmd` in a normal window while the network is still Public: pass = no network warning, and another computer on the same Wi-Fi opens the sign-in page. (q) Run `powershell -ExecutionPolicy Bypass -File .\scripts\open-firewall.ps1 -Ports 443,80` in the Administrator window: pass = it prints two "Allowed inbound" lines (443 and 80), no "Cannot convert" error; then run `open-firewall.ps1` again without options to go back to port 8000, Private only. (r) On a backend that has been running for hours, `Check-Mayondon.cmd` prints "Database is up to date (<revision>)" even though the `[migrate]` line is no longer in the log. Paste the output of each check into the chat; never paste `.env`.

**Not done by the installer (by choice).** It cannot tick Docker Desktop's "Start Docker Desktop when you sign in" (section B): do that by hand and run check B. It does not import the masterlist, add streets or create staff accounts (section F). It does not change BitLocker (item 8 of G). It does not remove Adminer, Mailpit or any container.

**Checks (run on a clean Windows computer with synthetic data first).** (a) Double-click `Install-Mayondon.cmd` on a computer with Docker Desktop and no `.env`: pass = it ends with DONE, `docker compose -f compose.yml ps` shows only `db` and `backend`, and `http://localhost:8000` opens the sign-in page. (b) Sign in with the e-mail and password chosen. (c) `backups\` holds `backup-public.pem` and a `.dump.enc` file, and there is no `backup-private.pem` on the computer; the USB drive holds it. (d) `Get-ScheduledTask "Mayondon Database Backup"` exists. (e) From a second computer `http://<address>:8000` opens. (f) Run `Install-Mayondon.cmd` again: nothing is replaced, no error. (g) Make a small change, then `Update-Mayondon.cmd`: backup first, then healthy, `[migrate] ... up to date`. (h) Restart Windows (section B).

## I. Testing instruments (Instrument A and B)

Working files for the two instruments the Final Project Guide requires in Week 16 (testing and technology transfer; D-07): **Instrument A**, the Test Case Form filled in by the group, and **Instrument B**, the User Evaluation Survey filled in by the client and real users. Scope and grading context: [01](01-Project-and-Scope.md) section 8; open items in [07](07-Decisions.md) (D-07, D-41).

**Rules**
- Use **fictional data only**. Never put real resident data, passwords, tokens, two-factor codes, recovery answers or backup keys in a test case, result or screenshot.
- Leave **Actual result** and **Pass/Fail** blank until the test is really run; never pre-fill. A test that was not run is not a pass.
- Fix every failed test, retest, and record both results; keep failed attempts as history. Record each defect wherever the team tracks them (the repository's bug log was removed Nov 1, 2026) and reference it in Remarks.
- The starter cases come from the Guide plus the safeguards the project added; the Guide is the authority, so correct these files if they differ.
- Host, backup, restore, network and reboot checks have their own step-by-step sheet, [08-Host-Checks-and-Testing.md](08-Host-Checks-and-Testing.md); copy each result into Instrument A.
- Automated tests (backend `pytest`, frontend checks, CI) show that the code still behaves as written. They do **not** replace Instrument A, which is a hand test of the running system by a person.

---

### Instrument A — Test Case Form

Filled in by the group. Columns follow the Guide: test no., feature/module, test steps, expected result, actual result, pass/fail, remarks.

**Status:** starter cases only. **No test has been run.** Steps and expected results are drafts to adapt to the screens as they now exist and to the client-approved fields. Fictional data only.

Environment for each run (fill in when testing): date/time (Asia/Manila) · tester · branch and commit · host and browser · internet connected or not · seeded fictional data or a clean database.

Roles used below: **Admin** is the System Administrator; **Staff** is a staff account. Whether the Admin/Staff split is approved is still open (D-10, D-25), so the expected results for Staff may change.

#### A. Starter cases from the Guide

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

#### B. Additions required by the project's own safeguards

These come from [03-Security-and-Privacy.md](03-Security-and-Privacy.md) and [01-Project-and-Scope.md](01-Project-and-Scope.md).

##### B1. Authentication and accounts

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-01 | Authentication | Call a protected API endpoint with no token | Rejected (401); no data returned | | | |
| B-02 | Authentication | Repeat failed logins past the lockout limit | Account locks; matches the documented limit; the person sees a notice in the bell | | | |
| B-03 | Authentication | Sign in with the default or a weak password when changing a password | Default password refused; weak password refused with a clear message | | | |
| B-04 | Two-factor sign-in | Turn on two-factor for a test account, sign out, sign in with a valid code, then with a wrong code | Valid code signs in; wrong code is refused; repeated wrong codes lock the account | | | Never write a real code or secret in this sheet |
| B-05 | Password recovery | Use "recover password" with the 3 security answers for a test account | New password accepted; one generic refusal when any answer is wrong; unknown e-mail gets the same kind of screen | | | Two-factor is still asked afterward |
| B-06 | Sessions | Change a password, then use the old session or reset link | Old session and reset links stop working | | | |

##### B2. Authorization

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-07 | Authorization | As Staff, call an admin-only API endpoint directly (not through the UI) | Rejected (403) | | | Role model: D-10, D-39 |
| B-08 | Authorization | As Staff, try to change a protected field (role, active status) of any account | Change rejected | | | |
| B-09 | Authorization | As Staff, open the Backup and Restore, Activity Log and account-management pages by URL | Not available to Staff; nothing leaks in the page or the API reply | | | Per the access matrix in docs/03 |
| B-10 | Notification bell | As Staff, open the bell after an admin changes that account | Staff sees only notices about their own account; no backups, imports or other people's accounts | | | |

##### B3. Data handling and issuance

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

##### B4. Backup, offline use and restart

These need the real host. Step-by-step instructions and the result sheet are in [08-Host-Checks-and-Testing.md](08-Host-Checks-and-Testing.md); copy each outcome here.

| No. | Feature / module | Test steps | Expected result | Actual result | Pass/Fail | Remarks |
|---|---|---|---|---|---|---|
| B-19 | Backup | Press **Back up now** with synthetic data | A verified, timestamped dump (encrypted when the public key is present) appears in `backups\` | | | docs/08 section A; run on Windows hosts Nov 15–16, 2026 |
| B-20 | Scheduled backup | Register the task, start it by hand, then leave it two days | `last-run.json` shows `ok: true`; one new scheduled backup per day; no more than the kept number of copies | | | The first unattended daily run has not been reported yet |
| B-21 | Restore | Restore a dump onto a clean database with `restore-db.ps1` | Login, sample records and a document issuance all work afterwards | | | `restore-db.ps1` not yet run on a Windows host; recorded restore test required before turnover |
| B-22 | Offline use | Disconnect the internet, use the system from a second office PC over the LAN | Normal workflow works with no internet | | | Needs the real LAN (D-31, D-32) |
| B-23 | Host restart | Reboot the host, sign in, wait for readiness | App and data come back with no data loss | | | Tests the D-34 plan |

#### C. Retest log

| Test no. | Failed on | Defect reference | Fixed in commit | Retest date | Retest result |
|---|---|---|---|---|---|
| | | | | | |

---

### Instrument B — User Evaluation Survey

Answered by the client and real users after they try the system (Week 16). At least **[10]** respondents including the client; the number is unconfirmed (D-03), and who takes part is open (D-41).

**Status:** respondents planned (see Participants; working plan of Nov 25, 2026, decision 106). **The 12 statements are still not in this repository and have not been written.** Copy them word for word from the Final Project Guide. Do not invent or paraphrase them.

#### Scale

| Score | Meaning |
|---|---|
| 5 | Strongly Agree |
| 4 | Agree |
| 3 | Neutral |
| 2 | Disagree |
| 1 | Strongly Disagree |

#### Participants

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

#### Statements

12 statements in five categories. Fill the text column from the Guide.

| No. | Category | Statement (copy from the Guide) |
|---|---|---|
| 1–? | Functionality | |
| ?–? | Usability | |
| ?–? | Design | |
| ?–? | Performance and Reliability | |
| ?–? | Security | |

The Guide decides how many statements fall in each category. Update the first column once it is copied.

#### Response sheet (one row per respondent)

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

#### Scoring

Compute the mean per statement and per category. Interpret with:

| Mean | Interpretation |
|---|---|
| 4.21 – 5.00 | Strongly Agree / Excellent |
| 3.41 – 4.20 | Agree / Very Good |
| 2.61 – 3.40 | Neutral / Good |
| 1.81 – 2.60 | Disagree / Fair |
| 1.00 – 1.80 | Strongly Disagree / Poor |

Present the results in a table in the final report and explain what they mean. Do not fill in results before real respondents have answered.

## Result sheet

Copy this table into a new file or the final report and fill it in.

| Check | Date | Who | PC model / Windows version | Pass / fail | Notes (time to ready, errors, what failed) |
|---|---|---|---|---|---|
| A. Backup, wipe, restore | | | | | |
| A. Scheduled backup (2 days) | | | | | |
| A. Copy to external drive | | | | | |
| B. Docker auto-start (signed in) | | | | | |
| B. After reboot, no sign-in | | | | | |
| C. Second PC access | | | | | |
| C. After sleep / reboot | | | | | |
| D. Printer from second PC | | | | | |
| E. Port 8000 open, 5432 closed | | | | | |
| F. Streets added, accounts created, secrets changed | | | | | |
| G. BitLocker on, recovery key stored away, start-up choice (TPM only or PIN) | | | | | |
| G. HTTPS (padlock, camera on 2nd PC) | | | | | |
| H. One-click install and update (checks a to j) | 2026-11-16 | owner (Claude read the output) | second laptop, Wi-Fi `192.168.1.26`; model and Windows version not recorded | a, b, c (key made, backups open; private key NOT moved to a USB), d, e (TCP and browser sign-in from `192.168.1.13`), f, g (`-From` route), h/i (restart), j: pass | First full run. Docker Desktop needed the Windows features first. Network was Public until set to Private. Untested: the installer's move of the private key to a USB drive, a power-off restart, HTTPS by name, the main computer |
| H. Automatic update and portal at sign-in (checks k to m, patch 111) | 2026-11-16 | owner (Claude read the output) | second laptop, ZIP install `C:\Barangay-Mayondon`; model and Windows version not recorded | k, l, m: pass | Both tasks registered. `-CheckOnly`: `would_update` from unknown to `480905f`. Task run by hand: `updated`, `ok: true`, encrypted backup made first, `.installed-commit` = `480905f`, check all OK. After restart and sign-in the portal opened by itself (owner's word), check all OK. Not seen: rollback, an update to a newer commit, `up_to_date` afterwards, a release with a migration, the 12:30 run by itself. The firewall rule and network profile had to be changed by hand in an Administrator window (patch 113 adds `-AllNetworks`). |
| H. Firewall for every network profile, ports as text, database line (checks o to r, patches 113 and 115) | | | | | |
