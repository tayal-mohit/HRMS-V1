# 05 — Module Specifications: Payroll, Income Tax & Recruitment

> [!IMPORTANT]
> **Financial & Statutory Integrity Rule:** All monetary calculations in Modules `M3` (Payroll) and `M4` (Income Tax) run exclusively inside the pure, deterministic `packages/calc-engine` using **integer paise / arbitrary-precision decimals** (zero IEEE-754 float drift) and store persisted values in PostgreSQL `NUMERIC(14, 2)` columns. Every calculation result stores an immutable `calculation_snapshot` JSONB audit record showing the exact inputs, slab rates, and rules applied at generation time.

---

## MODULE 3 — `Payroll` & Reimbursements (`payroll`)

Strictly isolated to **Self (`L1+`, own finalized/paid slips only)**, **Payroll Specialists (`L6`, standard workforce `is_confidential_comp = false`)**, and **Executive/Finance Heads (`L7+`)**.

### 3.1 Pay Structure & Compensation Models

1. **Salary Templates & Components**:
   - Reusable templates defining earnings, employer benefits, deductions, reimbursements, performance pay, and incentives (`allow_above_ctc`, `enable_performance`, `enable_incentive`, `enable_nps`, `is_bonus_applicable`).
   - Supports formula-driven components (% of CTC, % of Gross, % of Basic, fixed amount, slab-based, net-payable-based with template max-limit overrides).
2. **Three Supported Pay Calculation Modes** *(full parity with legacy `EmployeeSalaryStructure`)*:
   - **Fixed Monthly CTC**: Standard salaried breakdown prorated by `payable_days / total_month_days` (handling mid-month joiners, mid-month salary revisions split across date segments, and LWP).
   - **Hourly Pay**: Driven by `hourly_attendance_source` & `hourly_rate`, optional `overtime_applicable` multiplier, and `min_monthly_guarantee` floor.
   - **Piece-Rate Pay**: Driven by `piece_rate_activity_types` × `rate_per_unit` × verified activity volume.
3. **Structure Change Approval Workflow (`pay_structure_requests`)**:
   - Non-overlapping temporal contracts enforced by PostgreSQL `EXCLUDE USING gist (employee_id WITH =, effective_range WITH &&)`.
   - Any revision requires **Maker → Checker approval** (Segregation of Duties: creator cannot approve); backdated effective dates automatically compute **Arrear Credits/Debits (`employee_arrears`)**!

### 3.2 Reimbursement Subsystem (Plan, Claims & Special-Allowance Carve-Out)

Full enterprise flexi-benefit & monthly reimbursement engine:

- **Reimbursement Setup**: `reimbursement_components` (`name`, `code`, `max_monthly_limit`, `is_fixed` flag for bill-free fixed allowances) and `reimbursement_slabs` (per FY CTC band granting annual/monthly limits per component).
- **Annual Reimbursement Plan (`reimbursement_plans`)**:
  - Bulk-generated per FY from active Pay Structures via BullMQ (`pending → submitted → approved`).
  - **Hard Validation Invariant**: Total monthly declared reimbursement **MUST NOT exceed** the employee's Special Allowance (`sp_allowance`) component. HR (`L6+`) can append an additional component to a `submitted` plan (`is_additional = true`, capped by `max_amount`) without mutating the master slab.
  - **Payroll Carve-Out Rule**: During monthly salary generation, the approved monthly reimbursement total is **carved out of Special Allowance** (`sp_allowance_net = max(0, base_sp_allowance - monthly_reimbursement_declared)`) so salary and reimbursement payouts **never double-count**.
- **Monthly Reimbursement Claims (`reimbursement_claims`)**:
  - Lifecycle: `draft → submitted → approved → paid` (status-tabbed UX).
  - **Carry-Forward Entitlement Engine**: `available_amount = planned_amount + brought_forward_amount` within the FY (accruing from plan `effective_from`; only `approved`/`paid` claims consume balance). Fixed components (`is_fixed = true`) auto-populate `claimed_amount = available_amount`, `carried_forward = 0`, read-only without bill upload.
  - **Prorated Payout (`employee_reimbursements`)**: Approved claim amounts prorate by payable days at Payroll Processing and flow into a separate **Reimbursement Bank Transfer Report** (never overlapping Salary Bank Transfer).
  - **Reimbursement Freeze Guard**: Blocks all create/edit/approve/pay writes for frozen months.

### 3.3 Monthly Payroll Processing Pipeline

```mermaid
stateDiagram-v2
    [*] --> PreCheck : Verify Attendance & Reimbursement Freeze
    PreCheck --> Generating : Enqueue BullMQ payroll-calc Batch
    Generating --> Draft : Per-Employee Calculation + Snapshot Stored
    Draft --> Hold : Flagged by Payroll Admin (Carry-Forward Hold)
    Draft --> Finalized : Payroll Review Approved (L6/L7)
    Hold --> Finalized : Hold Released -> Auto Hold-Release Arrear Next Cycle
    Finalized --> PaymentBatch : Bank Transfer Sheet Generated
    PaymentBatch --> Paid : UTR & Payment Date Recorded -> Payslips Unlocked & Emailed
```

#### Exact Calculation Order inside `packages/calc-engine/payroll`:
1. **Load Inputs**: Active Pay Structure date-segments, Monthly Attendance snapshot (`payable_days`), Approved Additional Earnings / Deductions / Variable Pay, Pending Arrears & Carry-Forward Hold Releases, Approved Reimbursement Carve-Out, Active Benefits/Accruals, and Employee `M4` Income Tax Monthly TDS + Variable Pay TDS Carve.
2. **Prorate Earnings**: Prorate fixed earnings by segment payable days; apply Special Allowance reimbursement carve-out; add Additional Earnings, Variable Pay, Arrears, and Hold-Release Arrears.
3. **Compute Statutory Deductions & Employer Contributions**:
   - **EPF / EPS / EDLI**: Employee 12% + Employer 12% (8.33% EPS capped on ₹15,000 wage ceiling + 3.67% EPF + EDLI/Admin charges), configurable PF wage ceiling vs actual Basic+DA.
   - **ESI**: Applicable when Gross <= ₹21,000 (or ₹25,000 for PwD) and within ESIC contribution period (Apr–Sep / Oct–Mar lock-in rule!): Employee 0.75%, Employer 3.25% (rounded up to next rupee per ESIC rule).
   - **Professional Tax (PTAX)**: State-wise slab lookup from employee's `location.state` (including February higher-slab adjustment for Maharashtra, Karnataka, etc.).
   - **Labour Welfare Fund (LWF)**: State-wise cycle (monthly / semi-annual June & Dec / annual) employee + aligned employer share (`alignEmployerLwfShare`).
   - **NPS (Employer u/s 80CCD(2))**: Capped to statutory % of Basic (10% Old / 14% New Regime).
   - **Income Tax TDS**: Pulled atomically from Module `M4` (`regular_monthly_tds + variable_pay_month_tds` or `manual_tds` override).
   - **Other Deductions & FnF Recoveries**: Loan/advance recoveries, notice-period recovery, clearance no-dues recoveries.
4. **Net Pay & Negative-Salary Protection**: Compute `net_pay = total_earnings - total_deductions`; if `< 0`, flag `discrepancy` and auto-place on `hold` for Payroll review (never silently emit negative bank transfers!).
5. **Payment Disbursal & Bank Transfer Reports**:
   - **Bank Transfer Excel (`salary` & `reimbursement`)**: Pulls strictly `finalized` records (never `draft`, `hold`, or `paid`), maps `bank_transfer_amount`, decrypted Bank/IFSC/Account (audited!), flags missing bank details or `<= 0` amounts in Remarks, and leaves UTR/Payment Date blank for bank upload. Uploading bank confirmation CSV marks batch `paid` with UTR + payment date.
   - **Payslip PDFs, Bulk Downloads & Bulk Emailing**: Playwright renders clean branded PDFs; supports Single Slip Download/Share, **Download Bulk Salary Slips ZIP**, and **Email Salary Slips** (auto-chunked < 25 MB per email via `doc-render` BullMQ worker) + **Reimbursement Slip PDF** (`by-payout` or `by-claim`).
   - **Statutory & Management Reports**: Salary Register, Salary Annexure, Current vs Previous Month Variance, Component-Wise Salary Data, **EPF ECR Text/Excel**, **ESI Return**, **PTAX Report**, **LWF Report**, **NPS Report**, **Gratuity Report**, **Bonus Report**, **Bank Transfer Report** (`salary` & `reimbursement`), and **Reimbursement Report** (`component_wise` multi-sheet & `overall` single-sheet summary).

### 3.4 Key Payroll APIs

- `GET/POST/PUT /api/v1/payroll/templates`, `POST /api/v1/payroll/templates/:id/clone`, `GET/POST/PUT /api/v1/payroll/structures`, `POST /api/v1/payroll/structures/:id/{approve,reject}`, `POST /api/v1/payroll/structures/import`
- `POST /api/v1/payroll/runs/generate` *(async BullMQ job)*, `GET /api/v1/payroll/runs`, `POST /api/v1/payroll/runs/:id/transition` (`draft|hold|finalized|paid`), `POST /api/v1/payroll/runs/import`
- `GET /api/v1/payroll/slips/self`, `GET /api/v1/payroll/slips/:id/pdf`, `POST /api/v1/payroll/slips/{share/:id,download-bulk,email-batch}`
- `GET/POST /api/v1/payroll/{additions,deductions,variable-pay,arrears,benefits,payments}`, `POST /api/v1/payroll/additions/tds-freeze`, `POST /api/v1/payroll/benefits/accruals/generate-batch`
- `GET/POST/PUT /api/v1/payroll/reimbursements/{components,slabs,plans,claims}`, `POST /api/v1/payroll/reimbursements/plans/{generate-batch,approve,reopen,carry-forward,import}`, `POST /api/v1/payroll/reimbursements/plans/:id/add-component`, `POST /api/v1/payroll/reimbursements/claims/{approve,generate-payment-batch,import}`, `GET /api/v1/payroll/reimbursements/slips/:id/pdf`, `GET /api/v1/payroll/reimbursements/entitlement`
- `GET /api/v1/payroll/reports/{register,annexure,variance,component-wise,pf-ecr,esi,ptax,lwf,nps,gratuity,bonus,bank-transfer,reimbursement}`

---

## MODULE 4 — Dedicated `Income Tax` Module (`income-tax`)

Promoted from an embedded payroll sub-folder into a **clean, dedicated, Indian Income Tax compliant module** with real-time regime comparison and auditable proof verification.

### 4.1 Tax Setup Masters (FY-Versioned)

- `tax_slabs`: Versioned per `financial_year_id`, `regime` (`old | new_115bac`), and `age_bracket` (`standard < 60 | senior 60-79 | super_senior >= 80`), storing slab boundaries, rate %, standard deduction (`₹50,000` Old / `₹75,000` New—configurable per Budget year!), Section 87A rebate threshold & marginal relief rules, surcharge brackets (`10/15/25/37%` Old vs `25%` cap New), and Health & Education Cess (`4%`).
- `tax_declaration_sections` & `saving_heads`: Configurable sections (`80C`, `80CCD(1B)`, `80D`, `80E`, `80G`, `24(b)`, `Sec 10 HRA`, `LTA`, `Flexi`, `Prev Employer`) with statutory caps (`₹1,50,000` 80C, `₹50,000` 80CCD(1B), `₹2,00,000` 24(b) self-occupied home loan, etc.).

### 4.2 Employee Declaration & Verification Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Draft : Auto-Populated at FY Start / Employee Joining
    Draft --> Submitted : Employee Submits Regime + Declarations + Proofs
    Submitted --> UnderReview : Assigned to Tax Specialist (L6)
    UnderReview --> HasIssues : Section(s) Rejected with HR Remarks
    HasIssues --> Resubmitted : Employee Fixes Flagged Section(s) & Re-Uploads Proof
    Resubmitted --> UnderReview
    UnderReview --> Verified : All Sections Verified (Per-Section or Verify-All)
    Verified --> Frozen : Cutoff Freeze Applied (Locks Regime & Proofs)
    Frozen --> Draft : Explicit Admin Unfreeze / Reopen (Audited L6/L7)
```

### 4.3 Deterministic Tax Engine (`packages/calc-engine/income-tax`)

1. **Annual Income Projection (Apr–Mar FY)**:
   - Sums **actual finalized/paid salary** for completed FY months + **projected active contract salary** for remaining FY months (prorated from `joining_date` for mid-year joiners) + **Previous Employer Income** (carrying `tds_deducted` credit).
2. **Regime-Specific Exemptions & Deductions**:
   - **New Regime u/s 115BAC**: Allows **ONLY** Standard Deduction (`₹75,000`), Employer NPS u/s 80CCD(2), eligible flexi exemptions, and Previous Employer Income/TDS. Automatically strips all Old-Regime-only fields cleanly (preventing stale data bleed!).
   - **Old Regime**:
     - **Monthly HRA Exemption (Section 10(13A))**: Computed month-by-month as `MIN(actual_hra, metro ? 50% : 40% of basic, MAX(0, rent_paid - 10% of basic))`. Enforces mandatory **Landlord PAN** (encrypted in vault!) whenever annual rent > ₹1,00,000.
     - **Standard Deduction (Section 16(ia))**: `₹50,000` + PTAX paid (u/s 16(iii)).
     - **House Property Loss (Section 24(b))**: Capped at `₹2,00,000`, requiring Lender Name & Lender PAN.
     - **Chapter VIA**: 80C/80CCC/80CCD(1) combined cap `₹1,50,000`, 80CCD(1B) NPS cap `₹50,000`, 80D Medical Insurance (Self + Parents + Senior Citizen limits), 80E Education Loan Interest (no cap, Lender PAN required), 80G Specified Donations (50%/100% qualifying limit, Donee PAN & Address), LTA.
3. **Slab Tax, Rebate 87A, Surcharge & Marginal Relief**:
   - Computes progressive slab tax; applies Section 87A rebate (with New Regime marginal relief right above threshold!); computes Surcharge with **exact Marginal Relief** at ₹50L / ₹1Cr / ₹2Cr / ₹5Cr boundaries; adds 4% Health & Education Cess.
4. **Monthly TDS Spread + Variable Pay Single-Month Carving**:
   - Regular Monthly TDS = `MAX(0, (annual_tax_excl_var_pay - tds_already_paid) / remaining_months_in_fy)`.
   - **Variable Pay TDS Carving**: Computes marginal slab tax on bonus/variable pay (`tax(total_income) - tax(total_income - variable_pay)`) and records it in `variable_pay_tds_by_month["YYYY-MM"]` so **the full tax on a bonus is deducted in the exact payout month** instead of distorting subsequent months' net salary!
5. **Interactive Side-by-Side Regime Comparator**: Employees see live Old vs New Regime tax savings before locking their regime choice.
6. **Statutory Compliance Exports**:
   - Detailed **Employee Tax Sheet (Excel)** & **Tax Sheet Annexure**
   - **Quarterly Form 24Q (Q1–Q4)** TDS Return Export
   - **Annexure II** (Annual Salary & Deduction Breakdown for Q4 24Q)
   - **Form 16 (Part B)** PDF Generation per Employee + Bulk ZIP
   - Component-wise Income Tax Download

### 4.4 Key Income Tax APIs

- `GET/POST/PUT /api/v1/tax/setup/{financial-years,saving-heads,sections,slabs}` (`L6+`), `POST /api/v1/tax/setup/slabs/copy-to-fy` *(clones Old & New 115BAC slabs across Financial Years)*
- `GET /api/v1/tax/profiles/self`, `GET /api/v1/tax/profiles` (`L6+`), `GET /api/v1/tax/profiles/:id`
- `POST /api/v1/tax/profiles/populate-batch` & `POST /api/v1/tax/profiles/recalculate-batch` *(BullMQ)*
- `PUT /api/v1/tax/profiles/:id/declarations` *(strict self-owner check; blocked if frozen)*, `POST /api/v1/tax/profiles/:id/submit`
- `POST /api/v1/tax/profiles/:id/compare-regimes` *(instant stateless preview)*
- `POST /api/v1/tax/profiles/:id/sections/:section/{verify,raise-issue}`, `POST /api/v1/tax/profiles/:id/{verify-all,freeze,unfreeze}` (`L6+`, SoD enforced!)
- `GET /api/v1/tax/reports/{tax-sheet,tax-sheet-annexure,form-24q,annexure-2,form-16/:id,component-wise}`

---

## MODULE 5 — `Recruitment` & Onboarding (`recruitment` — Phase 2)

Cleanly decoupled from `HrEmployee` with an **atomic PostgreSQL transaction** converting onboarded candidates into Employees + Initial Pay Structures.

### 5.1 End-to-End ATS & Onboarding Flow

```mermaid
flowchart LR
    Seat["1. Bgt Seat Master (Headcount Budget)"] --> Req["2. Talent Requisition (Multi-Level Approval)"]
    Req --> Open["3. Job Opening (Seat-Counted / Independent Pool / Store Hiring)"]
    Open --> Source["4. Sourcing (Public /careers, Internal Openings, Referrals, Bulk Resume AI)"]
    Source --> ATS["5. ATS Screening (AI Resume Parse + Score + Ranked Bench + Auto-Reject)"]
    ATS --> Int["6. Interviews (Multi-Round Schedule + Structured Feedback + Xobin Test)"]
    Int --> Offer["7. Offer (Negotiation + Approval Chain + Dynamic PDF + Candidate Accept)"]
    Offer --> PreJoin["8. Candidate Pre-Joining (SpringVerify BGV + Ref Check + Medical + Aadhaar/PAN/Bank + Docs)"]
    PreJoin -->|"Atomic SQL Tx"| Hire["9. Convert to Employee (M1) + Pay Structure (M3) + Onboarding Checklist"]
```

### 5.2 Key Capabilities (Full Parity)

1. **Budgeted Seat Master (`budgeted_seats`)**: Tracks approved headcount per `(organization, location, department, designation)`, active occupied seats, unseated employees (`unseated-employees`), automated occupancy reconciliation (`reconcile-occupancy`), Headcount Budget export, and vacant seats—preventing unauthorized over-hiring.
2. **Talent Requisitions & Openings**:
   - Manager/HR requisition form with approval tracker (`talent_requisitions`), `can-create` eligibility check, Excel bulk upload, and Open Positions / Requisition TAT exports.
   - Openings support cloning from `job_masters` (with AI `generate-jd`), **Seat-Counted** vs **Independent Permanent Pool**, Store Manager self-hiring (`sm-openings`, `sm-applicant-list` scoped strictly to `L2`'s own store!), screening questions (`screening-check`) with optional `is_auto_reject_below_minimum_score`, and vacancy auto-closure when `offers >= positions`.
3. **Public SEO Careers Portal (`/careers`, `/careers/[id]`)**:
   - Server-Side Rendered (SSR) public Next.js pages with dynamic OpenGraph/JSON-LD `JobPosting` schema (Lighthouse SEO **100**), state/city/department/org filters, mobile-first job cards, and anti-bot rate-limited Apply flow.
   - Internal Job Postings (`internal-openings` + internal employee transfer/move prefill), Employee Referrals (`referrals`, `my-referrals`, `referral-check`), and **Bulk Applicant Resume Pool** (`new-application` / `BulkApplicantResume`: bulk upload, list, and engage).
4. **AI-Assisted ATS & Ranked Bench**:
   - BullMQ worker parses uploaded PDF/DOCX resumes (`bulk_resume_imports`), pre-fills application forms, computes AI ATS match scores against the JD, supports "Find Similar Candidates" & "Considerable Resumes", and builds a **Scored Ranked Bench**.
   - **Recruiter Engagement Lock (`engage`/`disengage`)**: Prevents two recruiters from calling/processing the same applicant simultaneously.
5. **Interview, Assessment & Offer Pipeline**:
   - Multi-round scheduling/rescheduling (with **Google Meet OAuth** automatic video link generation!), interviewer "Upcoming Interviews" view, structured Question-Bank feedback forms, and **Xobin Assessment** integration (invite dispatch, failed-invite resend, HMAC-verified rawBody webhook for score ingestion).
   - **Offer Negotiation & Approval Chain**: Salary breakdown preview (reusing `packages/calc-engine`!), negotiation rounds (hidden from external recruiters via `hideNegotiation` permission!), multi-level Offer Approvals (`recruitment_approvals`), Dynamic Offer Letter PDF generation, and Candidate Portal Acceptance/Rejection (`L0` isolated role!).
6. **Pre-Joining Verification Suite**:
   - **SpringVerify BGV & KYC**: Auto-triggered for designations with `requires_bgv = true`, plus Aadhaar/PAN/Bank verification for both Candidates and Off-Roll Employees, with HMAC webhook callback updating verification status & attaching report PDF.
   - **Passwordless Reference Checks**: Cryptographically signed single-use time-bound tokens (`/reference-check/[token]`) emailed to external referees + HR "Submit on Behalf" + HR Review + Reference Report PDF.
   - **Medical Examination**, **Direct Candidate Edit (`edit-direct`)**, **Per-Item & Per-Section Pre-Joining Verification** (`items/:field_key/{verify,raise-issue}`, `bulk-raise-issue`, `verify-section`, `verify-all`), and **Department Onboarding Checklists** (`IT`, `Admin`, `HR` sign-off).
   - **Fraud Flagging (`markCandidateFraud`)**: Blacklists Aadhaar/PAN blind-index hash across future applications.
7. **Atomic Candidate → Employee Conversion**:
   - Single PostgreSQL transaction creates: `users` (with `mustChangePassword = true` & `L1` Employee role), `employees` + `employee_pii_vault` + `org_path`, `employee_documents`, `employee_card_history`, `shift/leave_policy` assignments, and draft/approved `pay_structures` in `M3` (plus optional bulk contract preview/commit import for mass store hiring), while archiving the candidate record as `hired`.
8. **Recruitment Analytics & Reports**:
   - Recruiter Dashboard, HR Recruitment Dashboard, Openings Dashboard, Onboarding Dashboard (Location-wise pre-joining & Candidate distribution), plus Excel exports: **Offer-to-Join Ratio**, **Process Tracking (TAT)**, **Offered Candidates Status**, and **Source Mix**.
