# Phase 1 — Demo & Automated Testing Guide

> **Scope**: Multi-Tenant Organizational Masters (`M0`) & Full Employee Lifecycle (`M1`) — Masters Hub, Employee 360, AES-256-GCM Audited PII Vault, `ltree` Org Chart, 3-Stage Bulk Excel/CSV Import, Transfers, Confirmations, Promotions, PIPs, Resignations, Multi-Department Clearance & FnF Exit, Absconding Human-HR Safety Rule, English & Devanagari Hindi Letters, and Mobile Employee Self-Service (`/me`).

---

## 1. Prerequisites & Running the Stack Locally

Ensure PostgreSQL (`localhost:5432`) and Redis (`localhost:6379`) are running and `.env` is configured (see [phase-0-demo-and-testing.md](./phase-0-demo-and-testing.md)).

```bash
# 1. Apply Phase 0 + Phase 1 PostgreSQL migrations (43 new tenant tables + FORCE RLS)
pnpm db:migrate

# 2. Seed Indian states, FY 2026-27, tenant masters, 6 letter templates (incl. Hindi),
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
| Payroll Specialist (Org A) | `payroll@acme.local` | `L6` | `ORG` | Scoped Employee Directory (hides CXO), `pii.bank:unmask` (no `pii.govt_id:unmask`) |
| HR Executive (Org A) | `hr@acme.local` | `L5` | `ORG` | Scoped Directory (`L0`–`L4` + self; CXO & Payroll hidden by `FORCE RLS`), `pii.govt_id:unmask` ONLY (`bankAccount` denied `403`) |
| Line Manager (Org A) | `manager@acme.local` | `L3` | `SUBTREE` | `ltree` Subtree org chart & approvals only for direct/indirect reports |
| Employee (Org A) | `employee@acme.local` | `L1` | `SELF` | Mobile-first `/me` Self-Service: contact update, digital letter signature, own resignation, self subtree org chart |
| Org Admin (Org B) | `admin@globex.local` | `L7` | `ORG` | Strict cross-tenant isolation on all 28 master tables & all 15 lifecycle tables (`0` Acme rows) |

---

## 2. Automated Verification Commands

### A. Build, Typecheck, Lint & Unit Tests (100% Calc Engine & Contract Coverage)
```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

### B. Live PostgreSQL `FORCE RLS` Security Penetration Matrix (`13/13` Tests)
Connects directly as the least-privilege `hrms_app` (`NOBYPASSRLS`) role and proves:
- `RBAC-01` through `RBAC-10`: All Phase 0 9-Tier Rank Ceiling, Scope, Executive Comp Shield & Audit Log Immutability guarantees.
- `RBAC-11`: Cross-tenant `FORCE RLS` across Phase 1 master tables (`locations`, `departments`, `designations`, `letter_templates`, `notice_period_masters`, `contractors`).
- `RBAC-12`: Rank Ceiling `FORCE RLS` across Phase 1 employee-linked sub-tables (`employee_family_nominees`, `employee_confirmations`, `letter_issuances`).
- `RBAC-13`: Self-only isolation for `L1 Employee` across own confirmations, family, and issued letters.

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

> If port `3000` is occupied on your machine, you can point Playwright at any port with `E2E_WEB_URL=http://localhost:3001 pnpm test:e2e`.

---

## 3. Manual Interactive Demo Walkthrough (10 Minutes)

### Demo 1 — Multi-Tenant Masters Hub & Devanagari Hindi Templates (`/masters`)
1. Sign in as **`cxo@acme.local`** and open **Org Masters** (`/masters`).
2. Explore tabs: **Locations & Geo**, **Departments**, **Bands, Grades & Roles**, **HR Governance**, **Letter Templates**, and **Contractors**.
3. Under **Departments**, click **New Department** and create a new department (e.g. `SUPPLY_CHAIN` / `Supply Chain`).
4. Under **Letter Templates**, click **Preview** on the **Hindi (देवनागरी)** Absconding Notice template (`ABSCONDING_HI`) to inspect native UTF-8 rendering.
5. Sign out and sign in as **`admin@globex.local`** (Org B) -> open `/masters` -> confirm Acme's new department is completely invisible (**0 rows**).

### Demo 2 — Employee Onboarding, AES-256-GCM PII Vault & Duplicate Aadhaar Conflict (`/hr/employees`)
1. Sign in as **`cxo@acme.local`** and open **Employees** (`/hr/employees`).
2. Click **New Employee**, enter personal + org details plus a 12-digit Aadhaar, PAN, Bank Account & IFSC, and click **Onboard Employee**.
3. Click **New Employee** again with a different email but the **exact same Aadhaar number** -> observe the **`409 Conflict`** blind-index collision alert blocking duplicate enrollment.

### Demo 3 — Employee 360, Audited PII Unmask & Rank/Permission Denial (`/hr/employees/[id]`)
1. Click the newly onboarded employee to open **Employee 360**.
2. Open the **Encrypted PII Vault** tab -> confirm Aadhaar (`XXXX-XXXX-....`), PAN, and Bank Account are strictly **masked** by default.
3. Click **Audited Unmask**, select Aadhaar + PAN + Bank Account, enter a mandatory justification (e.g. `"Statutory KYC verification"`), and submit -> plaintext values appear inside the audited reveal banner.
4. Open **Security Audit** (`/admin/audit`) -> confirm `pii.unmasked` is at the top of the immutable log and click **Verify SHA-256 Chain** -> **`INTACT`**.
5. Sign in as **`hr@acme.local`** (`L5`) -> notice `ACME-0001` (CXO) and `ACME-0002` (Payroll) are completely hidden from `/hr/employees`, and attempting to unmask `bankAccount` returns **`403`** (`pii.bank:unmask` is segregated to Payroll/Org Admin).

### Demo 4 — `ltree` Interactive Org Chart & 3-Stage Bulk Excel/CSV Import
1. Open **Org Chart** (`/hr/org-chart`) -> inspect the hierarchical reporting tree and toggle **Scoped Org Tree** vs **My Subtree**. Confirm zero PII or compensation appears anywhere on the page.
2. Return to **Employees** (`/hr/employees`) -> click **Bulk Import**:
   - **Stage 1**: Download `.xlsx` sample OR click **Load Demo CSV (1 Valid + 1 Invalid)**.
   - **Stage 2**: Click **Stage 2: Validate & Preview** -> inspect exact row-level error report (`Valid: 1`, `Errors: 1`, `Row 3: Unknown departmentCode`).
   - **Stage 3**: Click **Stage 3: Commit 1 Valid Row(s)** -> verify the valid employee is created atomically with a tenant-scoped employee code.

### Demo 5 — Lifecycle Workflows, Segregation of Duties, Absconding Safety & Full FnF Exit (`/hr/lifecycle`)
1. Open **HR Lifecycle** (`/hr/lifecycle`):
   - **Transfers**: Create a Permanent Transfer for your demo employee and click **Approve** -> location/department and `ltree` `org_path` update atomically.
   - **Confirmations**: View seeded probation confirmation due for `ACME-0007` with **Confirm** / **Extend +30d** controls.
   - **Absconding**: Log an absconding case and click **+5 Days** -> confirm the Hard Safety Rule never auto-terminates an employee without explicit HR decision, then click **Returned**.
   - **Resignations → Clearances & FnF**: Approve a resignation via **HR Approve** (auto-spawns 4 departmental clearance sign-offs: Reporting Manager, IT & Access Control, Finance & Payroll, Human Resources) -> switch to **Clearances & FnF**, click **Clear** on all 4 departments -> click **Complete FnF & Exit** -> employee transitions to `exited`, all sessions are revoked, and a **Relieving Letter** is auto-issued under **HR Letters**.

### Demo 6 — Mobile Employee Self-Service & Digital Letter Signature (`/me` at `390px`)
1. Resize browser to **390×844** (iPhone viewport) and sign in as **`employee@acme.local`** (`L1`).
2. Tap **Profile** in the fixed bottom navigation bar -> verify **zero horizontal overflow**.
3. Update personal/emergency details and click **Save Details**.
4. Under **My HR Letters**, tap **Review & Sign** on the seeded Appointment Letter (`ACME-LTR-0001`), verify the typed legal name signature, and tap **Acknowledge & Digitally Sign Letter** -> status updates to **`acknowledged`**.
