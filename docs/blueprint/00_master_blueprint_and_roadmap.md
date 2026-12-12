# 00 — Master Blueprint & Production Roadmap (HRMS Greenfield Rebuild)

> [!IMPORTANT]
> **Purpose of this Blueprint Suite:** This document is the master architecture index and execution roadmap for building a **brand-new, standalone, multi-tenant B2B SaaS HRMS platform** from scratch—white-labeled and generic for any organization across industries, strictly locked to **Core Platform/Masters/RBAC (`M0`), Employee Lifecycle (`M1`), Attendance & Leave (`M2`), Payroll & Reimbursements (`M3`), Income Tax (`M4`), and Recruitment & Onboarding (`M5`)**.
>
> For complete product motive, multi-tenant SaaS principles, exact PostgreSQL schemas, formulas, Excel/report columns, integrations, crons, PDF templates, and starter seeds, see the companion implementation suite in **`docs/specs/00`–`05`** (starting with [00_product_vision_and_saas_principles.md](../specs/00_product_vision_and_saas_principles.md)). Together, `docs/blueprint/` and `docs/specs/` are **100% self-contained** with zero dependency on external reference codebases.

---

## 1. Document Suite Index

| # | Artifact | Focus & Audience |
|---|---|---|
| **00** | **Master Blueprint & Production Roadmap** *(this document)* | Vision, scope boundaries, locked stack decisions, phased roadmap, 95%+ scorecard |
| **01** | `01_architectural_antipatterns_and_security_baseline.md` | Enterprise HRMS threat model & architectural baseline: 15 common RBAC/IDOR/PII vulnerability classes eliminated by design, plus strict Keep/Build/Exclude scope |
| **02** | `02_system_architecture_and_database_design.md` | Turborepo monorepo layout, Next.js 15 App Router + NestJS/Fastify Modular Monolith + BullMQ + PostgreSQL 16 + Redis, normalized ERDs & DDL schemas, MongoDB → PostgreSQL migration strategy |
| **03** | `03_security_rbac_abac_and_data_isolation.md` | 5-layer Zero-Trust security model: 9-Tier Role Rank Hierarchy, RBAC + ABAC + Geo/Org Tree + **PostgreSQL Row-Level Security (RLS)**, Field-Level Encryption (PII), Session/CSRF hardening, immutable audit trails |
| **04** | `04_module_specs_core_hremployee_attendance.md` | Complete functional specs, state machines, APIs, edge cases & jobs for **Core Masters**, **HrEmployee**, and **Attendance** |
| **05** | `05_module_specs_payroll_incometax_recruitment.md` | Complete functional specs, mathematical/statutory formulas, state machines & APIs for **Payroll**, **Income Tax** (first-class module), and **Recruitment** |
| **06** | `06_modern_ui_ux_and_pwa_design_system.md` | Modern mobile-first UI/UX design system (Tailwind v4 + shadcn/ui + TanStack Table), adaptive desktop-to-mobile patterns, offline-resilient PWA attendance punch, Core Web Vitals 95+ budget |
| **07** | `07_testing_qa_and_95_plus_quality_gates.md` | Concrete verification strategy: >=95% code coverage, 99%+ Payroll/Tax engine tests, automated 9×5 RBAC/IDOR privilege-escalation suite, Playwright mobile/desktop E2E, Lighthouse 95+, k6 load tests, CI/CD gates |
| **08** | `08_complete_feature_capability_matrix.md` | **100% Zero-Omission Capability Matrix** mapping every platform service, M0–M5 module feature, scheduled job, report, and PDF output to exact target phases & role ranks |

---

## 2. Strategic Scope & Locked Architectural Decisions

### 2.1 Module Scope (Strict Boundary)

The legacy platform aggregates **18+ loosely coupled git submodules** (Assets, Checklist, Task/Tickets, Claim Expenses, PMS, Training, R&R, Overtime, Tour, Announcements, Chat, D2C Support, Sync-SQL, etc.). The greenfield platform strips all unrelated bloat and focuses cleanly on **Core Foundation + 4 Core HR/Finance Modules, followed by Recruitment**:

```mermaid
flowchart LR
    M0["M0: Core Platform, Auth, Org Masters & Zero-Trust RBAC/RLS"]
    M1["M1: HrEmployee (Master, Org Tree, Lifecycle, Exit, Letters)"]
    M2["M2: Attendance (Biometric + PWA Geofence/Face, Shifts, Leave, Comp-Off)"]
    M3["M3: Payroll (Structures, Monthly Runs, Statutory PF/ESI/LWF/PTAX, Reimbursements)"]
    M4["M4: Income Tax (Old vs New 115BAC, Declarations, Proofs, TDS, 24Q/Form 16)"]
    M5["M5: Recruitment - Phase 2 (Requisitions, ATS, Careers Portal, BGV, Onboarding)"]

    M0 --> M1
    M0 --> M2
    M0 --> M3
    M1 --> M2
    M1 --> M3
    M2 --> M3
    M3 <--> M4
    M1 --> M4
    M0 --> M5
    M5 -->|"Atomic Conversion"| M1
    M5 -->|"Initial Pay Structure"| M3
```

> [!NOTE]
> **Key Domain Boundary Decisions:**
> - **Income Tax (`M4`) as a First-Class Module**: Rather than embedding tax setup, declarations, proof review, and statutory 24Q/Form 16 compliance inside Payroll, **Income Tax (`M4`)** is architected as a dedicated module with clean typed interfaces into Payroll (`M3`) for monthly TDS deduction and Variable Pay single-month TDS carving.
> - **Recruitment (`M5`) Cleanly Decoupled**: Recruitment, ATS, public SEO `/careers`, pre-joining, and BGV are cleanly separated from `HrEmployee` (`M1`) with an atomic PostgreSQL transactional handoff (`Candidate → Employee + Initial Pay Structure`) into `M1` and `M3`.
> - **Foundational Masters (`M0`)**: All multi-tenant foundational masters (configurable 4-level Geo hierarchy `Region → Area → Cluster → Location`, Designations/Grades/Bands, Shifts/Schedules/Holiday Calendars, Leave Types/Policies, Salary Components/PTAX/LWF/Min Wage, Approval Workflows, Letter/Message Templates, 9-tier RBAC) are normalized cleanly in `M0`.

### 2.2 Locked Technology Stack

| Layer | Legacy Stack (Being Replaced) | New Greenfield Stack | Why It Wins |
|---|---|---|---|
| **Frontend Platform** | Hybrid Next.js + React Native 0.76 + `react-native-web` + NativeWind + MUI 6 + RN Paper + Monaco + 3 date libs (`moment`, `dayjs`, `date-fns`) | **Next.js 15+ (App Router, React 19, Strict Mode ON)** + **Tailwind CSS v4** + **shadcn/ui (Radix)** + **PWA (Serwist)** | Zero React Native Web tax; 75%+ smaller JS bundles; true SSR/RSC + Edge Auth; native-grade mobile UX; Lighthouse 95+ out of the box |
| **Data Fetching & Tables** | Ad-hoc `dbService` axios wrapper + `eventBus` + client-side SPA `Router` | **TanStack Query v5** + **TanStack Table v8** + **TanStack Virtual** + **React Hook Form + Zod** + generated typed OpenAPI SDK | Automatic caching, optimistic UI, 60fps virtualized payroll/attendance grids, end-to-end type safety |
| **Backend Architecture** | Generic dynamic CRUD proxy (`/api/db/*`) + in-process HTTP loopback + multi-DB fan-out hooks | **Modular Monolith in NestJS (Fastify adapter)** with strict domain modules, explicit REST/OpenAPI controllers, and **Clean Hexagonal Calc Engine (`packages/calc-engine`)** | Eliminates generic DB proxy attack surface; zero cross-DB fan-out bugs; horizontally scalable; trivially extractable to microservices later if needed |
| **Primary Database** | Multi-DB MongoDB (split per module, no real FKs, 60s transaction limit, `alsoUpdateIn` denormalization) | **PostgreSQL 16+** with **Drizzle ORM** (or Prisma) + **Row-Level Security (RLS)** + `NUMERIC(14,2)` financial types | True ACID transactions, strict FK integrity, native **PostgreSQL RLS** enforcing tenant + role-rank + hierarchy isolation at the database engine level, exact decimal arithmetic for Payroll & Tax |
| **Caching, Locks & Queues** | In-process `Map` permission cache + detached unmonitored `setImmediate` jobs + single-node `CronScheduler` | **Redis 7+** (distributed permission cache, rate limiting, token denylist, distributed locks) + **BullMQ** (payroll runs, bulk imports, PDF zips, email batches, biometric sync, crons) | Multi-pod horizontal scalability, instant role-revocation invalidation across all instances, dead-letter queues, retry/progress tracking |
| **Documents & Storage** | `html-pdf` (deprecated PhantomJS wrapper) / ad-hoc puppeteer calls | **Playwright PDF Worker** (Chromium headless pool with Noto Sans Devanagari fonts) + **S3 / MinIO** with short-lived presigned URLs + ClamAV malware scanning | Fast, deterministic, modern CSS-to-PDF rendering for payslips, Form 16, and Hindi/English HR letters without memory leaks |
| **Observability** | `console.log` / `console.error` + Mongo `ApiLog` collection | **OpenTelemetry** + **Pino** structured redacted JSON logs + **Prometheus / Grafana** + **Sentry** | Full trace correlation (`X-Request-ID`), zero PII in logs, real-time SLO dashboards |

---

## 3. Target 95%+ Excellence Scorecard

Every phase must pass automated CI/CD gates—no feature merges or ships below threshold:

| Quality Dimension | Target Score / Threshold | Enforcement Mechanism |
|---|---|---|
| **Domain Logic & Calc Engine Coverage** | **>= 99%** line & branch coverage | Vitest + `fast-check` property-based tests on `packages/calc-engine` (Payroll, PF/ESI/LWF/PTAX, Income Tax Old/New, Leave/Sandwich rules) |
| **Overall Unit + Integration Coverage** | **>= 95%** across Backend & Frontend | Vitest + Supertest against ephemeral PostgreSQL (Testcontainers) |
| **Security & RBAC/Hierarchy Isolation** | **100%** pass on 9-Role × 5-Scope Matrix (0 Critical/High CVEs/SAST/DAST findings) | Automated RBAC/ABAC/RLS/IDOR test suite + Semgrep + OWASP ZAP + Trivy/npm audit |
| **Lighthouse Performance (Mobile & Desktop)** | **>= 95** (LCP < 1.8s, INP < 120ms, CLS < 0.05) | Lighthouse CI on every PR + bundle-size budget check (`<= 180 KB` gzipped initial JS) |
| **Lighthouse Accessibility (WCAG 2.2 AA)** | **>= 95** (0 critical/serious axe violations) | `@axe-core/playwright` + Lighthouse CI across mobile (390px) & desktop (1440px) |
| **Lighthouse Best Practices & SEO** | **>= 95** (100% on public `/careers` pages) | Lighthouse CI + strict CSP/HSTS/security headers |
| **E2E Critical Journey Pass Rate** | **>= 98%** across Chrome, Safari/WebKit, Mobile Chrome | Playwright deterministic E2E suites (real seeded Postgres) |
| **Scalability & Load Performance** | **p95 < 150ms** @ 1,000 concurrent users; **10k payroll run < 90s**; **0% error rate** | k6 load & soak test suite in staging before release |
| **Type Safety & Code Hygiene** | **0** TypeScript errors, **0** ESLint errors | Strict `tsconfig` (`noUncheckedIndexedAccess`, `strict: true`, NO `ignoreBuildErrors`) |

---

## 4. Phased 24-Week Production Delivery Roadmap

```mermaid
flowchart TD
    P0["Phase 0: Foundation, Security & Design System (Weeks 1-4)"]
    P1["Phase 1: Core Masters & HrEmployee Module (Weeks 5-9)"]
    P2["Phase 2: Attendance & Leave Engine + PWA Punch (Weeks 10-13)"]
    P3["Phase 3: Payroll & Reimbursement Engine (Weeks 14-18)"]
    P4["Phase 4: Income Tax Module & Statutory Returns (Weeks 19-21)"]
    P5["Phase 5: Recruitment & Onboarding Module (Weeks 22-24)"]
    P6["Phase 6: Migration Dry-Runs, Pen-Test & Go-Live Hardening (Parallel Wk 21-24)"]

    P0 --> P1
    P1 --> P2
    P2 --> P3
    P3 --> P4
    P4 --> P5
    P4 --> P6
    P5 --> P6
```

### Phase Breakdown & Exit Gates

| Phase | Timeline | Deliverables | Hard Exit Gate |
|---|---|---|---|
| **Phase 0: Core Platform & Zero-Trust Foundation** | Weeks 1–4 | Turborepo setup, PostgreSQL 16 + Drizzle + RLS harness, Redis + BullMQ, Auth (Email/OTP/Google OAuth, HttpOnly cookies, Refresh Rotation, MFA option, Forced Password Change), 9-Tier Role Rank & RBAC/ABAC Policy Engine, Next.js 15 App Shell + Mobile Bottom Nav + shadcn/ui Design System, CI/CD with all quality gates wired | Auth & RLS test suite 100% green; Lighthouse >= 96 on shell; 0 TS/Lint errors; 9-role isolation tests passing on seed endpoints |
| **Phase 1: Foundational Masters & `HrEmployee` (`M0 + M1`)** | Weeks 5–9 | All 48 Org/Geo/HR/Payroll/Attendance Masters (configurable hierarchy: Region → Area → Cluster → Location), Employee 360 Master with PII field encryption, Interactive Org Chart & Leadership view, Transfers, Probation/Internship Confirmation, Promotions, PIP, Resignation + Absconding + Multi-Dept Clearance/No-Dues + FnF, Dynamic Letter Generator (Playwright PDF + Devanagari + Acknowledgement), Bulk Import Engine (Preview → Stage → Commit), Employee/PF/Custom Reports | >= 95% coverage; Lower-role cannot view higher-role Aadhaar/PAN/Bank/HR notes verified by automated pen-test; 10k employee search < 100ms |
| **Phase 2: `Attendance` & Leave (`M2`)** | Weeks 10–13 | Biometric MSSQL sync worker (`BullMQ`), PWA Geofence + MediaPipe Face Verification punch (with offline queue + anti-spoof validation), Shift Roster management (Excel + UI grid), Daily & Monthly Attendance aggregation + Sandwich rule, Double-entry Leave Ledger & Leave Register, Leave/EWD/Tour/WFH/Geofence/Regularisation workflows, Comp-Off accrual/expiry, Presence Heat Map, Scoped Monthly Freeze locks, 11 scheduled reminder/recompute jobs | 99% coverage on Attendance/Leave/Sandwich calc engine; mobile PWA punch tested on iOS Safari & Android Chrome; Manager can only act on own subtree/geo scope |
| **Phase 3: `Payroll` & Reimbursements (`M3`)** | Weeks 14–18 | Salary Components & Templates, Pay Structures (Monthly, Hourly + OT + Min Guarantee, Piece-Rate) + Approval Workflow, Monthly Payroll BullMQ Orchestrator (`draft → hold → finalized → paid`), Arrears & Hold-Release Carry-Forward, Additional Earnings/Deductions/Variable Pay, Reimbursement Setup/Plan/Claim/Carry-Forward/Special-Allowance Carve-Out, Statutory Engines (PF/ESI/LWF/PTAX/NPS/Min Wage), Payment Disbursal Batches + Bank Transfer Excel (Salary & Reimbursement), Payslips PDF & Batched Email Zips, Benefits & Accruals | **Zero-paisa drift** across 500+ golden payroll scenarios & shadow-run benchmarks; 10k payroll batch < 90s; Strict Payroll RBAC (non-Payroll HR cannot see CXO salary) |
| **Phase 4: `Income Tax` (`M4`)** | Weeks 19–21 | Dedicated Income Tax Module: Financial Year & Tax Slab engines (Old vs New 115BAC), Interactive Tax Calculator & Regime Comparison UX, Employee Investment Declarations (80C, 80D, 80E, 80G, 24b, HRA with monthly rent/landlord PAN, NPS, LTA, Flexi, Previous Employer), Section-level HR Verification / Raise-Issue / Freeze / Reopen, Variable Pay Single-Month TDS Carving, Tax Sheet + Annexure + Form 24Q + Annexure II + Form 16 PDF | **100% mathematical parity** across 200+ edge-case tax scenarios (Old/New, Senior Citizen, Surcharge + Marginal Relief, 87A Rebate, mid-year joiners, variable pay carving) |
| **Phase 5: `Recruitment` (`M5`)** | Weeks 22–24 | Budgeted Seat Master, Multi-level Talent Requisition, Job Openings (Seat-counted, Independent Pool, Store Manager Hiring), Public SEO Careers Portal (`/careers`) + Internal Openings + Employee Referrals, ATS Pipeline + AI Resume Parser/Scoring + Ranked Bench, Interview Scheduler & Feedback, Offer Negotiation & Approval Chain + Dynamic Offer Letters + Candidate Acceptance Portal, SpringVerify BGV + Xobin Assessment + Passwordless Reference Checks + Medical Exam + Aadhaar/PAN/Bank Checks + Pre-Joining Portal, Atomic `Candidate → Employee` conversion | Public `/careers` Lighthouse 98+ SEO & Performance; Candidate portal isolated to L0 rank (cannot touch any internal route); atomic conversion preserves zero orphaned records |
| **Phase 6: Migration, Pen-Test & Go-Live** | Weeks 21–24 (overlap) | Automated MongoDB → PostgreSQL ETL + reconciliation scripts, Dual-run Shadow Payroll verification (2 full payroll cycles), External VAPT / OWASP ASVS L2 audit, k6 load testing at 3× peak traffic, Blue-Green Zero-Downtime Cutover & Runbooks | 0 P0/P1 VAPT findings; 100% row-count & financial-sum reconciliation between MongoDB & PostgreSQL; rollback rehearsal passed |

---

## 5. Immediate Next Steps After Plan Approval

1. **Review & Sign Off** on the combined documentation suite (`docs/specs/00–05` and `docs/blueprint/00–08`), confirming:
   - Commercial product name & default brand theme tokens for the white-label SaaS shell.
   - Locked scope confirmation (`M0` Core + `M1` Employee + `M2` Attendance + `M3` Payroll + `M4` Income Tax + `M5` Recruitment — zero Overtime, PMS, Tour, Academy/LMS, Productivity, Assets, or Task modules).
2. **Initialize Phase 0 Repository**: Scaffold the Turborepo workspace (`apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/calc-engine`, `packages/db`, `packages/security`, `packages/ui`, `packages/testing`) with PostgreSQL `FORCE RLS`, starter tenant onboarding seeds, and CI/CD 95%+ quality gates from Commit #1.
