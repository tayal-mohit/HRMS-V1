# HRMS v2 — Multi-Tenant B2B SaaS HRMS Platform (Greenfield Build)

Standalone, white-label, multi-tenant B2B SaaS Human Resource Management System engineered from scratch for licensing and deployment across **any organization** (retail chains, corporate offices, manufacturing, logistics, technology, healthcare, and multi-branch enterprises).

> [!IMPORTANT]
> **100% Self-Contained Workspace:** All product vision, architecture, zero-trust security specs, field-level data dictionaries, deterministic calculation formulas, Excel/report contracts, integration adapters, PDF document templates, and starter seed catalogs live inside this repository (`docs/specs/` + `docs/blueprint/`). **Zero external reference repositories are required to build production from scratch.**
>
> **Locked Module Scope:** `M0` Core Platform/Masters/RBAC · `M1` Employee Lifecycle · `M2` Attendance & Leave · `M3` Payroll & Reimbursements · `M4` Income Tax · `M5` Recruitment & Onboarding. *(Strictly excludes Overtime, PMS, Tour, Academy/LMS, Warehouse Productivity, Assets, Tasks, Checklists, Claims, R&R, Chat, and E-Commerce.)*

---

## 1. Implementation Specifications (`docs/specs/` — Start Here)

| # | Document | Summary |
|---|---|---|
| 00 | [Product Vision & Multi-Tenant SaaS Principles](./docs/specs/00_product_vision_and_saas_principles.md) | Commercial B2B SaaS motive, locked M0–M5 boundary & exclusions, 8 SaaS principles, 18 legacy-to-modern design upgrades |
| 01 | [Complete PostgreSQL 16 Data Dictionary](./docs/specs/01_complete_data_dictionary.md) | Full normalized table, column, enum, constraint, PII vault, and RLS specification across M0–M5 |
| 02 | [Deterministic Calc Engine & Business Rules](./docs/specs/02_calc_engine_and_business_rules.md) | Exact formulas, precedence, rounding, and state machines for CTC, Payroll, Statutory, Reimbursements, Income Tax, Attendance/Sandwich/Leave, HR Lifecycle & Recruitment |
| 03 | [Excel Bulk Imports & Statutory/Management Reports](./docs/specs/03_excel_imports_and_reports_spec.md) | 3-stage import column contracts + exact layouts for Salary Register, Bank Transfer, EPFO ECR, ESIC, PTAX, LWF, NPS, Bonus, Gratuity, Tax Sheet, Form 24Q & 68-col TRACES Annexure II |
| 04 | [Integrations, Biometric Sync, Face/Geofence PWA, Crons & Config](./docs/specs/04_integrations_biometric_crons_and_config.md) | Pluggable Biometric MSSQL/Webhook adapter, MediaPipe face liveness & offline PWA punch, Email/SMS/S3/Geo/BGV/Xobin/Meet/AI adapters, all BullMQ crons, Platform `.env` vs Tenant DB config |
| 05 | [White-Label PDF Templates & Canonical Seed Catalog](./docs/specs/05_pdf_templates_and_seed_catalog.md) | Playwright HTML/CSS contracts for all 14 PDFs (+ Devanagari support & Form 16 Part B), starter tenant onboarding seeds (Roles/Permissions, Salary Components, Leave Types, Tax Slabs), open-source asset manifest |

---

## 2. Architecture, Security, UI/UX & QA Blueprints (`docs/blueprint/`)

| # | Document | Summary |
|---|---|---|
| 00 | [Master Blueprint & Roadmap](./docs/blueprint/00_master_blueprint_and_roadmap.md) | Locked tech stack, 24-week phased roadmap, 95%+ quality scorecard |
| 01 | [Architectural Anti-Patterns & Security Threat Baseline](./docs/blueprint/01_architectural_antipatterns_and_security_baseline.md) | Enterprise HRMS threat baseline: 15 RBAC/IDOR/PII vulnerability classes eliminated by design + locked M0–M5 scope |
| 02 | [System Architecture & Database Design](./docs/blueprint/02_system_architecture_and_database_design.md) | Turborepo Modular Monolith (Next.js 15 + NestJS/Fastify + BullMQ + PostgreSQL 16 RLS + Redis 7), ERDs, optional ETL migration pattern |
| 03 | [Security, RBAC/ABAC & Hierarchy Isolation](./docs/blueprint/03_security_rbac_abac_and_data_isolation.md) | 5-layer Zero-Trust security, 9-tier Role Rank Hierarchy (`L0`–`L8`), PostgreSQL `FORCE RLS`, AES-256-GCM PII vault, hash-chained audit logs |
| 04 | [Module Specs: Core, Employee & Attendance](./docs/blueprint/04_module_specs_core_hremployee_attendance.md) | Functional overview, API surface & workflows for Core Masters, Employee Lifecycle, and Attendance/Leave |
| 05 | [Module Specs: Payroll, Income Tax & Recruitment](./docs/blueprint/05_module_specs_payroll_incometax_recruitment.md) | Functional overview, API surface & workflows for Payroll/Reimbursements, Dedicated Income Tax, and Recruitment/Onboarding |
| 06 | [Modern Responsive UI/UX & PWA Design System](./docs/blueprint/06_modern_ui_ux_and_pwa_design_system.md) | Next.js 15 + Tailwind v4 + shadcn/ui, Adaptive Data Views (Desktop Table → Mobile Cards), Mobile PWA Punch UX, Lighthouse 95+ budget |
| 07 | [Testing, Security QA & 95%+ Quality Gates](./docs/blueprint/07_testing_qa_and_95_plus_quality_gates.md) | >=95% global coverage, >=99% Calc Engine coverage, 9-role RBAC/IDOR penetration matrix, Playwright E2E, k6 load & CI gates |
| 08 | [Complete Feature & Capability Matrix](./docs/blueprint/08_complete_feature_capability_matrix.md) | Zero-omission capability traceability across all M0–M5 modules, crons, reports, and PDF outputs |

---

## 3. Demo & Automated Testing Guides (`docs/testing-guides/`)

| Phase | Guide |
|---|---|
| Index | [All Phase Demo & Testing Guides](./docs/testing-guides/README.md) |
| Phase 0 | [Phase 0 — Foundation, Zero-Trust RLS & Browser E2E Guide](./docs/testing-guides/phase-0-demo-and-testing.md) |
