# 04 — Module Specifications: Core Masters, HrEmployee & Attendance

> [!NOTE]
> Every route in the greenfield API uses explicit, versioned, strongly-typed REST contracts under `/api/v1/<module>/*` protected by the global deny-by-default RBAC/ABAC/RLS middleware defined in `03_security_rbac_abac_and_data_isolation.md`. Generic `/api/db/*` routes are completely eliminated.

---

## MODULE 0 — Core Platform, Auth & Foundational Masters (`core`)

Consolidates all **48 foundational enterprise masters** into a clean, normalized, multi-tenant PostgreSQL module.

### 1.1 Master Data Catalog

| Domain Group | Normalized Entities (Fixing Legacy Naming Debt) | Key Rules & Constraints |
|---|---|---|
| **Org & Geography** | `organizations`, `regions` *(legacy Zone)*, `areas` *(legacy Region)*, `clusters`, `locations` *(replaces deprecated Store; enum: `corporate \| store \| warehouse \| nso`)*, `city_categories`, `geo_fences` (polygon/radius lat/lng + accuracy tolerance) | Strict parent FK chain (`region → area → cluster → location`); state/city ISO codes from normalized India geography table |
| **Org Structure** | `departments` (`department_type` matches `location_type`), `sub_departments`, `department_function_heads` (unique per `department_id + location_id`, multi-head join table), `designations` (`requires_bgv`, `has_store_hiring_access`, `designation_code`), `designation_categories`, `grades` (`min_sensitivity_rank`), `bands`, `skills`, `languages`, `employee_meta_fields` | Master change requests (`location-request`, `department-request`, `designation-request`) follow maker-checker approval workflow |
| **RBAC & Governance** | `users`, `roles` (`rank_level` 0–8, `can_view_confidential_comp`), `permissions` (static seeded catalog), `role_permissions`, `user_roles`, `user_geo_scopes`, `approval_workflows` (multi-level configurable routing chains), `freeze_windows` (`attendance \| payroll \| reimbursement \| tax`, scoped by org/dept/designation/employee) | Zero flat/unranked roles; Redis instant invalidation on any grant mutation |
| **Attendance Masters** | `shifts` (start/end, night-shift cross-midnight flag, grace mins, half-day/full-day min hours), `schedules` (weekly off patterns, alternate Saturday rules), `holiday_calendars` (location/state scoped + optional/restricted holidays), `leave_types`, `leave_policies` (accrual frequency, carry-forward cap, encashment, sandwich rule flags, max consecutive days, probation eligibility), `presence_heatmap_configs` | Effective-dated assignments via `DATERANGE` with non-overlapping GiST constraints |
| **Payroll & Statutory Masters** | `financial_years`, `salary_components` (earning/deduction/benefit/reimbursement, taxable, PF/ESI/PTAX/LWF flags, dependency formula), `salary_templates`, `min_wage_rates` (by state + city category + skill level), `ptax_slabs` (state-wise monthly/Feb-adjusted slabs), `lwf_configs` (state-wise employee/employer share & cycle), `allowance_configs`, `benefit_types` | Versioned by `effective_from` / `effective_to` so historical payroll recalculations always use the statutory rate active in that period |
| **HR & Recruitment Masters** | `probation_masters`, `internship_masters`, `notice_period_masters`, `notice_types`, `resignation_reasons`, `exit_statuses`, `deputation_transfer_policies`, `promotion_cycles`, `promotion_rules`, `promotion_reasons`, `promotion_assessments`, `clearance_setups`, `clearance_flows`, `hr_policy_categories`, `hr_policies`, `org_documents`, `letter_templates` (Handlebars + Devanagari support), `message_templates` (Email/SMS/Push), `job_masters`, `question_banks` (Opening, Candidate, Interview Feedback, Reference, BGV), `onboarding_checklist_masters`, `contractors` | Versioned templates with live sandbox preview before publishing |

### 1.2 Key Core APIs

- **Auth**: `POST /api/v1/auth/{login, otp/send, otp/verify, oauth/google, refresh, logout, forgot-password, reset-password, change-password}`, `POST /api/v1/auth/mfa/{enroll, verify}`, `GET /api/v1/auth/me`, `POST /api/v1/auth/admin/reset-password` (`L7+`, strictly `actor_rank > target_rank`).
- **RBAC Admin**: `GET/POST/PATCH /api/v1/core/roles`, `PUT /api/v1/core/roles/:id/permissions`, `PUT /api/v1/core/users/:id/roles-and-scopes`.
- **Platform Services**:
  - **Sequence Generator**: `POST /api/v1/core/sequences/{next,reconcile}` (atomic org-scoped Employee Codes, Biometric Card Numbers, Requisition IDs, Letter Ref Numbers).
  - **Notifications & Web Push**: `GET /api/v1/core/notifications`, `POST /api/v1/core/push/{vapid-key,subscribe}` (owned natively by `M0 Core`, with Safari user-gesture prompt support) + SSE stream (`GET /api/v1/core/events/stream`).
  - **Address & Geo Lookup**: `GET /api/v1/core/places/{search,detail/:placeId,postal/:pinCode,reverse-geocode}` (Redis-cached Google Places proxy).
  - **Google Meet OAuth**: `GET/POST /api/v1/core/organizations/:id/google-meet/{auth-url,callback,validate}` (encrypted refresh tokens for automated interview video links).
  - **AI Gateway**: `POST /api/v1/core/ai/{generate-jd,parse-resume,ats-score}` (quota-tracked `ai_usage_logs`).
  - **Master Bulk Imports**: `POST /api/v1/core/imports/{city,department,department-function-head,designation,location,holiday-calendar}/{preview,commit}`.
  - **Dashboard Config & Multi-Currency**: `GET/PUT /api/v1/core/dashboard-config`, `GET /api/v1/core/currencies`.
- **Background Jobs**: `GET /api/v1/core/jobs/:jobId` + `GET /api/v1/core/jobs/:jobId/stream` (SSE real-time progress for imports, payroll runs, PDF zips).

---

## MODULE 1 — `HrEmployee` Lifecycle (`hremployee`)

Covers the entire hire-to-retire employee journey with strict **Self / Manager (`L2–L4`) / HR (`L5+`)** isolation.

### 1.1 Core Capabilities & Parity Matrix

1. **Employee 360 Master & Vault**:
   - Unified profile: Personal details, Current & Permanent address, Emergency/Family/Nominee details, Qualifications + proof uploads, Prior Experience & References, Employment & Org mapping (`department`, `designation`, `designation_effective_date`, `grade`, `location`, `permanent_location`, `reporting_manager_id`, `employment_type`), Effective-dated Shift/Schedule/Holiday/Leave-Policy history, Biometric Card Number (mandatory `card_no_effective_from` when changed!), Geotagging flag (changing `is_geotagging_allowed` automatically clears enrolled face embedding for re-enrollment), and Bank/Statutory IDs stored encrypted in `employee_pii_vault`.
   - **Pre-save Conflict Checks**: Email uniqueness, Aadhaar HMAC blind-index conflict check (detecting re-hires, non-rehireable alumni, or fraud-flagged candidates!), and Location Minimum Wage compliance check.
   - **Off-Roll / Contractor Manpower**: Dedicated Contractor master, Off-Roll employee lifecycle with configurable KYC gates (`OFFROLL_VERIFY_AADHAAR`, `PAN`, `BANK`), Off-Roll Approvals, My Manpower & Off-Roll Reports.
   - **Bulk Import Engine (Staging Pattern)**: Supports New Employee, Off-Roll, Basic Update, Bank Update, PF/UAN Update, Card Update, and Geotagging Update Excel uploads via a 3-stage **Upload → Validate & Preview (row-level errors) → Atomic Commit** BullMQ workflow with downloadable error CSVs.
2. **Organisation Structure & Leadership**:
   - Interactive zoomable Org Chart powered by PostgreSQL `ltree` subtree queries:
     - **Self Team Structure (`/hr/team-structure`)**: Scoped strictly to `actor.org_path` subtree + immediate upward reporting line (names/titles/photos only—zero PII/salary!).
     - **Full Org Structure & Leadership (`/hr/org-structure`, `/hr/leadership`)**: Gated by `hr.org_chart:read` with responsive card-tree fallback on mobile (eliminating legacy mobile hiding).
3. **Employee Transfers & Replacement History**:
   - Inter-location, inter-department, inter-manager, and deputation transfers governed by `deputation_transfer_policies`.
   - Tracks `effective_date`, optional backfill replacement (`employee_replacements`), multi-step approval (Current Manager → Receiving Manager → HR), and automated effective-date application via scheduled job (rebuilding `org_path` subtree atomically!).
4. **Probation & Internship Confirmation**:
   - Auto-triggers confirmation workflows before `probation_end_date` / `internship_end_date`.
   - Outcomes: **Confirm** (auto-generates Confirmation Letter + updates status & leave policy eligibility), **Extend** (with revised date & remarks), or **Reject / Terminate**.
5. **Promotion Requests (Manual & System-Recommended)**:
   - Supports Self/Manager-nominated promotions and System Auto-Promotion eligibility runs (`promotion_cycles`, `promotion_rules`, `promotion_assessments`, `promotion_history`).
   - Approved promotion atomically updates `designation`, `designation_effective_date`, `grade`, triggers Pay Structure revision request in `M3`, and generates Promotion Letter.
6. **Performance Improvement Plan (PIP)**:
   - Shared role-scoped views (`Self` / `Manager` / `HR`), structured goals & review milestones, immutable `pip_timeline_events`, automated reminder crons, and closure outcomes (`Completed Successfully`, `Extended`, `Initiated Separation`).
7. **Resignation, Absconding, Clearance (No-Dues) & FnF**:

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> ResignationSubmitted : Employee / HR On-Behalf
    ResignationSubmitted --> ManagerReview : Notice Period Calculated
    ManagerReview --> HRReview : Manager Approved / Retention Failed
    ManagerReview --> Active : Withdrawn / Retained
    HRReview --> OnNotice : LWD Finalized
    OnNotice --> ClearanceInProgress : Multi-Dept No-Dues Triggered
    ClearanceInProgress --> ClearanceComplete : All Dept Sign-offs Done
    ClearanceComplete --> FnFInitiated : Payroll FnF Calculated
    FnFInitiated --> Exited : FnF Settled + Relieving Letter Issued

    Active --> AbscondingNotice1 : Uninformed Absence >= N Days (Cron)
    AbscondingNotice1 --> Active : Employee Reported & Regularised
    AbscondingNotice1 --> AbscondingNotice2 : No Response (Show Cause)
    AbscondingNotice2 --> AbscondingTerminated : Termination Letter + Mark Inactive
```

   - **Multi-Department Clearance (No-Dues)**: Auto-spawns department clearance tasks (`IT`, `Admin`, `Store Ops`, `Finance`, `Reporting Manager`, `HR`) per `clearance_flows` with recovery/deduction amounts feeding directly into Payroll FnF.
   - **FnF Clearance Slip**: Generates Summary & Detailed FnF PDF slips and syncs `fnf_status = cleared` directly inside PostgreSQL (no fragile `alsoUpdateIn` sync!).
8. **Dynamic Letter Generation, Approvals & Digital Acknowledgement**:
   - Full **Letter Request & Approval (`approve-letters`)** + **Single & Bulk Letter Issuance (`generate-letters`, `bulk-add`, `bulk-generate`, `bulk-send-generated`, `send-uploaded-document`, `validate-employee-codes`)** lifecycle.
   - Playwright PDF Worker renders Offer, Appointment (`above_asm_appointment_letter`), Confirmation, Internship, Promotion, Relieving, Absconding Warning/Termination, FnF Slip, and Admin-configured Dynamic Letters with full **English + Devanagari (Hindi)** font support.
   - Tracks `letter_issuances` with mandatory blocking post-login **Employee Digital Acknowledgement** + signature upload gate (`signature_required` / `my-signature`) and reminder crons.
9. **Employee Transfers, Function History & Custom Feedback Campaigns**:
   - Dedicated Operations Transfer view (`employees-transfer`) alongside HR/Manager views, bulk Excel transfer imports (normal & pre-approved), **Employee Replacement History** (`create/update/cancel/pending/reportees`), and **Employee Function Transfer Requests (`employee_function_history`)** with bulk Excel import.
   - **Custom Employee Feedback Campaigns** (`self-feedbacks`, `hr-feedbacks`, `feedback_campaigns`, `custom_feedback_question_banks`) for structured exit/onboarding/pulse surveys.
   - **Master Change Request Workflows** (`location-request`, `department-request`, `designation-request`) + **Bulk Holiday Calendar & Bulk Leave Policy Assignments**.
10. **HR Dashboards, Documents & Custom Reports**:
   - Role-scoped My Dashboard, SM Dashboard, HR Dashboard (headcount, attrition, compliance pending actions, birthdays/anniversaries), Employee ZIP export (profile PDF + all docs, strictly `L5+` & `actor_rank > target_rank`), Master Sheet export, PF Reports, Analytics Exports (**Attrition Dashboard, Attrition Replacement, Employee Transfer, Deputation Report, BGV Status, Dept/Designation Headcount**), and safe parameterized **Custom Report Builder** (whitelisted columns only—zero raw SQL/NoSQL injection, strictly RLS-enforced!).

> [!NOTE]
> **Strict Core Scope:** Non-core domains such as Academy/LMS, Warehouse Productivity, Assets, Tasks, PMS, Overtime, and Tour Expense Claims are permanently excluded from Core HR so the platform stays lean, maintainable, and domain-focused.

### 1.2 Key HrEmployee APIs

- `GET/POST /api/v1/hr/employees`, `GET/PATCH /api/v1/hr/employees/:id`, `POST /api/v1/hr/employees/:id/deactivate`
- `POST /api/v1/hr/employees/:id/pii/unmask` *(audited reason required, `L5+`)*
- `GET /api/v1/hr/org-chart` (`?scope=self|org`), `GET /api/v1/hr/leadership`
- `GET/POST /api/v1/hr/transfers`, `POST /api/v1/hr/transfers/:id/{approve,reject}`
- `GET/POST /api/v1/hr/confirmations/:id/{accept,extend,reject}`
- `GET/POST /api/v1/hr/promotions`, `POST /api/v1/hr/promotions/:id/{approve,reject}`
- `GET/POST /api/v1/hr/pips`, `POST /api/v1/hr/pips/:id/timeline`
- `GET/POST /api/v1/hr/resignations`, `POST /api/v1/hr/resignations/:id/{review,approve,reject,withdraw,remind-manager}`
- `GET/POST /api/v1/hr/absconding`, `POST /api/v1/hr/absconding/:id/issue-notice`
- `GET/POST /api/v1/hr/clearances`, `PUT /api/v1/hr/clearances/:id/departments/:deptId/signoff`, `POST /api/v1/hr/clearances/:id/fnf`
- `POST /api/v1/hr/letters/generate`, `POST /api/v1/hr/letters/:id/acknowledge`
- `POST /api/v1/hr/imports/:type/{preview,commit}`, `GET /api/v1/hr/reports/{master-sheet,attrition,headcount,pf,custom}`

---

## MODULE 2 — `Attendance` & Leave Engine (`attendance`)

Delivers exact attendance tracking, shift rostering, double-entry leave accounting, and mobile-first PWA geofenced/biometric check-in.

### 2.1 Core Capabilities & Engines

1. **Dual Punch Ingestion Pipeline**:
   - **Biometric MSSQL Connector (`biometric-sync` BullMQ worker)**: Resilient, high-watermark cursor poller reading external vendor biometric punch databases (plus webhook push support), mapping `card_no` via `employee_card_history` (respecting `effective_from` dates!), deduplicating via `idempotency_key`, and writing `raw_punch_events`.
   - **Mobile-First PWA Geofence + Face Verification Punch**:
     - Browser Geolocation API validates coordinates against assigned `geo_fences` (Haversine distance + GPS accuracy threshold check; rejects suspicious mock/zero-accuracy readings).
     - Live camera capture with `@mediapipe/tasks-vision` liveness check (blink/head-turn challenge) + server-side cosine similarity match against AES-encrypted `employee_pii_vault.face_embedding_enc` (threshold configurable per org).
     - **Offline PWA Queue**: If a store employee loses connectivity, encrypted punch payload (with client monotonic clock + geofence coordinates + selfie blob) queues in IndexedDB, syncs automatically on reconnect, and flags `pending_sync_verification` if clock skew exceeds 5 minutes.
2. **Shift Roster Management**:
   - Weekly/monthly roster planner for Store Managers (`L2`), Line Managers (`L3`), and HR (`L5+`), supporting bulk Excel upload/download, weekly-off overrides, night shifts crossing midnight, and Employee "My Roster" + "My Holiday Calendar" mobile views.
3. **Deterministic Daily & Monthly Attendance Aggregation (`packages/calc-engine/attendance`)**:
   - Evaluates `raw_punch_events` + `shift_roster` + `holiday_calendar` + approved `attendance_requests` + `attendance_regularisations` into daily statuses: `P` (Present), `HD` (Half Day), `A` (Absent), `L` (Leave), `WO` (Week Off), `H` (Holiday), `CO` (Comp Off), `TR` (Tour), `WFH`, `EWD` (Extra Working Day), `MP` (Missing Punch), `LWP` (Leave Without Pay).
   - **Sandwich Rule Engine**: Configurable per `leave_policy` — detects `A/L` bracketing `WO` or `H` across month boundaries and converts intervening off-days atomically (including cross-month carry adjustment).
   - **Auto-Attendance Rules**: Supports configured auto-present exemptions (e.g., field/leadership designations).
   - **Monthly Attendance Summary**: Computes exact `total_days`, `present_days`, `paid_leaves`, `unpaid_leaves (LWP)`, `week_offs`, `holidays`, `comp_offs`, `late_marks`, `overtime_hours`, `payable_days` — directly read by Payroll (`M3`) with **zero cross-DB sync lag**!
4. **Requests & Regularisation Workflows**:
   - Unified request engine supporting **Leave**, **EWD (Extra Working Day)**, **Tour (Local/Outstation)**, **WFH**, **Geofence Exception**, and **Attendance Regularisation** (missing punch / wrong shift / biometric failure).
   - Multi-level approval via `approval_workflows` (Manager → HR where required), enforcing Segregation of Duties (`approver != applicant`) and monthly **Freeze Window** locks.
5. **Double-Entry Leave Ledger & Comp-Off Register**:
   - Replaces mutable balance counters with an immutable **Double-Entry `leave_ledger_entries`** ledger (`accrual`, `early_grant`, `debit`, `reversal`, `carry_forward`, `lapse`, `encashment`) — preventing race conditions via PostgreSQL row locks (`SELECT ... FOR UPDATE`) and providing a complete audit trail (`Leave Register`).
   - **Comp-Off Engine**: Approved EWD/Holiday work automatically issues expiry-dated `comp_off_credits` (FIFO consumption when employee applies for Comp-Off leave, automated expiry reminders & lapse cron).
6. **Presence Heat Map & Manager/HR Dashboards**:
   - Real-time Store/Cluster/Area/Region presence heat map (`presence_heatmap_configs` thresholds: Red/Amber/Green staffing levels) for Store Managers (`L2`), Area/Cluster/Regional Managers (`L4`), and HR (`L5+`).
   - Team Leave Planner calendar view (prevents under-staffing stores before approving concurrent team leaves).
7. **Scoped Attendance Freeze Windows**:
   - Locks attendance edits, regularisations, and request approvals for a frozen date range (scoped by Org / Department / Designation / Employee) prior to Payroll cut-off. Unfreezing requires `attendance.freeze:override` (`L6/L7`) + audit reason.

### 2.2 Attendance Scheduled Jobs (BullMQ Repeatable Jobs)

1. `biometric-sql-sync` (every 15 mins) — pull MSSQL punches & enqueue affected employee daily recomputes.
2. `daily-attendance-rollup` (nightly 01:00 IST) — compute prior day statuses, late/early marks, full-day hours check.
3. `missing-punch-alert` (daily 10:00 IST) — notify employees & managers of single-punch days.
4. `regularisation-reminder` (3 days before payroll cutoff) — alert employees with unregularised days.
5. `pending-requests-reminder` (daily 09:30 IST) — escalate unactioned manager approvals > 48h.
6. `roster-reminder` (weekly Friday) — remind Store/Line Managers to publish next week's shift roster.
7. `absconding-detector` (daily 02:00 IST) — detect N consecutive uninformed absences and trigger `M1` Absconding Case workflow.
8. `leave-accrual-and-expiry` (monthly 1st / FY-end) — credit periodic leaves, lapse expired comp-offs/leaves, send expiry warnings.

### 2.3 Key Attendance APIs

- `POST /api/v1/attendance/liveness-challenge`, `POST /api/v1/attendance/punch` (PWA geofence + face check, idempotent), `POST /api/v1/attendance/manual-punch` (`L5+`), `GET /api/v1/attendance/punches`, `GET /api/v1/attendance/reverse-geocode`
- `GET /api/v1/attendance/daily` (`?scope=self|team|org`), `POST /api/v1/attendance/daily/:id/ignore-late` (+ `bulk-ignore`), `GET /api/v1/attendance/monthly`, `PUT /api/v1/attendance/monthly/:id/salary-days`, `GET/PUT /api/v1/attendance/cycles`, `POST /api/v1/attendance/recompute` (`L5+` async job), `POST /api/v1/attendance/auto-attendance/{assign,unassign}`
- `GET/POST /api/v1/attendance/requests` (`type=leave|ewd|tour|wfh|geofence`), `POST /api/v1/attendance/requests/predict-sandwich` *(pre-submission preview)*, `POST /api/v1/attendance/requests/:id/{approve,reject,cancel}`, `POST /api/v1/attendance/requests/bulk-approve`
- `GET/POST /api/v1/attendance/regularisations`, `POST /api/v1/attendance/regularisations/:id/{approve,reject}`, `POST /api/v1/attendance/regularisations/bulk-approve`
- `GET/PUT /api/v1/attendance/roster`, `POST /api/v1/attendance/roster/{publish,save-weekly,save-by-location-type,import,export}`
- `GET /api/v1/attendance/leave-ledger`, `GET/POST /api/v1/attendance/leave-grants/{eligibility,grant}` (`L5+`), `GET/POST /api/v1/attendance/comp-offs`, `GET /api/v1/attendance/comp-offs/balances` (`?status=active|expired`)
- `GET /api/v1/attendance/heatmap`, `GET /api/v1/attendance/dashboard`, `POST /api/v1/attendance/imports/{daily,monthly,comp-off,leave-register}`, `GET /api/v1/attendance/reports/{register,exception,muster-roll,leave-balance,custom}`
