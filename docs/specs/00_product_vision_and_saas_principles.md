# 00 — Product Vision, Multi-Tenant SaaS Principles & Scope Charter

> [!IMPORTANT]
> **Product Motive & Ownership:** This platform (**HRMS v2** — final commercial product name configurable/rebrandable) is a **brand-new, independently owned, multi-tenant B2B SaaS Human Resource Management System** engineered from scratch to be licensed, deployed, and white-labeled for **any organization** across industries (retail chains, corporate offices, manufacturing, logistics, technology, healthcare, and multi-branch enterprises).
>
> It draws functional inspiration and domain completeness from real-world enterprise retail HRMS workflows while **eliminating 100% of single-client hardcoding, legacy framework bloat, security gaps, and out-of-scope module sprawl**. Every business rule is designed to be **generic, tenant-configurable, and industry-standard**.

---

## 1. Core Product Identity & Commercial Goals

| Dimension | Strategic Mandate |
|---|---|
| **Commercial Model** | Generic B2B SaaS / Enterprise-licensable product deployable as **Shared Multi-Tenant SaaS** (Row-Level Security isolated per `organization_id`) or **Dedicated Single-Tenant Cloud / VPC** from the exact same codebase. |
| **Brand & White-Labeling** | Zero hardcoded customer names, logos, email domains, colors, or statutory IDs. Every tenant configures its own brand logo, color tokens, custom domain / careers subdomain, sender email/SMS identity, letter headers/footers, and terminology labels. |
| **Engineering Philosophy** | Clean-room greenfield architecture: Next.js 15 App Router + Tailwind v4 + shadcn/ui PWA frontend, NestJS + Fastify modular monolith API, BullMQ workers, pure deterministic `packages/calc-engine`, PostgreSQL 16 with native Row-Level Security (RLS), and Redis 7. |
| **Security Posture** | Zero-trust 9-tier Role Rank Hierarchy (`L0`–`L8`) + ABAC + PostgreSQL RLS + AES-256-GCM PII Vault so **no lower-rank role can ever view, enumerate, or mutate higher-rank or cross-tenant data**. |
| **Self-Contained Documentation** | Together, `docs/blueprint/` (architecture, security, UI, QA) and `docs/specs/` (data dictionary, formulas, Excel/report contracts, integrations, PDFs, seeds) provide **100% of the specification needed to build production from scratch** with zero dependency on external reference codebases. |

---

## 2. Strict Locked Module Scope (No Scope Creep)

The product is **permanently locked** to **Core Platform + 5 Core HR Modules**. No extra modules are built, stubbed, or cross-referenced — even where legacy systems coupled to them.

```mermaid
flowchart LR
    M0["M0: Core Platform, Auth, White-Label Masters & Zero-Trust RBAC/RLS"]
    M1["M1: Employee Lifecycle (Master, Org Tree, Transfers, Confirm, Promote, PIP, Exit/FnF, Letters)"]
    M2["M2: Attendance & Leave (Biometric + PWA Geofence/Face, Shifts, Roster, Sandwich, Leave Ledger, Comp-Off)"]
    M3["M3: Payroll & Reimbursements (Templates, Pay Structures, Monthly Runs, Statutory PF/ESI/LWF/PTAX, Disbursal)"]
    M4["M4: Income Tax (Old vs New 115BAC, Declarations, Proof Review, Variable Pay TDS Carving, 24Q/Form 16)"]
    M5["M5: Recruitment & Onboarding (Seat Budget, Requisitions, ATS, Careers Portal, Interviews, Offers, BGV, Pre-Joining)"]

    M0 --> M1 & M2 & M3 & M4 & M5
    M1 --> M2 & M3 & M4
    M2 --> M3
    M3 <--> M4
    M5 -->|"Atomic Hire Transaction"| M1
    M5 -->|"Initial Pay Structure"| M3
```

### Explicitly Out of Scope (Permanently Excluded)
The following domains are **strictly excluded** and must have **zero tables, zero API calls, and zero hidden dependencies** inside M0–M5:
- Overtime (standalone module)
- Performance Management System (PMS / Goals / Competency Ratings)
- Tour / Travel Expense Claims (standalone module)
- Claim Expenses / Reimbursement outside Payroll Flexi-Benefits
- Academy / LMS / External Training Platforms
- Warehouse / Store Productivity Tracking
- Asset Management / Inventory
- Task Management / Ticketing / Checklists (standalone modules)
- Rewards & Recognition (R&R)
- Announcements / Internal Chat / D2C Support / E-Commerce (Shopify)

> [!NOTE]
> **Self-Contained Functional Equivalents Inside Locked Modules:**
> - **Business Travel / On-Duty Attendance**: Handled purely as a standard attendance request type (`on_duty` / `business_travel`) inside **M2 Attendance** (affecting attendance status only — no travel expense claims).
> - **Hourly Overtime & Extra Working Days**: Handled cleanly inside **M2 Attendance** (EWD → Comp-Off / Paid / Adjust-Absent) and **M3 Payroll** (hourly `overtime_applicable` multiplier computed directly from verified attendance hours) — no separate Overtime module.
> - **Onboarding & Exit Checklists**: Self-contained tables inside **M5 Recruitment** (`onboarding_checklists`) and **M1 Employee** (`employee_clearances`) — zero dependency on an external Task module.
> - **Auto-Promotions**: Driven by self-contained criteria in **M1 Employee** (tenure in grade/designation, optional built-in `promotion_assessments`, zero active PIPs, attendance compliance) — zero dependency on an external PMS or Academy module.

---

## 3. Multi-Tenant Generic SaaS Design Principles

Every engineering decision across M0–M5 must obey these 8 rules:

1. **Tenant-First Data Isolation**: Every domain table carries `organization_id UUID NOT NULL` with PostgreSQL `FORCE ROW LEVEL SECURITY`. A tenant onboarding wizard provisions default roles, starter statutory masters, and org settings in a single transaction.
2. **Configurable Org & Geography Terminology**: The canonical 4-level location hierarchy is **`regions → areas → clusters → locations`** (with `location_type IN ('headquarters', 'branch', 'store', 'warehouse', 'remote', 'site')`), and tenants can customize display labels (e.g., Retail: `Region / Area / Cluster / Store`; SaaS/Corporate: `Geography / Country / City / Office`; Manufacturing: `Division / State / Zone / Plant`) in `organization_settings.hierarchy_labels`.
3. **Database-Driven Policy Settings (Zero Hardcoded Business Constants)**: Thresholds like EWD minimum hours, leave apply window days, marriage/bereavement leave limits, face-match cosine threshold, absconding escalation day milestones, notice period defaults, and HR escalation email addresses live in **`organization_settings`** / **`leave_policies`** / **`hr_policies`** — never in `.env` files or source constants.
4. **Feature Flags & Plan Entitlements per Tenant**: Modules (`attendance_biometric`, `attendance_face_punch`, `reimbursements`, `income_tax`, `recruitment`, `offroll_workforce`, `ai_ats_scoring`, `bgv_integration`, `assessment_integration`) are toggled per organization in `organization_features` so customers only see and pay for enabled capabilities.
5. **Extensible Tenant Custom Fields (No Client-Specific Columns)**: Instead of baking single-client columns into core tables or reports, tenants define typed custom attributes (`employee_meta_fields`) that flow cleanly into Employee profiles, Custom Reports, and optional Salary Register appendix columns.
6. **Pluggable External Adapters**: Every external service (Biometric DB/Webhook, Email, SMS, Object Storage, Geocoding, BGV/KYC, Assessments, Video Meetings, AI LLM) sits behind a clean TypeScript interface with per-tenant encrypted credentials stored via KMS envelope encryption — never global hardcoded vendor lock-in.
7. **Effective-Dated Statutory & Policy Versioning**: All tax slabs, PF/ESI ceilings, PTAX slabs, LWF rules, minimum wages, shifts, leave policies, and pay structures carry `effective_from` / `effective_to` dates so regulatory changes (e.g., annual Union Budget tax updates) require **zero code deployments** and never corrupt historical payroll/tax audits.
8. **Clean-Room IP & Code Hygiene**: Zero legacy framework idioms (`DbService`, `alsoUpdateIn`, `AsyncLocalStorage` globals, `react-native-web`), zero client-specific strings, and strict English + Unicode (including Devanagari & regional script PDF rendering) localization support.

---

## 4. Legacy Logic Audit & Modernization Register (What We Intentionally Fix)

During forensic analysis of legacy enterprise HRMS implementations, **18 specific flaws, hardcodes, and awkward behaviors** were identified. In this greenfield product, we **deliberately replace** every single one with cleaner business-standard logic:

| # | Legacy Flaw / Client Hardcode | Why It Is Off / Unsuitable for Generic SaaS | New Clean SaaS Design |
|---|---|---|---|
| 1 | **Inverted Geography Naming** (`Zone` = Region, `Region` = Area, deprecated `Store` alongside `Location`) | Confuses developers, reports, and non-retail customers | Clean canonical schema `regions → areas → clusters → locations` + tenant-customizable UI labels (`hierarchy_labels`) |
| 2 | **Hardcoded Leave Type ObjectId (`OFF_DAY_LEAVE_TYPE_ID`)** | Breaks in any new database or tenant where IDs differ | Boolean policy flag `leave_types.is_off_day_leave` + canonical `leave_types.system_code` (`CL`, `SL`, `EL`, `COF`, `LWP`, `MRL`, `BL`, `OFF`) |
| 3 | **Hardcoded Client-Specific Columns in Salary Register** | Single-client reporting fields baked into core payroll code | Generic `employee_meta_fields` + configurable `salary_register_extra_columns` per tenant |
| 4 | **Hardcoded Client Emails & Dev Redirects** | Leaks emails or breaks notifications for other customers | Tenant `notification_config` (sender name/email, HR escalation groups) + global `EMAIL_SANDBOX_MODE` interceptor for non-prod envs |
| 5 | **Hardcoded Policy Numbers in Code/Env** (`EWD_MIN_WORKING_MINUTES = 300`, `LEAVE_APPLY_WINDOW_DAYS = 15`, `MARRIAGE_LEAVE_MAX_DAYS = 7`, `ABSCONDING_DAY_5/7/10/14/16`) | Different companies have completely different HR & absconding policies | All moved into tenant-editable `leave_policies`, `attendance_policies`, and `absconding_policies` tables with sensible defaults |
| 6 | **Auto-Promotion Coupled to External PMS & Academy** | Fails when PMS/Academy modules are not part of the product | Self-contained eligibility engine in M1: `min_months_in_grade`, `min_months_in_designation`, optional built-in `promotion_assessments`, `require_no_active_pip`, and `min_attendance_pct` |
| 7 | **Onboarding Checklist Coupled to External Task Module** | Creates phantom dependency on a non-existent `task` service | Self-contained `onboarding_checklist_instances` & `onboarding_checklist_items` owned natively by M5 with direct assignee notifications |
| 8 | **Overtime Module Writing Directly to Attendance & Payroll** | Breaks encapsulation and leaves dangling hooks when Overtime is out of scope | Clean separation: M2 Attendance tracks worked hours + EWD (Paid / Comp-Off / Adjust-Absent); M3 Payroll computes hourly OT directly from verified worked hours if contract has `overtime_applicable = true` |
| 9 | **Income Tax Buried Inside Payroll Module** (empty standalone repos) | Bloats Payroll, prevents independent tax updates and clean separation of duties | Dedicated first-class **M4 Income Tax** module exposing a strict `TaxProviderInterface` (`getMonthlyTdsForPayroll`, `carveVariablePayTds`) to M3 |
| 10 | **Salary Calculator Duplicated in `hremployee` & `payroll`** | Creates drift between Offer Letter CTC previews and actual Monthly Payroll | Single pure deterministic **`packages/calc-engine`** used identically by Offer Preview (M5), Pay Structure Builder (M3), Promotion Preview (M1), and Monthly Payroll Runs (M3) |
| 11 | **10-Collection `alsoUpdateIn` Synchronous Fan-Out** | Slow saves, partial update drift, 60s MongoDB transaction failures | Single normalized PostgreSQL `employees` source-of-truth table with ACID foreign keys — zero duplicated employee collections |
| 12 | **Mutable Leave Balance Counters** | Race conditions allow concurrent leave requests to overdraw balances | Immutable **Double-Entry `leave_ledger_entries`** with `SELECT ... FOR UPDATE` row locking and deterministic running balance |
| 13 | **No Role Rank Ceiling (Opt-in RBAC on only 7/220 models)** | Lower roles can read/export CXO salaries, PAN, Aadhaar, and HR files | Mandatory **9-Tier Role Rank (`L0`–`L8`)** + Global Deny-by-Default RBAC + ABAC + PostgreSQL `FORCE RLS` + Executive Comp Shield |
| 14 | **Plaintext Aadhaar, PAN, Bank Account & Face Embeddings** | Massive DPDP / privacy & breach exposure | Dedicated `employee_pii_vault` with KMS envelope **AES-256-GCM** encryption + **HMAC-SHA256** blind indexes for deduplication/conflict checks |
| 15 | **Unmonitored Detached `setImmediate` Jobs & Single-Pod Crons** | Pod restarts silently drop payroll runs & bulk payslip emails | Durable **BullMQ** queues with idempotency keys, SSE live progress tracking, retries, and dead-letter queues |
| 16 | **`html-pdf` (Deprecated PhantomJS) & LibreOffice Hacks** | Crashes, memory leaks, poor CSS layout, broken Unicode/Hindi rendering | Pooled **Playwright Chromium PDF Worker** with embedded `Noto Sans` + `Noto Sans Devanagari` fonts + clean Handlebars/HTML templates |
| 17 | **Fixed `1000px` Modals & `react-native-web` Mobile Bloat** | Broken smartphone UX, 5s+ LCP, disabled TypeScript/React checks | Pure Next.js 15 + Tailwind v4 + shadcn/ui + Adaptive Table/Cards + Slide-Over/Bottom Sheets + Offline-Resilient PWA (`Lighthouse >= 95`) |
| 18 | **Hardcoded Single-Format Bank Sheet & Rigid Tax Year** | Every customer uses a different corporate bank (HDFC/ICICI/SBI/Axis) and Indian tax slabs evolve yearly | Configurable **Bank Export Template Mapper** (with default NEFT/RTGS standard template) + 100% DB-driven FY Tax Slabs/Rebates/Surcharges |

---

## 5. Complete `docs/specs/` Implementation Suite Index

Together with `docs/blueprint/00..08.md`, these 6 specification files make `hrms-v2` **100% self-contained**:

| # | Specification Document | Contents |
|---|---|---|
| **00** | `00_product_vision_and_saas_principles.md` *(this file)* | Commercial SaaS motive, locked M0–M5 scope, exclusions, 8 SaaS principles, 18 legacy-to-modern design upgrades |
| **01** | `01_complete_data_dictionary.md` | Complete PostgreSQL 16 table & field dictionary across M0–M5 (columns, types, enums, constraints, indexes, PII vault, RLS notes) |
| **02** | `02_calc_engine_and_business_rules.md` | Exact mathematical formulas, precedence, rounding, state machines & edge cases for CTC, Payroll, Statutory, Reimbursements, Income Tax, Attendance/Sandwich/Leave, HR Lifecycle & Recruitment |
| **03** | `03_excel_imports_and_reports_spec.md` | Exact column layouts, validation rules & multi-sheet formats for every Bulk Excel Import and every Statutory/Bank/HR/Attendance/Recruitment Report |
| **04** | `04_integrations_biometric_crons_and_config.md` | Pluggable Biometric MSSQL/Webhook connector, MediaPipe Face+Geofence PWA spec, Email/SMS/Geo/Storage/KYC/Assessment/AI adapters, all BullMQ crons, and Platform Env vs Tenant Config split |
| **05** | `05_pdf_templates_and_seed_catalog.md` | Exact layouts & variable contracts for all 13 PDF documents (+ Form 16 Part B), starter SaaS seed catalog (Roles/Permissions, Salary Components, Leave Types, Tax Heads/Slabs, Statutory Starter Rates), and static font/ML asset blueprint |
