# 02 — System Architecture & PostgreSQL Database Design

> [!IMPORTANT]
> **Core Architectural Shift:** Replace 20+ fragmented git-submodule MongoDB apps and the unsafe generic `/api/db` proxy with a **strictly typed Modular Monolith + Async Worker Architecture** backed by **PostgreSQL 16 (with native Row-Level Security)** and **Redis/BullMQ**. Every module enforces clear domain boundaries so it ships rapidly today and can extract into independent microservices later without schema rewrites.

---

## 1. High-Level Runtime Architecture

```mermaid
flowchart TD
    subgraph Client["Client Layer (Mobile-First Responsive Web & PWA)"]
        Browser["Mobile / Desktop Browser (PWA + Serwist SW + IndexedDB Offline Queue)"]
    end

    subgraph Edge["Edge & Web Tier"]
        CDN["CDN / WAF (Cloudflare / CloudFront + DDoS + Bot Protection)"]
        Web["Next.js 15 App Router (SSR / RSC + Edge Auth Middleware + Static Assets)"]
    end

    subgraph API["Application Tier (Horizontally Scalable Stateless Pods)"]
        GW["NestJS + Fastify API Pods (Strict REST / OpenAPI 3.1 + Zod DTOs + RBAC/ABAC Guards)"]
        SSE["Realtime Gateway (SSE / WebSocket via Redis Pub/Sub for Job Progress & Notifications)"]
    end

    subgraph Workers["Async Worker Tier (BullMQ Dedicated Pods)"]
        WPay["Payroll & Tax Batch Worker (Deterministic Calc Engine)"]
        WPdf["PDF & Excel Worker (Playwright Chromium Pool + ExcelJS + Noto Devanagari)"]
        WInt["Integration & Cron Worker (MSSQL Biometric Sync, Email/SMS, SpringVerify, Xobin, Crons)"]
    end

    subgraph Data["Data & Storage Tier"]
        PG["PostgreSQL 16 Primary (ACID + RLS + ltree + GiST + Partitioned Logs)"]
        PGR["PostgreSQL 16 Read Replica (Heavy Reports & Dashboards)"]
        Redis["Redis 7 Cluster (Distributed RBAC Cache, Session Denylist, Rate Limits, BullMQ)"]
        S3["Private S3 / Object Storage (KMS Encrypted + ClamAV Scan + Short-Lived Presigned URLs)"]
    end

    Browser --> CDN --> Web
    Web -->|"HttpOnly Cookies / Typed Fetch"| GW
    Browser -->|"Realtime Progress"| SSE
    GW -->|"RLS-Scoped Tx (PgBouncer)"| PG
    GW -->|"Read-Only Reports"| PGR
    GW <--> Redis
    GW --> S3
    GW -->|"Enqueue Jobs"| Redis
    Redis --> WPay & WPdf & WInt
    WPay & WPdf & WInt --> PG
    WPdf & WInt --> S3
    WPay & WPdf -->|"Progress Events"| SSE
```

### Why Modular Monolith (NestJS + Fastify) Over Microservices on Day 1?

1. **Zero Distributed-Transaction Pain for Payroll & Onboarding**: Converting a `Candidate → Employee + User + Initial Pay Structure + Shift + Leave Ledger` or running `Monthly Payroll → Arrears + Reimbursement Payout + Income Tax TDS` executes inside a **single PostgreSQL ACID transaction** (eliminating the legacy `alsoUpdateIn` 10-collection fan-out completely).
2. **Strict Module Encapsulation**: Each module (`core`, `hremployee`, `attendance`, `payroll`, `income-tax`, `recruitment`) exposes only a typed **Public Facade Service** (`index.ts`) enforced by ESLint boundary rules (`eslint-plugin-boundaries`). Direct cross-module table writes are forbidden.
3. **Separate Compute Profiles**: Interactive HTTP traffic runs on lightweight Fastify pods, while CPU/memory-heavy tasks (10,000-employee payroll batches, Playwright PDF rendering, Excel exports, MSSQL biometric sync) run in autoscaled **BullMQ Worker pods**—never starving user requests.

---

## 2. Monorepo Structure (Turborepo + pnpm)

```text
hrms-platform/
├── apps/
│   ├── web/                     # Next.js 15 (App Router, React 19, Tailwind v4, shadcn/ui, PWA)
│   ├── api/                     # NestJS + Fastify HTTP API + OpenAPI 3.1 generator
│   └── worker/                  # BullMQ workers (payroll, tax, pdf, excel, import, crons, biometric)
├── packages/
│   ├── db/                      # Drizzle ORM schemas, SQL migrations, PostgreSQL RLS policies, seeds
│   ├── calc-engine/             # Pure zero-IO deterministic engines (Payroll, PF/ESI/LWF/PTAX, Income Tax, Leave/Sandwich)
│   ├── security/                # Role Rank constants, Permission Catalog, ABAC Policy Engine, Field Encryption/Masking
│   ├── contracts/               # Shared Zod schemas, DTOs, Error codes, OpenAPI-generated typed client
│   ├── ui/                      # Shared accessible design system (shadcn/ui wrappers, AdaptiveTable, FilterBar, SheetForm)
│   └── testing/                 # Testcontainers PostgreSQL harness, 9-Role RBAC test fixtures, factories
├── infra/
│   ├── docker/                  # Multi-stage minimal Alpine/Distroless Dockerfiles
│   └── k8s/                     # Helm charts, HPA, PDB, NetworkPolicies, ExternalSecrets
└── turbo.json
```

> [!TIP]
> **Pure `packages/calc-engine`:** Isolating all Payroll, Statutory (PF/ESI/LWF/PTAX/NPS), Income Tax (Old vs New 115BAC, HRA, Surcharge, Marginal Relief, Variable Pay TDS Carving), and Attendance/Leave/Sandwich formulas into a zero-database, zero-HTTP TypeScript package using integer **paise** (`bigint` / `decimal.js`) allows running **5,000+ unit & property-based tests in < 2 seconds** and guarantees identical calculation results in previews, dry runs, and final payroll batches.

---

## 3. PostgreSQL 16 Normalized Relational Data Model

### 3.1 Cross-Cutting Database Standards

- **Primary Keys**: `UUIDv7` (time-ordered UUIDs for B-Tree index locality and non-enumerable IDs—preventing sequential ID guessing).
- **Money & Tax Precision**: `NUMERIC(14, 2)` (never floating-point `DOUBLE PRECISION` or JS `number` floats).
- **Multi-Tenancy**: Every tenant-owned table includes `organization_id UUID NOT NULL REFERENCES organizations(id)` as the leading column in composite indexes and PostgreSQL RLS policies.
- **Hierarchy & Subtree Queries**: `employees.org_path LTREE` stores the materialized reporting chain (`root.ceo_id.vp_id.mgr_id.emp_id`), enabling O(1) GiST-indexed `org_path <@ actor_path` checks for manager scopes and RLS!
- **Temporal Non-Overlap Guarantees**: Pay structures, shift assignments, leave applications, and freeze windows use PostgreSQL `DATERANGE` + `EXCLUDE USING gist (employee_id WITH =, effective_range WITH &&)` so overlapping contracts or double-booked leaves are **physically impossible** at the database level.
- **Soft Deletes & Audit Columns**: `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at` (`TIMESTAMPTZ`) + immutable `audit_logs` partitioned monthly.
- **Clean Enterprise Geography Hierarchy**: Normalized 4-level hierarchy (`regions → areas → clusters → locations`, with `location_type IN ('headquarters', 'branch', 'store', 'warehouse', 'site', 'remote')`) and tenant-customizable UI labels (`hierarchy_labels`).

### 3.2 ERD — Module 0: Core Organization, Geography & Zero-Trust RBAC

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ REGIONS : contains
    REGIONS ||--o{ AREAS : contains
    AREAS ||--o{ CLUSTERS : contains
    CLUSTERS ||--o{ LOCATIONS : contains
    ORGANIZATIONS ||--o{ DEPARTMENTS : owns
    DEPARTMENTS ||--o{ SUB_DEPARTMENTS : contains
    ORGANIZATIONS ||--o{ DESIGNATIONS : owns
    ORGANIZATIONS ||--o{ GRADES : owns
    ORGANIZATIONS ||--o{ USERS : belongs_to
    USERS ||--o{ USER_ROLES : assigned
    ROLES ||--o{ USER_ROLES : grants
    ROLES ||--o{ ROLE_PERMISSIONS : binds
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : defines
    USERS ||--o{ AUTH_SESSIONS : has
    USERS ||--o{ USER_GEO_SCOPES : scoped_to

    ROLES {
        uuid id PK
        uuid organization_id FK
        varchar code UK
        varchar name
        smallint rank_level "0=Candidate .. 8=SuperAdmin"
        boolean can_view_confidential_comp
        boolean is_system
    }

    USER_GEO_SCOPES {
        uuid id PK
        uuid user_id FK
        uuid organization_id FK
        varchar scope_type "SELF|SUBTREE|LOCATION|CLUSTER|AREA|REGION|DEPARTMENT|ORG"
        uuid scope_entity_id
    }
```

### 3.3 ERD — Module 1: HrEmployee Lifecycle

```mermaid
erDiagram
    EMPLOYEES ||--o| EMPLOYEE_PII_VAULT : encrypted_pii
    EMPLOYEES ||--o{ EMPLOYEES : reports_to
    EMPLOYEES ||--o{ EMPLOYEE_DOCUMENTS : owns
    EMPLOYEES ||--o{ EMPLOYEE_TRANSFERS : requests
    EMPLOYEES ||--o{ EMPLOYEE_CONFIRMATIONS : tracks
    EMPLOYEES ||--o{ PROMOTION_REQUESTS : tracks
    EMPLOYEES ||--o{ PIP_CASES : undergoes
    PIP_CASES ||--o{ PIP_TIMELINE_EVENTS : logs
    EMPLOYEES ||--o{ RESIGNATIONS : submits
    EMPLOYEES ||--o{ ABSCONDING_CASES : tracks
    RESIGNATIONS ||--o| EMPLOYEE_CLEARANCES : triggers
    EMPLOYEE_CLEARANCES ||--o{ CLEARANCE_DEPT_REVIEWS : requires
    EMPLOYEES ||--o{ LETTER_ISSUANCES : receives

    EMPLOYEES {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        varchar employee_code UK
        varchar full_name
        varchar employment_type "onroll|offroll|intern|probation|consultant"
        varchar employee_status "active|on_notice|inactive|absconding|exited"
        uuid reporting_manager_id FK
        ltree org_path "Materialized manager tree"
        smallint sensitivity_rank "Derived from highest assigned role or grade"
        boolean is_confidential_comp "Protects CXO/Board comp"
        uuid department_id FK
        uuid designation_id FK
        uuid grade_id FK
        uuid location_id FK
        date joining_date
        date relieving_date
    }

    EMPLOYEE_PII_VAULT {
        uuid employee_id PK
        bytea aadhaar_enc "AES-256-GCM"
        varchar aadhaar_hash "HMAC-SHA256 blind index"
        bytea pan_enc
        varchar pan_hash
        bytea bank_account_enc
        varchar bank_ifsc
        varchar uan_number
        varchar esi_number
        varchar pran_number
        bytea face_embedding_enc
        varchar key_version
    }
```

### 3.4 ERD — Module 2: Attendance & Leave Engine

```mermaid
erDiagram
    EMPLOYEES ||--o{ EMPLOYEE_CARD_HISTORY : biometric_cards
    EMPLOYEES ||--o{ SHIFT_ROSTER_ASSIGNMENTS : scheduled
    SHIFTS ||--o{ SHIFT_ROSTER_ASSIGNMENTS : uses
    EMPLOYEES ||--o{ RAW_PUNCH_EVENTS : punches
    EMPLOYEES ||--o{ DAILY_ATTENDANCE : aggregates
    EMPLOYEES ||--o{ MONTHLY_ATTENDANCE : summarizes
    EMPLOYEES ||--o{ ATTENDANCE_REQUESTS : submits
    EMPLOYEES ||--o{ ATTENDANCE_REGULARISATIONS : submits
    EMPLOYEES ||--o{ LEAVE_LEDGER_ENTRIES : double_entry
    EMPLOYEES ||--o{ COMP_OFF_CREDITS : earns

    RAW_PUNCH_EVENTS {
        uuid id PK
        uuid organization_id FK
        uuid employee_id FK
        timestamptz punched_at
        varchar source "biometric_mssql|pwa_geofence|manual_hr"
        varchar direction "in|out|auto"
        numeric latitude
        numeric longitude
        numeric accuracy_meters
        numeric face_match_score
        boolean is_geofence_valid
        varchar idempotency_key UK
    }

    LEAVE_LEDGER_ENTRIES {
        uuid id PK
        uuid organization_id FK
        uuid employee_id FK
        uuid leave_type_id FK
        varchar entry_type "accrual|early_grant|debit|reversal|encashment|lapse|carry_forward"
        numeric days_delta "Positive=credit, Negative=debit"
        numeric balance_after
        uuid reference_request_id
        date effective_date
    }
```

### 3.5 ERD — Module 3 & 4: Payroll, Reimbursements & Dedicated Income Tax

```mermaid
erDiagram
    EMPLOYEES ||--o{ PAY_STRUCTURES : contracted
    SALARY_TEMPLATES ||--o{ PAY_STRUCTURES : based_on
    PAY_STRUCTURES ||--o{ PAY_STRUCTURE_COMPONENTS : breaks_down
    EMPLOYEES ||--o{ PAYROLL_RUN_ITEMS : paid_in
    PAYROLL_RUNS ||--o{ PAYROLL_RUN_ITEMS : contains
    PAYROLL_RUN_ITEMS ||--o{ PAYROLL_LINE_ITEMS : details
    PAYROLL_RUN_ITEMS ||--o{ PAYMENT_BATCH_ITEMS : disbursed_via
    EMPLOYEES ||--o{ EMPLOYEE_ARREARS : owed
    EMPLOYEES ||--o{ REIMBURSEMENT_PLANS : opts_into
    REIMBURSEMENT_PLANS ||--o{ REIMBURSEMENT_CLAIMS : claims_against
    EMPLOYEES ||--o{ INCOME_TAX_PROFILES : declares_for_fy
    FINANCIAL_YEARS ||--o{ INCOME_TAX_PROFILES : scoped_to
    INCOME_TAX_PROFILES ||--o{ TAX_DECLARATION_ITEMS : claims
    INCOME_TAX_PROFILES ||--o{ TAX_SECTION_REVIEWS : verified_by_hr
    INCOME_TAX_PROFILES ||--o{ TAX_MONTHLY_TDS_SCHEDULE : feeds_payroll

    PAYROLL_RUN_ITEMS {
        uuid id PK
        uuid organization_id FK
        uuid payroll_run_id FK
        uuid employee_id FK
        smallint year
        smallint month
        varchar status "draft|hold|finalized|paid"
        numeric payable_days
        numeric total_earnings
        numeric total_deductions
        numeric tds_deducted
        numeric reimbursement_carveout
        numeric net_pay
        jsonb attendance_snapshot
        varchar payslip_s3_key
    }

    INCOME_TAX_PROFILES {
        uuid id PK
        uuid organization_id FK
        uuid employee_id FK
        uuid financial_year_id FK
        varchar regime "old|new_115bac"
        varchar status "draft|submitted|has_issues|resubmitted|verified|frozen"
        numeric projected_gross_salary
        numeric total_exemptions_sec10
        numeric standard_deduction
        numeric total_chapter_via
        numeric net_taxable_income
        numeric tax_before_surcharge
        numeric surcharge_amount
        numeric cess_amount
        numeric total_annual_tax
        numeric tds_already_paid
        jsonb variable_pay_tds_by_month
        boolean is_frozen
    }
```

### 3.6 ERD — Module 5: Recruitment & Onboarding (Phase 2)

```mermaid
erDiagram
    BUDGETED_SEATS ||--o{ TALENT_REQUISITIONS : justifies
    TALENT_REQUISITIONS ||--o{ JOB_OPENINGS : opens
    JOB_OPENINGS ||--o{ APPLICANTS : receives
    APPLICANTS ||--o{ APPLICANT_INTERVIEWS : schedules
    APPLICANT_INTERVIEWS ||--o{ INTERVIEW_FEEDBACKS : collects
    APPLICANTS ||--o{ OFFER_LETTERS : negotiates
    APPLICANTS ||--o| CANDIDATES : converts_to
    CANDIDATES ||--o{ BGV_CHECKS : verified_via
    CANDIDATES ||--o{ REFERENCE_CHECKS : verifies
    CANDIDATES ||--o{ MEDICAL_CHECKS : examines
    CANDIDATES ||--o{ PRE_JOINING_SUBMISSIONS : uploads
    CANDIDATES ||--o{ ONBOARDING_CHECKLIST_ITEMS : tracks
    CANDIDATES ||--o| EMPLOYEES : atomic_hire
```

---

## 4. Async Job, Caching & Integration Architecture

### 4.1 Dedicated BullMQ Queue Topology

| Queue Name | Concurrency | Retry / Backoff | Purpose |
|---|---|---|---|
| `payroll-calc` | 4 workers | 3× exponential (idempotent per `employee_id + year + month`) | Monthly salary generation, status transitions (`draft→finalized→paid`), arrear calculation, bulk reimbursement plan generation |
| `tax-calc` | 4 workers | 3× exponential | Bulk FY Income Tax population & recalculation, Form 24Q / Annexure II generation |
| `doc-render` | 2 Playwright pools | 3× exponential | Payslip PDFs, batched ZIP emailing (auto-chunked < 25MB per email), HR letters (Offer/Relieving/Promotion/FnF with Devanagari font), Form 16 |
| `excel-io` | 4 workers | 2× fixed | Staged Bulk Imports (Employee, Contract, Additional/Deduction, Attendance, Roster, Applicants) with row-level error logs + streaming ExcelJS exports |
| `biometric-sync` | 1 singleton lock | 5× exponential | Scheduled MSSQL biometric punch ingestion with high-watermark cursor + daily attendance recompute |
| `notifications` | 10 workers | 5× exponential + DLQ | SendGrid / SMTP rate-limited email, MSG91 SMS, Web Push (PWA), reminder crons |
| `integrations` | 4 workers | 5× exponential + DLQ | SpringVerify BGV triggers/webhooks, Xobin assessment invites/webhooks, Aadhaar/PAN/Bank KYC APIs, AI Resume Parsing/ATS Scoring |

### 4.2 Redis Usage & Instant Cache Consistency

- **Permission & Scope Cache**: `rbac:user:{userId}:v{permVersion}` (TTL 5 min). Every role edit, user-role assignment, manager transfer, or employee deactivation **atomically increments `permVersion` and broadcasts a Redis Pub/Sub invalidation**, achieving **< 50ms global revocation across all API pods** (fixing SEC-12).
- **Distributed Locks**: Redlock / `SET NX PX` prevents duplicate payroll runs for the same `(org_id, year, month)`, duplicate leave balance debits, or concurrent cron execution across pods.
- **Rate Limiting**: Sliding-window per-IP and per-user limits (`5/15m` login, `3/10m` OTP, `100/1m` authenticated API, `20/1m` public `/careers` apply).

---

## 5. Zero-Downtime MongoDB → PostgreSQL Migration Strategy

```mermaid
flowchart LR
    Mongo["Legacy MongoDB (Multi-DB)"] -->|"1. Extract & Normalize"| ETL["Idempotent ETL Pipeline (TypeScript + Zod)"]
    ETL -->|"2. Map ObjectId -> UUIDv7"| Map["migration_id_map Table"]
    ETL -->|"3. Encrypt PII & Build ltree"| PG["New PostgreSQL 16"]
    PG -->|"4. Verify Counts & Sums"| Recon["Automated Reconciliation Suite"]
    Mongo & PG -->|"5. Shadow Run (2 Cycles)"| Shadow["Shadow Payroll & Tax Diff Engine (Zero-Paisa Tolerance)"]
```

1. **Deterministic ID Mapping**: Persist `(legacy_collection, legacy_object_id) → new_uuid` in `migration_id_map` so incremental delta syncs are 100% idempotent and referential integrity across all foreign keys is verified before cutover.
2. **Data Hygiene During ETL**:
   - Merge deprecated `store` references into `locations`; normalize `Zone → regions` and `Region → areas`.
   - Encrypt plaintext `addhar_number`, `pan_number`, `bank_account_number`, and `face_embedding` directly into `employee_pii_vault` with KMS envelope keys and generate HMAC blind indexes.
   - Reconstruct `employees.org_path` (`ltree`) and detect/break any cyclic `reporting_to` references before enabling constraints.
   - Consolidate split `employee.Employee`, `attendance.Employee`, and `payroll.Employee` copies into the single canonical `employees` table (flagging any legacy `alsoUpdateIn` drift for HR review).
3. **2-Cycle Shadow Payroll Verification**: Run the new Payroll & Income Tax engine on two historical finalized months and diff **every employee's earnings, PF, ESI, PTAX, LWF, TDS, reimbursement, and net pay** down to `₹0.00` variance before switching production traffic.
4. **Cutover & Rollback**: Freeze legacy writes during a planned weekend window (2–4 hours), run final delta ETL, verify reconciliation checksums, flip DNS/Ingress (Blue-Green), and retain legacy MongoDB read-only for 30 days as audit archive.
