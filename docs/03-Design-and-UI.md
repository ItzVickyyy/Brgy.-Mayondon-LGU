# 03 · Design and UI

Site map, navigation, how each page behaves, the visual style, and the UI patterns new screens must reuse. Undecided items carry a `(D-xx)` tag ([08-Open-Decisions.md](08-Open-Decisions.md)). The palette and layouts are the **current implementation, not client-approved brand specs**; the system is staff-facing, so never add public accounts, announcements, online payments or blotter pages without client confirmation, and never put real resident data in screens, screenshots or demos.

## 1. Site map and navigation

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

**Sidebar:** Workspace (Dashboard, Activity Log) · Records and Documents (Records Management, Issuance Management) · Administration, System Administrator only (Officials, User Accounts, Management Reports, Backup and Restore). **User menu:** My Account, User Settings, Language, Logout. Staff see only their own activity; administrators see everyone's. Restricted routes show a friendly screen to Staff, but **that is usability, not security**: the backend enforces every protected operation ([05-Roles-Security-and-Privacy.md](05-Roles-Security-and-Privacy.md)).

## 2. Pages

All pages below are connected to the API. Printing and forms: [04-Documents-and-Printing.md](04-Documents-and-Printing.md); tables and columns: [09-Issuance-Form-Data-Map.md](09-Issuance-Form-Data-Map.md).

**Dashboard.** Header with the **Issue Document** button (opens `/issuances?new=1`; closing the dialog drops the query value). The **Period** filter sits in the "Document Issuances Over Time" card and drives the whole page; it opens on This Year (This Week runs Sunday to Saturday, one bar per day). Summary cards: issued this month, clearances expiring in 30 days, Barangay IDs expiring in 30 days, pending drafts. Quick Actions row (solid navy cards, light surface on hover; **no per-card colours**). Charts: issuances over time (period "Overall" shows one bar per month up to 24 months, then one per year) and by document type. **Population cards** (active residents, counts only, unaffected by the Period): Total Population, Households, Voters, Gender, Age Brackets, Population per Purok / Sitio, Civil Status, Sectoral Indicators; definitions in [10](10-Decisions-Already-Made.md) section 3. "Expiring IDs and Clearances" lists the 5 soonest (`MAX_EXPIRING` in `backend/app/api/routes/dashboard.py`) with a "Showing the 5 soonest of N" line, beside "Recent Activities". Use real database values only; never present invented figures as barangay statistics. Which reports and thresholds the office needs is still open (D-21).

**Records Management** (`/records`; the old `/barangay-ids` only redirects to `?view=barangay-ids`). Tabs: Residents, Archived, Barangay IDs, Import Masterlist (admin only).
- *Residents:* search (case, accents, commas and spaces ignored: `Pena`, `Delacruz`, `Dela Cruz, Juan` all match; `backend/app/core/search.py`, shared with History and IDs), status filter, server paging, profile with sectors and issuance history. The table shows an ID status badge, not the number. **Archive, never delete** (admin only). Adding a resident, or editing a name or birthdate, warns of a possible duplicate (amber box listing who matched, archived included; "Save anyway" confirms a namesake). Save buttons ignore a second click while a save runs.
- *Barangay IDs:* latest issued card per resident, search by name, ID number or reference, status filter, four counts. Admins get an **ID number series** card (prefix, next number, digits, year in number, yearly restart, automatic numbering; starts **off**): while on, staff cannot type a number, a resident keeps an existing number, and an admin override is logged. **No "Create Barangay ID" button**: IDs are issued in Issuance Management. **Renew** and **Replace card** open `/issuances?resident=<id>&type=BARANGAY_ID` (query values are removed when the dialog closes). No Print button until an ID card layout exists (D-44, D-45). Validity: one year, six months for new or renting residents (D-18).
- *Family & Sector:* sectors with active-resident counts, residents per sector, View profile. Family and Beneficiary cards stay disabled until the client lists the fields (D-20).
- *Import Masterlist:* four steps: choose a CSV or XLSX (10 MB, 30,000 rows) → map columns, date format, duplicate rule → preview (new / duplicate / problem counts, problem report CSV) → confirm, one transaction. Staged rows are deleted on import, cancel or after 24 hours. Missing streets show an amber box with "Add N streets and check again"; a plain check never changes the streets list. Known problem messages are translated in `src/lib/importProblems.ts`; the downloaded report stays English.

**Issuance Management.** Resident first, then type and purpose, then only the fields that document needs; drafts save automatically (a draft is not an issuance until issued). History: search by reference or resident, type and status filters, details dialog, Void (admin) and discard draft. Corrections need a reason and an audit entry; the original is never overwritten. **Issuance settings** (gear dialog): Printing setup (calibration) plus editable lists (Valid IDs, Sectors, Streets, Subdivisions, Tricycle associations, Purposes, Addressed offices, Educational attainment) for staff and admins alike. A purpose or street in use cannot be deleted; renaming changes existing labels and reports; addressed-office and education entries are suggestions only.

**Officials** (admin only). Separate from login accounts: add, edit, end term, reinstate; never deleted. Adding an official never creates an account. The New Issuance form reads the same list for signatories and witnesses.

**User Accounts** (admin only). Only an administrator creates accounts; no self-registration, no pending state (D-11). A new account starts with the fixed default password (`backend/app/core/security.py`, `frontend/src/config/site.ts`), shows a "Temporary password" badge, and the user is sent to `/change-password`, which blocks every other page until changed (D-12). Edit User can reset another account to the default; an admin cannot type another person's password.

**Activity Log.** Server-side filters, paging and module list; Staff only receive their own rows; titles shared with the Dashboard in `src/lib/activity.ts`. Never log passwords, tokens or unneeded resident data. Sign-ins and failed sign-ins are recorded (`auth.login`, `auth.login_failed`); denied permission attempts are not (D-24).

**Management Reports.** Summary cards (Documents Issued, Records Expiring, Masterlist Imports), reports by document type, purpose, expiring records (snapshot as of today), account activity, masterlist imports (latest 100), deaths. CSV is built in the browser from the loaded rows and stays English. Needs confirmed with the client (D-21).

**Backup and Restore** (admin only). Manual backups, real history, verify and download. Restore from the screen only checks a backup and shows the offline PowerShell command (type `RESTORE` to continue); the schedule is read-only and set on the server with `scripts\register-backup-task.ps1`. Details: [06](06-Architecture-and-Deployment.md), [11](11-Host-Checks.md).

**Footer and login.** Version, Dev Note, Terms of Use and Privacy Policy popups (the login page also has "About this system"). The legal text is a draft marked "Draft, pending barangay review" (D-38). `/welcome` only redirects to `/login` (D-27).

**Language.** English and Filipino; the Profile menu's Language item sets it, stored in `localStorage` (`app-language`), `<html lang>` follows; the app starts in English. Strings are in `frontend/src/i18n/en.json` and `fil.json` (`tests/i18n.spec.ts` keeps the keys equal). Stored values such as sex or civil status stay English in the database. Printed documents ignore the interface language. **The Filipino text is a draft; a Filipino speaker must review it before staff see it.**

**Notification bell.** One red numbered dot at the top-right (unread notices plus open reminders). The menu lists reminders first under "Needs your attention" (red = urgent: two-factor, backup tool missing; orange = soon: recovery questions an admin cannot postpone; green = optional), then the newest notices with "mark all as read". The list comes from the audit log filtered by role, refreshes about every 45 seconds, and follows the language in use. A small dark bubble left of the bell loops through reminders and new notices (about 4 s shown, 2.5 s hidden; stops while the menu is open; not drawn under reduced motion; under 640 px it is fixed under the header without an arrow). Test ids: `notification-bell`, `notification-badge`, `notification-teaser`, `notification-item`.

## 3. Visual style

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

## 4. UI patterns to reuse

- **Messages under inputs:** the message line always exists with a fixed height; only its text comes and goes, so nothing jumps. Use `FormMessage` (`components/ui/form.tsx`) or `components/Common/FieldError.tsx`, never a conditional `<p>`. `DateField` takes `message` and `messageId` and keeps a two-line (`min-h-8`) line; a form using it passes its message there. The login form keeps its own spacing (messages `absolute top-full`). Measure jumps as the distance between two boxes, not viewport positions.
- **Resident form rows** (Add/Edit Resident and the quick-add in New Issuance): first, middle, last name and suffix; birthdate, birth place, sex, civil status; house number, street, purok; resident since with "lived here since birth"; residency type and voter registration; emergency contact (name, address, phone) on one line. On phones every field takes its own row. A new field goes into one of these rows, not a flat grid; full-width blocks must not carry `col-span-*` inside these single-column sections.
- **Lookup list rows** (Streets, Tricycle associations): name and Rename/Delete icons stay on one line on phones; a row stacks only while being edited. Streets and associations refuse names that differ only by case, accents, spacing, punctuation or `St.`/`Street`.
- **Operator tools (no screen):** `python -m app.import_barangay_ids_cli <file> --user <admin e-mail>` (dry run first, `--commit` to save; existing ID numbers are never overwritten; one transaction) and `python -m app.duplicate_report_cli` (read-only counts, never a name; `--show` lists same-birthday groups on the admin's own screen only). Run both inside the backend container; see the docstrings. More rules per area: [13-What-the-Code-Depends-On.md](13-What-the-Code-Depends-On.md).
