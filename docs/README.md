# Documentation

Eight files, in reading order. Start with [07-Decisions.md](07-Decisions.md) before changing anything: its second half lists what the owner already decided and must not be reverted, and its first half lists what is still open.

| File | Covers | Read it when |
|---|---|---|
| [01-Project-and-Scope.md](01-Project-and-Scope.md) | Project, client, problem, scope, requirements, course schedule and deliverables | Before any task; after client talks |
| [02-Interface-and-Printing.md](02-Interface-and-Printing.md) | Document types, what each form prints, pre-printed overlay rules, calibration (sections 1–7); site map, pages, visual style, UI patterns (section 8) | Working on issuance, printing or the interface |
| [03-Security-and-Privacy.md](03-Security-and-Privacy.md) | Roles and access matrix, security controls, release checklist, privacy safeguards | Auth, permissions, data handling, releases |
| [04-Architecture-and-Deployment.md](04-Architecture-and-Deployment.md) | Stack, architecture, offline LAN install, backup and restore, packaging, daily startup | Planning or testing the office installation |
| [05-Developer-Guide.md](05-Developer-Guide.md) | Branching and releases, reviews, testing, migrations, local run, sample-data database, AI sandbox recipe (sections 1–10); **code rules a change must respect** (section 11) | Before development, a pull request, or changing an area of the code |
| [06-Database-Map.md](06-Database-Map.md) | Every issuance input mapped to its table and column; the schema authority | When the form or schema changes |
| [07-Decisions.md](07-Decisions.md) | **Open decisions** (`D-xx`) and **decisions already made** (`decision N`, do not revert) | **First**, before changing anything; after client or instructor talks |
| [08-Host-Checks-and-Testing.md](08-Host-Checks-and-Testing.md) | Step-by-step checks and result sheet for the barangay PC (A–H, result sheet); Instrument A test cases and Instrument B survey (I) | Installing or re-testing on the real host; Week 16 testing |

**Precedence if documents conflict:** the instructor's *Final Project Guide* → the signed Creative Brief → these documents.

**Documentation is preparation, not proof.** Nothing here proves a client-site installation, a verified deployment, client approval or a working feature unless it says so with evidence.

## Keeping the docs current

- Update the relevant file in the same pull request that changes a decision or workflow.
- When a decision is made, answer it in the open list of [07](07-Decisions.md), move the answer into the file it affects, and mark the row Closed. Add owner decisions to the "already made" half with the next number; put new code rules in [05](05-Developer-Guide.md) section 11. Decision and `D-xx` numbers never change.
- Prefer merging into an existing file over adding a new one. Keep long material (interview notes, mockups, test results, narrative reports) in its own working file or the final report appendices.
- Use plain English. Record only what the code or the next person still depends on, not verification narratives.
- Using an AI assistant: see [05](05-Developer-Guide.md) section 7. Never paste passwords, `.env` contents or real resident data.
