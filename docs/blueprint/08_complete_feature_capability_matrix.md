# 08 — Complete Feature & Capability Traceability Matrix (Modules M0–M5)

> [!IMPORTANT]
> **100% Zero-Omission Scope Traceability:** This matrix maps every platform capability, master entity, domain workflow, scheduled BullMQ job, statutory/management report, and PDF output across the locked **Core (`M0`) + 5 Core HR Modules (`M1`–`M5`)** to its exact target delivery phase and minimum Role Rank tier (`L0`–`L8`).

---

## 1. Platform Core Infrastructure (`M0`)

| Capability | Target Phase | Role Rank | Implementation Ownership |
|---|---|---|---|
| **Auth Flows** (Email/Password, Mobile OTP, Google OAuth/SSO, Verify Email, Forgot/Reset Password, Forced Password Change, Admin Reset Password, Account Deactivate) | Phase 0 | Public / `L1` / `L7+` | `M0 Core` — NestJS Auth + Argon2id + EdDSA `HttpOnly` Cookies + Rotating Refresh Tokens + Mandatory MFA (`L6–L8`) |
| **Auth Hardening** (Progressive Login Lockout, Last-5 Password History, Security Email Alerts, Session Family Revocation) | Phase 0 | System | `M0 Core` — Redis rate limiting & lockout + instant `permVersion` revocation |
| **Configurable Idle Session Timeout** (Default 15-min inactivity + 60s countdown modal for shared store/kiosk terminals) | Phase 0 | All | `apps/web` Global Auth Shell — configurable per tenant in `organizations.policy_settings` |
| **Post-Login Governance Gate** (Mandatory blocking Letter Acknowledgement + Digital Signature Upload flow) | Phase 1 | `L1+` | `apps/web` + `M1 Employee` — blocks workspace until required appointment/policy letters are signed & acknowledged |
| **Realtime Events & Web Push Notifications** (SSE / WebSocket via Redis Pub/Sub + VAPID Web Push with Safari gesture prompt) | Phase 0 | `L1+` | `M0 Core` — Cookie / ephemeral 30s Redis ticket auth (zero JWT in URL query strings) |
| **Transactional Sequence Generator** (Org-scoped Employee Codes, Card Numbers, Requisition IDs, Payment Nos, Letter Refs) | Phase 0 | System | `M0 Core` — `tenant_sequences` atomic PostgreSQL counter with prefix overrides |
| **3-Stage Bulk Excel Import Engine** (`Sample Download → Validate & Preview → Atomic Commit` + row-error CSV) | Phase 0 | `L5+` | `M0 Core` + `excel-io` BullMQ queue (`import_batches` + `import_batch_errors`) |
| **Streaming Excel Export Engine** (RLS-scoped, PII-export audited `ExcelJS` streams) | Phase 0 | `L5+` | `M0 Core` + `excel-io` worker |
| **Background Job Tracker** (Real-time SSE progress bar, retry/cancel, dead-letter visibility) | Phase 0 | `L5+` | `M0 Core` — `background_jobs` + BullMQ |
| **Secure File Storage & Media Pipeline** (Private S3 presigned PUT/GET, magic-byte MIME check, ClamAV scan, Sharp thumbnails, orphan cleanup) | Phase 0 | All | `M0 Core` — `stored_files` (5-min presigned URLs only) |
| **Immutable Hash-Chained Security Audit Trail & Telemetry** | Phase 0 | `L7+` | `M0 Core` — Monthly partitioned `security_audit_logs` (SHA-256 chain) + Pino/OTel redacted logs |
| **Address & Geo Lookup Proxy** (Google Places / Geoapify reverse-geocode / PIN lookup with 24h Redis cache) | Phase 1 | All | `M0 Core` — Pluggable `GeoAddressProvider` |
| **Google Meet OAuth Integration** (Per-org encrypted refresh tokens for automated interview video links) | Phase 5 | `L5+` / `L7` | `M0 Core` + `M5 Recruitment` — Pluggable `VideoMeetingProvider` |
| **Unified AI Gateway & Quota Metering** (JD generation, Resume parsing, ATS match scoring) | Phase 5 | `L5+` | `M0 Core` — Pluggable `AiLlmProvider` + `ai_usage_logs` |
| **Multi-Currency & Dashboard Layout Configuration** | Phase 1 / 3 | `L7+` | `M0 Core` + `M3 Payroll` — Per-org base currency, optional FX snapshot, role-based dashboard widget config |

---

## 2. Foundational Multi-Tenant Masters (`M0`)

| Domain Group | Normalized Entities | Target Phase |
|---|---|---|
| **RBAC & Governance** | `organizations` (white-label branding, hierarchy labels, feature flags, policies), `users`, `auth_sessions`, `roles` (`L0–L8`), `permissions`, `role_permissions`, `user_roles`, `user_geo_scopes`, `approval_workflows`, `freeze_windows`, `master_change_requests` | Phase 0–1 |
| **Geography & Org Hierarchy** | `states`, `cities`, `city_categories`, `regions`, `areas`, `clusters`, `locations`, `geo_fences`, `departments`, `sub_departments`, `department_function_heads` (+ bulk Excel importers) | Phase 1 |
| **Employee & HR Masters** | `designations`, `designation_categories`, `grades`, `bands`, `skills`, `languages`, `employee_meta_fields`, `deputation_transfer_policies`, `probation_masters`, `internship_masters`, `notice_period_masters`, `resignation_reasons`, `exit_statuses`, `clearance_setups`, `hr_policy_categories`, `hr_policies`, `org_documents`, `letter_templates`, `message_templates`, `promotion_cycles`, `promotion_rules`, `promotion_reasons`, `promotion_assessments`, `feedback_campaigns` | Phase 1 |
| **Attendance Masters** | `shifts`, `schedules`, `holiday_calendars`, `leave_types`, `leave_policies`, `presence_heatmap_configs` | Phase 2 |
| **Payroll & Statutory Masters** | `financial_years`, `salary_components`, `salary_templates`, `min_wage_rates`, `ptax_slabs`, `lwf_configs`, `allowance_configs`, `benefit_types`, `piece_rate_activity_types` | Phase 3 |
| **Income Tax Masters** | `tax_declaration_sections`, `tax_saving_heads`, `tax_regime_configs` (Old & New 115BAC slabs/rebates/surcharges) | Phase 4 |
| **Recruitment Masters** | `job_masters`, `recruitment_question_banks`, `reference_templates`, `onboarding_checklist_masters` | Phase 5 |

---

## 3. Module 1 — Employee Lifecycle (`M1`)

| Sub-Domain | Capabilities | Target Phase | Role Rank |
|---|---|---|---|
| **Dashboards** | Employee Self Dashboard, Site/Store Manager Dashboard, HR Analytics Dashboard | Phase 1 | `L1` / `L2` / `L5+` |
| **Employee 360 & PII Vault** | Unified Profile, Encrypted PII Vault (Aadhaar/PAN/Bank/Face), Pre-save Email/Aadhaar/Min-Wage checks, Bulk Holiday/Leave Policy Assignment, 7 Employee Bulk Excel Importers (New, Off-Roll, Basic, Bank, PF, Card, Geotagging), Single & Bulk Employee ZIP Export, Master Sheet Export | Phase 1 | `L1` / `L3` / `L5+` *(PII masked; `actor_rank > target_rank`)* |
| **Org Structure & Leadership** | Zoomable Org Chart (Desktop `@xyflow/react` + Mobile collapsible tree), Self Team Structure, Leadership Directory, Org Chart Export | Phase 1 | `L1` (self tree) / `L2+` |
| **Transfers, Replacements & Functions** | Permanent & Deputation Transfers (HR/Manager/Ops views + bulk imports + auto-apply & deputation-revert jobs), Employee Replacement History (reportee transfer), Function History Requests (+ bulk import) | Phase 1 | `L3` / `L4` / `L5+` |
| **Off-Roll & Contractors** | Contractor Master (+ bulk import), Off-Roll Workforce Onboarding, Configurable KYC Gates, Approval Queue, My Manpower & Off-Roll Reports | Phase 1 | `L3` / `L5+` |
| **Confirmations & Promotions** | Probation & Internship Confirmations (Confirm / Extend / Reject + reminders), Manual & Self-Contained Auto-Promotions (Cycles, Rules, Assessments, Bulk Upload — zero PMS/Academy dependency) | Phase 1 | `L1` / `L3` / `L5+` |
| **PIP, Resignation, Absconding & Exit** | PIP with Immutable Timeline & Reminders, Resignation (Self/On-Behalf/Manager/HR/Withdraw/Escalation), Configurable Multi-Stage Absconding (hard safety rule: no auto-terminate without HR approval!), Multi-Dept Clearance/No-Dues, Summary & Detailed FnF Settlement Slips | Phase 1 | `L1` / `L3` / `L5+` / `L6` |
| **Letters, Policies, Feedback & Reports** | Letter Request/Approval/Single & Bulk Issuance, Playwright PDF + Devanagari support, Mandatory Digital Acknowledgement + Signature Gate, HR Policy Library, Custom Feedback Campaigns, HR Reports (Attrition, Replacement, Headcount, Transfer, Deputation, BGV, PF) & Safe Custom Report Builder | Phase 1 | `L1` / `L5+` |

---

## 4. Module 2 — Attendance & Leave (`M2`)

| Sub-Domain | Capabilities | Target Phase | Role Rank |
|---|---|---|---|
| **Dashboards & Heat Map** | HR & Manager Attendance Dashboards (subtree & geo hierarchy), Stat Drilldowns, Late/Early-Exit Lists, Presence Heat Map (Red/Amber/Green coverage grid) | Phase 2 | `L2` / `L3` / `L4` / `L5+` |
| **Biometric & PWA Punch** | Pluggable Biometric MSSQL (`[dbo].[attlog]`) + Webhook Push Connectors, Historical Chunked Sync Jobs, Card-History Effective-Date Mapping, Mobile PWA Geofence + MediaPipe Active Face Liveness Punch + IndexedDB Offline Queue, Manual HR Punch | Phase 2 | `L1` (self) / `L5+` (manual/sync) |
| **Daily & Monthly Engine** | Night-Shift Circular Time Math, Half-Day Attribution (`P:A` vs `A:P`), Deductible Late & Ignore-Late (Single/Bulk), Auto-Attendance Exemptions, Cross-Month Sandwich Engine + `predict-sandwich`, Forward-Chain Monthly Recompute, Salary-Days Override, Scoped Attendance Freeze, Daily & Monthly Excel Imports | Phase 2 | `L1` / `L2–L4` / `L5+` |
| **Requests & Regularisation** | Leave, EWD (`Paid` / `Accrued Leaves` / `Hybrid` / `Adjust Absent`), On-Duty / Business Travel, WFH, Geofence Exception, Missing-Punch Regularisation (Single & Bulk Approve, SoD enforced) | Phase 2 | `L1` / `L2–L4` / `L5+` |
| **Leave Ledger, Grants & Roster** | Immutable Double-Entry Leave Ledger & Register (+ Excel import), Early Leave Grants with Future Repayment Schedule, Comp-Off FIFO Credits & Expiry Engine, Team Leave Planner, Weekly/Monthly Shift Roster (Grid + Publish + Excel Import/Export), 12 BullMQ Attendance Scheduled Jobs, Muster Roll / Register / Exception / Leave Balance Reports | Phase 2 | `L1` / `L2–L4` / `L5+` |

---

## 5. Module 3 (`Payroll`) & Module 4 (`Income Tax`)

| Sub-Domain | Capabilities | Target Phase | Role Rank |
|---|---|---|---|
| **Payroll Dashboards & Structures** | Self & Admin Payroll Dashboards, Month-over-Month Variance, Salary Templates (+ Clone) & Topological CTC Builder, Pay Structures (Monthly / Hourly+OT+Min Guarantee / Piece-Rate) + Maker-Checker Approval + Bulk Import | Phase 3 | `L1` (self) / `L6+` *(Exec Comp Shield)* |
| **Monthly Payroll & Disbursal** | BullMQ Batch Salary Generation (`draft → hold → finalized → paid`), Multi-Segment Mid-Month Splits, Arrears & Hold-Release Carry-Forward, Additional Earnings/Deductions/Variable Pay (+ `tds-freeze`), Benefits & Monthly Accruals, Payment Disbursal Batches + Configurable Bank Transfer Export (`salary` & `reimbursement`), Payslip PDFs, Bulk ZIP & Chunked Emailing | Phase 3 | `L1` (own finalized/paid) / `L6+` |
| **Reimbursements** | Component & FY Slab Setup, Bulk Annual Plan Generation (Special-Allowance Carve-Out validation + `is_additional` + Reopen), Monthly Claims (Carry-Forward Entitlement Ledger + `is_fixed` rules + Freeze Guard), Prorated Payouts & Reimbursement Slip PDFs | Phase 3 | `L1` / `L6+` |
| **Statutory Payroll Reports** | Dynamic Salary Register, Salary Annexure, EPF Report & Official `#~#` ECR `.txt`, ESI Return, PTAX Report, LWF Report, NPS Report, Bonus Report, Gratuity Report, Reimbursement Report (`component_wise` & `overall`) | Phase 3 | `L6+` *(audited PII)* |
| **Dedicated Income Tax (`M4`)** | FY-Versioned Tax Setup (Sections, Saving Heads, Old & New 115BAC Slabs + Copy-to-FY), Live Side-by-Side Regime Comparator, Employee Declarations & Proof Uploads, Section-Level Verify / Raise-Issue / Verify-All / Freeze / Unfreeze (SoD enforced), Variable Pay Single-Month TDS Carving, Tax Sheet, Form 24Q (Q1–Q4), 68-Column TRACES Annexure II & Form 16 (Part B) PDF | Phase 4 | `L1` (self) / `L6+` |

---

## 6. Module 5 — Recruitment & Onboarding (`M5`)

| Sub-Domain | Capabilities | Target Phase | Role Rank |
|---|---|---|---|
| **Dashboards & Seat Budget** | Recruiter, HR, Openings & Onboarding Dashboards; Budgeted Seat Master (+ Excel upload, Unseated Employees, Occupancy Reconciliation) | Phase 5 | `L5+` |
| **Requisitions, Openings & Sourcing** | Multi-Level Talent Requisitions (Levels 1–6 + Slot Counters), Openings (Seat-Counted / Independent Pool / Site Manager Self-Hiring), Public SSR SEO `/careers` Portal (JSON-LD `JobPosting`, Lighthouse SEO 100), Internal Openings & Employee Referrals, Bulk Applicant Resume Pool | Phase 5 | `Public` / `L1` / `L2` / `L5+` |
| **ATS, Interviews & Offers** | AI Resume Parser, AI ATS Match Scoring & Ranked Bench, Screening Auto-Reject, Fraud Blacklist & Re-Apply Cooldown, Recruiter Engagement Lock, Multi-Round Interview Scheduler (Google Meet OAuth) + Structured Feedback, Xobin Assessment Integration, Offer CTC Breakdown + Negotiation (`hideNegotiation` guard) + Approval Chain + Dynamic Offer PDF + Candidate Acceptance Portal (`L0`) | Phase 5 | `L0` / `L2` / `L5+` |
| **Pre-Joining, BGV & Atomic Hire** | Item & Section-Level Pre-Joining Verification, SpringVerify BGV & Aadhaar/PAN/Bank KYC Webhooks, Passwordless Time-Bound Reference Checks (+ PDF Report), Medical Examination, Self-Contained Dept Onboarding Checklists (zero external Task dependency), **Atomic PostgreSQL `Candidate → Employee + Initial Pay Structure` Conversion**, Recruitment Reports (Offer-to-Join, TAT, Offered Status, Source Mix) | Phase 5 | `L0` / `L2` / `L4` / `L5+` |
