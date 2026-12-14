# Phase 1 — Demo & Automated Testing Guide

> **Scope**: Multi-Tenant Organizational Masters (`M0`) & Full Employee Lifecycle (`M1`) — Masters Hub, Employee 360, AES-256-GCM Audited PII Vault, `ltree` Org Chart, 3-Stage Bulk Excel/CSV Import, Transfers, Confirmations, Promotions, PIPs, Resignations, Multi-Department Clearance & FnF Exit, Absconding Human-HR Safety Rule, English & Devanagari Hindi Letters, and Mobile Employee Self-Service (`/me`).

---

## 1. Prerequisites & Running the Stack Locally

Ensure PostgreSQL (`localhost:5432`) and Redis (`localhost:6379`) are running and `.env` is configured (see [phase-0-demo-and-testing.md](./phase-0-demo-and-testing.md)).

```bash
# 1. Apply Phase 0 + Phase 1 PostgreSQL migrations (1 global + 43 tenant-scoped tables + FORCE RLS)
pnpm db:migrate

# 2. Seed Indian states, FY 2026-27, tenant masters, 6 letter templates (incl. Devanagari Hindi),
#    and Org A (Acme Enterprise) + Org B (Globex Corporation) personas
pnpm db:seed

# 3. Start API (4000), BullMQ Worker, and Web App (3000)
pnpm dev
```

- **Web App**: `http://localhost:3000`
- **API Swagger Docs**: `http://localhost:4000/api/docs`

All seeded demo personas use password **`Admin@12345!`**:

| Persona | Email | Rank | Scope | What Phase 1 Lets You Verify |
|---|---|---|---|---|
| CXO / Org Admin (Org A) | `cxo@acme.local` | `L7` | `ORG` | Full Masters CRUD, Employee Onboarding, Audited PII Unmask (Aadhaar/PAN/Bank), Org Chart, Bulk Import, All Lifecycle Workflows & FnF |
| Payroll Specialist (Org A) | `payroll@acme.local` | `L6` | `ORG` | Scoped Employee Directory (hides CXO), `pii.bank:unmask` ONLY (`aadhaar`/`pan` denied `403`) |
| HR Executive (Org A) | `hr@acme.local` | `L5` | `ORG` | Scoped Directory (`L0`–`L4` + self; CXO & Payroll hidden by `FORCE RLS`), `pii.govt_id:unmask` ONLY (`bankAccount` denied `403`) |
| Line Manager (Org A) | `manager@acme.local` | `L3` | `SUBTREE` | `ltree` Subtree org chart & approvals only for direct/indirect reports |
| Employee (Org A) | `employee@acme.local` | `L1` | `SELF` | Mobile-first `/me` Self-Service: contact update, digital letter signature, own resignation, self subtree org chart |
| Org Admin (Org B) | `admin@globex.local` | `L7` | `ORG` | Strict cross-tenant isolation on all 28 master tables & all 15 employee-linked lifecycle tables (`0` Acme rows) |

---

## 2. Automated Verification Commands

### A. Build, Typecheck, Lint & Unit Tests (`100%` Calc Engine & Contract Coverage)
```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

### B. Live PostgreSQL `FORCE RLS` Security Penetration Matrix (`13/13` Tests)
Connects directly as the least-privilege `hrms_app` (`NOBYPASSRLS`) role and proves:
- **10 Phase 0 foundational & security tests**: `NOBYPASSRLS` enforcement, fail-closed unset context, `RBAC-01/02` (L1 self-only), `RBAC-03` (L2 site scope), `RBAC-04` (L3 `ltree` subtree), `RBAC-05` (L5 HR rank ceiling), `RBAC-06` (Executive Compensation Shield), `RBAC-07` (Cross-tenant isolation), `RBAC-08` (Immutable audit logs `42501`), and L7/L8 rank check.
- **`RBAC-11`**: Cross-tenant `FORCE RLS` across Phase 1 master tables (`locations`, `departments`, `designations`, `letter_templates`, `notice_period_masters`, `contractors`).
- **`RBAC-12`**: Rank Ceiling `FORCE RLS` across Phase 1 employee-linked sub-tables (`employee_family_nominees`, `employee_confirmations`, `letter_issuances`) plus `0`-row illegal cross-rank `UPDATE`.
- **`RBAC-13`**: Self-only isolation for `L1 Employee` across own confirmations, family, and issued letters.

```bash
pnpm test:security
```

### C. Full-Stack Chrome Playwright E2E Suite (`14/14` Tests — Phase 0 + Phase 1)
Keep `pnpm dev` running in one terminal, then execute:

```bash
# Headless Chrome (fast CI verification)
pnpm test:e2e

# Watch Chrome click through every workflow live!
pnpm test:e2e:headed

# Interactive Playwright UI inspector
pnpm test:e2e:ui
```

> **If port `3000` is already in use on your machine**: start the API with `WEB_BASE_URL=http://localhost:3001` (so CORS allows port `3001`), start Next.js on port `3001`, and run Playwright with `E2E_WEB_URL=http://localhost:3001 pnpm test:e2e`.

---

## 3. Manual Interactive Demo Walkthrough (10 Minutes)

### Demo 1 — Multi-Tenant Masters Hub & Devanagari Hindi Templates (`/masters`)
1. Sign in as **`cxo@acme.local`** and open **Org Masters** (`/masters`).
2. Explore tabs: **Locations & Geo**, **Departments**, **Bands, Grades & Roles**, **HR Governance**, **Letter Templates**, and **Contractors**.
3. Under **Departments**, click **New Department** and create a new department (e.g. `SUPPLY_CHAIN` / `Supply Chain`).
4. Under **Letter Templates**, click **Preview** on the **Hindi (देवनागरी)** Absconding Warning Notice (`ABSCONDING_HI`) to inspect native UTF-8 rendering.
5. Sign out and sign in as **`admin@globex.local`** (Org B) → open `/masters` → **Departments** → confirm Acme's new department is completely invisible (**0 rows**).

### Demo 2 — Employee Onboarding, AES-256-GCM PII Vault & Duplicate Aadhaar Conflict (`/hr/employees`)
1. Sign in as **`cxo@acme.local`** and open **Employees** (`/hr/employees`).
2. Click **New Employee**, enter personal + org details (e.g. `Kiran Verma`) plus a 12-digit Aadhaar, PAN, Bank Account & IFSC, and click **Onboard Employee**.
3. Click **New Employee** again with a different email but the **exact same Aadhaar number** → observe the **`409 Conflict`** blind-index collision alert blocking duplicate enrollment.

### Demo 3 — Employee 360, Audited PII Unmask & Rank/Permission Denial (`/hr/employees/[id]`)
1. Click the newly onboarded employee to open **Employee 360**.
2. Open the **Encrypted PII Vault** tab → confirm Aadhaar (`XXXX-XXXX-....`), PAN, and Bank Account are strictly **masked** by default.
3. Click **Audited Unmask**, check Aadhaar + PAN + Bank Account, enter a mandatory justification (e.g. `"Statutory KYC verification"`), and click **Unmask & Audit Log** → plaintext values appear inside the audited reveal banner.
4. Open **Security Audit** (`/admin/audit`) → confirm `pii.unmasked` is at the top of the immutable log and click **Verify SHA-256 Chain** → **`Integrity check: INTACT`**.
5. Sign out and sign in as **`hr@acme.local`** (`L5`):
   - Open **Employees** (`/hr/employees`) → verify `ACME-0001` (CXO) and `ACME-0002` (Payroll) are completely hidden by PostgreSQL `FORCE RLS`.
   - Open any visible employee (e.g. `ACME-0007`) → **Encrypted PII Vault** → **Audited Unmask** → check **Bank Account Number**, enter a reason, and submit → observe the **`403`** permission error (`Missing permission pii.bank:unmask`, segregated to Payroll/Org Admin).

### Demo 4 — `ltree` Interactive Org Chart & 3-Stage Bulk Excel/CSV Import
1. Sign in as **`cxo@acme.local`** and open **Org Chart** (`/hr/org-chart`) → inspect the hierarchical reporting tree and toggle **Scoped Org Tree** vs **My Subtree**. Confirm zero PII or compensation appears anywhere on the page.
2. Return to **Employees** (`/hr/employees`) → click **Bulk Import**:
   - **Stage 1**: Download `.xlsx` sample OR click **Load Demo CSV (1 Valid + 1 Invalid)**.
   - **Stage 2**: Click **Stage 2: Validate & Preview** → inspect exact row-level error report (`Total: 2`, `Valid: 1`, `Errors: 1`, `Row 3 (departmentCode): Unknown departmentCode`).
   - **Stage 3**: Click **Stage 3: Commit 1 Valid Row(s)** → verify the valid employee is created atomically with a new tenant-scoped employee code.

### Demo 5 — Lifecycle Workflows, Absconding Safety Rule & Full FnF Exit (`/hr/lifecycle`)
1. Stay signed in as **`cxo@acme.local`** and open **HR Lifecycle** (`/hr/lifecycle`):
   - **Transfers**: Click **New Transfer**, select your Demo 2 employee (`Kiran Verma`), submit, and click **Approve** → status becomes `completed` and location/department/`org_path` update atomically.
   - **Confirmations**: View seeded probation confirmation due for `ACME-0007` with **Confirm** / **Extend +30d** controls.
   - **Promotions & PIPs**: Nominate a promotion under **Promotions** or initiate a PIP under **PIPs** (note: Segregation of Duties blocks any actor from creating/approving a workflow for themselves with `403 SELF_APPROVAL_FORBIDDEN`).
   - **Absconding**: Click **Log Absconding** for your Demo 2 employee, then click **+5 Days** → confirm the Hard Safety Rule never auto-terminates an employee without explicit HR decision (once `stage` reaches `hr_review`, an explicit **HR Terminate** button appears), then click **Returned** to restore active status.
   - **Resignations → Clearances & FnF**:
     1. Under **Resignations**, click **Log Resignation**, select your Demo 2 employee (avoid exiting seeded demo personas!), pick a reason & relieving date, and submit.
     2. Click **HR Approve** on that row → status becomes `hr_approved` and **4 departmental clearances** are auto-spawned (`Reporting Manager`, `IT & Access Control`, `Finance & Payroll`, `Human Resources`).
     3. Switch to **Clearances & FnF**, click **Clear** on all 4 departments, then click **Complete FnF & Exit** → employee transitions to `exited`, all auth sessions are revoked, and a **Relieving Letter** is auto-issued under **HR Letters**.

### Demo 6 — Mobile Employee Self-Service & Digital Letter Signature (`/me` at `390px`)
1. Resize browser to **390×844** (iPhone viewport) and sign in as **`employee@acme.local`** (`L1`).
2. Tap **Profile** in the fixed bottom navigation bar → verify **zero horizontal overflow**.
3. Update personal/emergency contact details and tap **Save Details** → confirm `"Contact & emergency details saved."`.
4. Under **My HR Letters**, tap **Review & Sign** on the seeded Appointment Letter (`ACME-LTR-0001`), verify the typed legal name signature, and tap **Acknowledge & Digitally Sign Letter** → status updates to **`acknowledged`**.
   > *Note*: If you already ran `pnpm test:e2e`, `ACME-LTR-0001` will already be `acknowledged` (showing **View**). To test live signing again, issue a fresh Appointment or Promotion letter to `ACME-0007` from `/hr/lifecycle` → **HR Letters** → **Issue Letter**.
