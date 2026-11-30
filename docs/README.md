# Documentation

Everything about the project lives in this folder. Start with [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md) before changing anything, and with [08-Open-Decisions.md](08-Open-Decisions.md) if you are unsure what is still unsettled.

| File | Covers | Read it when |
|---|---|---|
| [01-Project-and-Scope.md](01-Project-and-Scope.md) | Project, client, problem, scope, requirements, course schedule and deliverables, project-level decisions | Before any task; after client talks |
| [03-Design-and-UI.md](03-Design-and-UI.md) | Site map, page behaviour, visual style, UI patterns to reuse | Changing the interface |
| [04-Documents-and-Printing.md](04-Documents-and-Printing.md) | Document types, what each form prints, pre-printed overlay rules, calibration | Working on issuance or printing |
| [05-Roles-Security-and-Privacy.md](05-Roles-Security-and-Privacy.md) | Roles and access matrix, security controls, release checklist, privacy safeguards | Auth, permissions, data handling, releases |
| [06-Architecture-and-Deployment.md](06-Architecture-and-Deployment.md) | Stack, architecture, offline LAN install, backup and restore, packaging, daily startup | Planning or testing the office installation |
| [07-Developer-Guide.md](07-Developer-Guide.md) | Branching and releases, reviews, testing, migrations, local run, sample-data database, AI sandbox recipe | Before development or a pull request |
| [08-Open-Decisions.md](08-Open-Decisions.md) | Every undecided item (`D-xx`) with owner and deadline | After client or instructor talks |
| [09-Issuance-Form-Data-Map.md](09-Issuance-Form-Data-Map.md) | Every issuance input mapped to its table and column; schema authority | When the form or schema changes |
| [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md) | Decisions the owner already made, by topic (**do not revert**) | **First**, before changing anything |
| [11-Host-Checks.md](11-Host-Checks.md) | Step-by-step checks and result sheet for the barangay PC | Installing or re-testing on the real host |
| [13-What-the-Code-Depends-On.md](13-What-the-Code-Depends-On.md) | Rules a code change must respect, by area | Before changing an area of the code |
| [Testing-Instruments.md](Testing-Instruments.md) | Instrument A (test cases) and Instrument B (user survey) | Week 16 testing |

(Numbers 02, 12 and 14 are retired: their content moved into 01, 07 and 07. Decision and open-decision numbers never change.)

**Precedence if documents conflict:** the instructor's *Final Project Guide* → the signed Creative Brief → these documents.

**Documentation is preparation, not proof.** Nothing here proves a client-site installation, a verified deployment, client approval or a working feature unless it says so with evidence.

## Keeping the docs current

- Update the relevant file in the same pull request that changes a decision or workflow.
- When a decision is made, answer it in [08](08-Open-Decisions.md), move the answer into the file it affects, and mark the row Closed. Add owner decisions to [10](10-Decisions-Already-Made.md) with the next number; put new code rules in [13](13-What-the-Code-Depends-On.md).
- Prefer merging into an existing file over adding a new one; keep long material (interview notes, mockups, test results, narrative reports) in its own working file or the final report appendices.
- Use plain English. Record only what the code or the next person still depends on, not verification narratives.
- Using an AI assistant: see [07](07-Developer-Guide.md) section 7. Never paste passwords, `.env` contents or real resident data.
