# 05 — White-Label PDF Templates, Canonical SaaS Seed Catalog & Asset Manifest

> [!IMPORTANT]
> **Multi-Tenant White-Label Rendering:** Every PDF document is rendered by the pooled **Playwright Chromium PDF Worker (`doc-render` BullMQ queue)** using clean semantic HTML + CSS + Handlebars templates with bundled **Inter** and **Noto Sans Devanagari** fonts (supporting crisp English and Hindi/regional scripts). Tenant logos, letterheads, footers, legal names, CIN/PAN/TAN, and authorized signatures are injected dynamically from `organizations` — zero hardcoded company branding.

---

## 1. Shared PDF Rendering Architecture & Layout Standards

- **Page Setup**: A4 (`210mm × 297mm`), standard margins (`15mm` top/bottom or dynamic header/footer height when `organization.letter_header_file_id` / `letter_footer_file_id` is configured), `printBackground: true`, `tabular-nums` on all numeric/currency columns (`en-IN` Indian comma grouping `₹1,25,000` for `INR`, locale-aware for other currencies).
- **Bilingual Unicode Support**: Inline `@font-face` rules pointing to local worker font files (`NotoSansDevanagari-Regular.woff2`, `NotoSansDevanagari-Bold.woff2`, `Inter-Variable.woff2`) — zero external Google Fonts network calls inside PDF worker pods!
- **Security**: Generated PDFs upload directly to private S3 (`stored_files`), served only via **5-minute presigned GET URLs** after passing RBAC + PostgreSQL RLS checks. Never store public S3 URLs.

---

## 2. Complete Production PDF Document Catalog (14 Templates)

| # | Template Key | Module | Sections & Required Variable Contract |
|---|---|---|---|
| **1** | `payroll.salary_slip` | `M3` | **Header**: Org logo, legal name, registered address, Payslip Month/Year. **Employee & Statutory Grid**: `employee.employee_code`, `full_name`, `gender`, `designation`, `department`, `location`, `joining_date`, `bank_name`, `bank_account_masked_or_full`, `bank_ifsc`, `pan`, `uan`, `pf_number`, `esi_number`. **Attendance Strip**: `total_days_in_month`, `payable_days`, `present_days`, `paid_leaves`, `unpaid_leaves (LWP)`, `week_offs`. **Side-by-Side Table**: `Earnings` (`component_name`, `contract_gross`, `earned_payable`) vs `Deductions` (`component_name`, `amount`) + **Gross Earnings**, **Total Deductions**, **Net Pay (₹ + Amount in Words)**. **Optional Blocks**: Reimbursement Carve-Out summary, Provident Fund (Employee/Employer/EPS) summary, and **Leave Balance Table** (`leave_type`, `opening`, `consumed`, `closing`). |
| **2** | `payroll.reimbursement_slip` | `M3` | Supports both `by-payout` (`employee_reimbursements`) and `by-claim` (`reimbursement_claims`). **Header**: Org branding, Month/Year, Employee Code, Name, Dept, Designation, Grade/Band, Location, Payable Days, Bank/PAN/UAN/PF/ESI. **Reimbursement Table**: `Component`, `Planned`, `Brought Forward`, `Available`, `Claimed`, `Approved`, `Prorated Paid`, `Carried Forward`. **Totals**: Total Approved, Total Paid (₹ + Words). |
| **3** | `tax.form_16_part_b` | `M4` | Statutory **Form 16 — Part B (Annexure u/s 203)** matching TRACES Annexure II figures line-by-line: Employer Name/Address/PAN/TAN, Employee Name/PAN, Assessment Year & FY, Period Employed, Regime (`115BAC Yes/No`), Gross Salary `17(1)/17(2)/17(3)`, Sec 10 Exemptions, Sec 16 Deductions, Sec 24(b) House Property, Chapter VI-A (`Gross`, `Qualifying`, `Deductible`), Net Taxable Income, Slab Tax, 87A Rebate, Surcharge, 4% Cess, Sec 89 Relief, Net Tax Payable, TDS Deducted, Verification Signatory block (`authorized_signatory`). |
| **4** | `hr.employee_dossier` | `M1` | Comprehensive 15-section HR Personnel File (also bundled in Employee ZIP exports): (1) Org Logo + Employee Photo + Personal Info, (2) Current & Permanent Contact Details, (3) Employment Details & Dates, (4) Work Location & Org Hierarchy (`Region/Area/Cluster/Location`, `Card No`, `Cost Centre`), (5) Government IDs & KYC Status (`Aadhaar`, `PAN`, `UAN`, `ESI`, `PRAN`, `Passport`, `DL` — masked unless caller holds `pii.govt_id:unmask`!), (6) Parents & Family Details, (7) Family Members Table, (8) Emergency Contact, (9) Bank Details, (10) Academic Qualifications Table, (11) Prior Employment History Table, (12) Transfer History, (13) Promotion History, (14) Nominee Details Table, (15) Previous Employer References. |
| **5** | `hr.fnf_summary_slip` | `M1/M3` | **Full & Final Settlement (Summary)**: Org letterhead, Employee Meta (`code`, `name`, `designation`, `doj`, `pan`, `uan`, `esi`, `bank_account`, `ifsc`), Separation Meta (`resign_date`, `actual_lwd`, `notice_period_resolution`, `balance_notice_days`, `closing_el_balance`, `business_unit`), Summary Payments & Recoveries table (`description`, `amount`), **Net Payable / Recoverable (₹ + Words)**, HR/Finance/Employee signature blocks. |
| **6** | `hr.fnf_detailed_slip` | `M1/M3` | **Full & Final Settlement (Detailed)**: Extends Summary Slip with full component-wise earnings/deductions breakup (`fnf_salary_components[]`), leave encashment calculation, gratuity calculation (if eligible), and per-department No-Dues recovery breakdown (`employee_clearance_reviews[]`). |
| **7** | `hr.confirmation_letter` | `M1` | Org letterhead, `issue_date`, `employee_code`, `full_name`, `designation`, `department`, `location`, `confirmation_date`, configurable tenant body, authorized signatory. |
| **8** | `hr.internship_letter` | `M1` | Org letterhead, `issue_date`, `full_name`, `father_name`, `joining_date`, `internship_end_date`, `department`, `location`, entity/org name, stipend/terms, authorized signatory. |
| **9** | `hr.promotion_letter` | `M1` | Org letterhead, `issue_date`, `employee_code`, `full_name`, `new_designation`, `new_grade`, `department`, `location`, `effective_date`, optional revised CTC annexure, authorized signatory. |
| **10** | `hr.relieving_letter` | `M1` | Org letterhead, `issue_date`, `employee_code`, `full_name`, `designation`, `department`, `location`, `joining_date`, `relieving_date`, good-standing confirmation, authorized signatory. |
| **11** | `hr.dynamic_letter` | `M1` | Universal template renderer for **Appointment Letters, Transfer Letters, Warning Letters (`late_coming` / `absenteeism` / `conduct`), Absconding Show-Cause & Termination Letters, and Custom HR Letters**: wraps tenant-authored HTML (`letter_templates.body_html`) with org letterhead/footer, Devanagari font support, `authorized_signature_url`, and optional employee digital acknowledgement signature block (`employee_signature_url`, `acknowledged_at`). |
| **12** | `recruitment.offer_letter` | `M5` | Standard Offer of Employment: Org letterhead, `offer_date`, `candidate_name`, `position`, `department`, `location`, `office_address`, `expected_doj`, standard terms & conditions, **Annexure A — CTC Salary Breakup Table** (`Particulars`, `Monthly (₹)`, `Annual (₹)` with bold subtotals & highlighted CTC row), authorized signatory + candidate acceptance signature block. |
| **13** | `recruitment.dynamic_offer_letter` | `M5` | Tenant-customizable Offer Letter merging `letter_templates.body_html` (selected by designation/department/CTC band) with dynamic `performance_clause`, `incentive_clause`, CTC Breakup Annexure, Devanagari support, and digital candidate signature block. |
| **14** | `recruitment.reference_report` | `M5` | Compiled Reference Check Verification PDF: Candidate/Applicant summary, each Referee's metadata (`name`, `designation`, `company`, `responded_at` or `submitted_by_hr`), structured question-by-question responses/ratings, and HR final verification verdict & remarks. |

---

## 3. Canonical Multi-Tenant SaaS Onboarding Starter Seed Catalog

When a new tenant organization is provisioned (`POST /api/v1/platform/organizations` or onboarding wizard), a single idempotent seed transaction inserts the following clean, zero-hardcoded-ID defaults (all customizable by the tenant afterward):

### 3.1 System Role Tiers (`roles` — L0 through L8)
| Code | Display Name | `rank_level` | `can_view_confidential_comp` | Default Scope |
|---|---|---|---|---|
| `CANDIDATE` | External Candidate | `0` | `false` | `SELF` |
| `OFFROLL_WORKER` | Off-Roll / Contractor Worker | `0` | `false` | `SELF` |
| `EMPLOYEE` | Employee | `1` | `false` | `SELF` |
| `SITE_MANAGER` | Site / Store / Shift Manager | `2` | `false` | `LOCATION` |
| `LINE_MANAGER` | Line / Team Manager | `3` | `false` | `SUBTREE` |
| `REGIONAL_MANAGER` | Area / Cluster / Regional Manager | `4` | `false` | `GEO` |
| `HR_EXECUTIVE` | HR Executive / Recruiter | `5` | `false` | `GEO` or `ORG` |
| `PAYROLL_SPECIALIST` | Payroll & Tax Specialist | `6` | `false` | `ORG` (non-confidential) |
| `ORG_ADMIN` | HR / Finance Head / Org Admin | `7` | `true` | `ORG` |
| `SUPER_ADMIN` | Platform Super Admin | `8` | `true` *(Break-Glass JIT)* | `ALL` |

### 3.2 Canonical Starter Permission Namespaces (`permissions`)
- `self.*`: `self.profile:read`, `self.profile:update_contact`, `self.documents:read`, `self.letters:acknowledge`, `self.attendance:punch`, `self.attendance:read`, `self.requests:create`, `self.regularisation:create`, `self.payslip:read`, `self.reimbursement:manage`, `self.tax:manage`, `self.resignation:create`, `self.referrals:create`, `self.internal_openings:apply`.
- `core.*`: `core.org:manage`, `core.masters:manage`, `core.roles:manage`, `core.freeze:manage`, `core.freeze:override`, `core.templates:manage`, `core.audit:read`.
- `hr.*` & `pii.*`: `hr.employees:{read,create,update,deactivate,import,export}`, `pii.govt_id:unmask`, `pii.bank:unmask`, `hr.org_chart:read`, `hr.transfers:{read,create,approve}`, `hr.confirmations:{read,approve}`, `hr.promotions:{read,create,approve}`, `hr.pip:{read,manage}`, `hr.resignations:{read,approve}`, `hr.absconding:{read,decide}`, `hr.clearance:{read,review,fnf}`, `hr.letters:{generate,approve}`, `hr.contractors:manage`, `hr.reports:export`.
- `attendance.*`: `attendance.daily:{read,manual_update,ignore_late,import}`, `attendance.monthly:{read,override_days,recompute}`, `attendance.requests:{read,approve}`, `attendance.regularisations:{read,approve}`, `attendance.roster:{read,manage,publish}`, `attendance.leave_ledger:{read,grant,adjust}`, `attendance.compoff:manage`, `attendance.biometric:sync`, `attendance.heatmap:read`, `attendance.reports:export`.
- `payroll.*`: `payroll.templates:manage`, `payroll.structures:{read,create,approve,import}`, `payroll.runs:{read,generate,finalize,hold,mark_paid}`, `payroll.executive:read` *(CXO Comp Shield!)*, `payroll.adjustments:manage`, `payroll.reimbursements:{setup,approve,pay}`, `payroll.bank_transfer:export`, `payroll.slips:bulk_send`, `payroll.reports:export`.
- `tax.*`: `tax.setup:manage`, `tax.profiles:{read,verify,freeze,unfreeze,recalculate}`, `tax.compliance:export` *(24Q, Annexure II, Form 16)*.
- `recruitment.*`: `recruitment.seats:manage`, `recruitment.requisitions:{create,approve}`, `recruitment.openings:manage`, `recruitment.applicants:{read,manage,engage,hide_negotiation}`, `recruitment.interviews:manage`, `recruitment.offers:{create,approve,send}`, `recruitment.prejoining:{read,verify}`, `recruitment.bgv:manage`, `recruitment.candidates:convert_to_employee`, `recruitment.reports:export`.

### 3.3 Canonical Starter Salary Components (`salary_components`)
| `code` | Name | `component_type` | `calculation_base` | Default Rules / Statutory Flags |
|---|---|---|---|---|
| `basic` | Basic Pay | `earning` | `attendance_based` | `is_taxable: true`, `is_primary: true`, `include_in_statutory: ['pf','esi','ptax','gratuity','bonus','nps']`, `sheet_sequence: 1` |
| `hra` | House Rent Allowance | `earning` | `attendance_based` | `is_taxable: true` *(HRA Sec 10(13A) exempt computed in M4)*, `include_in_statutory: ['esi','ptax']`, `sheet_sequence: 2` |
| `sp_allowance` | Special Allowance | `earning` | `attendance_based` | Balancing component; subject to Reimbursement Carve-Out; `is_taxable: true`, `include_in_statutory: ['esi','ptax']`, `sheet_sequence: 3` |
| `bonus` | Statutory Bonus | `earning` | `attendance_based` | `is_taxable: true`, `sheet_sequence: 4` |
| `variable_pay` | Performance / Variable Pay | `earning` | `fixed` | `is_taxable: true`, `not_extend_till_end_of_fy: true` *(triggers M4 single-month TDS carving!)*, `sheet_sequence: 5` |
| `arrear_payable` | Arrear Earnings | `earning` | `fixed` | `is_arrear: true`, `is_taxable: true`, `sheet_sequence: 6` |
| `pf_er` | Employer PF (12%) | `employer_contribution` | `net_payable_based` | Depends on `basic`, `max_limit: 15000`, `deduction_counterpart: pf_emp`, `sheet_sequence: 10` |
| `esi_er` | Employer ESI (3.25%) | `employer_contribution` | `net_payable_based` | Depends on ESI gross, `applicable_max_limit: 21000`, ceiling-up rupee rounding, `deduction_counterpart: esi_emp`, `sheet_sequence: 11` |
| `gratuity` | Gratuity Accrual (4.81%) | `employer_contribution` | `attendance_based` | `4.81%` of `basic` (`15/26 / 12`), `sheet_sequence: 12` |
| `nps_er` | Employer NPS u/s 80CCD(2) | `employer_contribution` | `net_payable_based` | Depends on `basic`, `consider_in_new_regime: true`, `sheet_sequence: 13` |
| `lwf_er` | Employer LWF | `employer_contribution` | `fixed` | State-driven via `lwf_configs`, `sheet_sequence: 14` |
| `pf_emp` | Employee PF (12%) | `deduction` | `net_payable_based` | Depends on `basic`, `max_limit: 15000`, feeds Sec 80C in M4, `sheet_sequence: 20` |
| `esi_emp` | Employee ESI (0.75%) | `deduction` | `net_payable_based` | Depends on ESI gross, `applicable_max_limit: 21000`, ceiling-up rupee rounding, `sheet_sequence: 21` |
| `ptax` | Professional Tax | `deduction` | `fixed` | State slab driven via `ptax_slabs`; feeds Sec 16(iii) in M4, `sheet_sequence: 22` |
| `lwf_emp` | Employee LWF | `deduction` | `fixed` | State-driven via `lwf_configs`, `sheet_sequence: 23` |
| `nps_emp` | Employee NPS | `deduction` | `net_payable_based` | Optional voluntary employee NPS, `sheet_sequence: 24` |
| `tds` | Income Tax (TDS) | `deduction` | `fixed` | Fed atomically from M4 `tax_monthly_tds_schedule`; pinned on arrear regeneration, `sheet_sequence: 25` |
| `arrear_deductible` | Arrear Recovery | `deduction` | `fixed` | `is_arrear: true`, `sheet_sequence: 26` |
| `advance_recovery` | Salary Advance / Loan Recovery | `deduction` | `fixed` | `show_in_import: true`, `sheet_sequence: 27` |
| `notice_recovery` | Notice Period / Clearance Recovery | `deduction` | `fixed` | Used in FnF & exit settlements, `sheet_sequence: 28` |

### 3.4 Canonical Starter Leave Types (`leave_types`)
| `code` | `system_code` | Name | `is_paid` | Special Flags |
|---|---|---|---|---|
| `CL` | `CL` | Casual Leave | `true` | Standard accrued leave |
| `SL` | `SL` | Sick Leave | `true` | Optional medical proof above N consecutive days |
| `EL` | `EL` | Earned / Privilege Leave | `true` | Carry-forward & encashment eligible |
| `COF` | `COF` | Comp-Off | `true` | `is_comp_off: true` (FIFO expiry ledger) |
| `OFF` | `OFF` | Off-Day Leave | `true` | **`is_off_day_leave: true`** *(cleanly replaces hardcoded legacy ObjectId!)* |
| `LWP` | `LWP` | Leave Without Pay | `false` | Unpaid deduction |
| `MRL` | `MRL` | Marriage Leave | `true` | `max_lifetime_occurrences: 1`, `max_consecutive_days: 7`, `require_document: true` |
| `BL` | `BL` | Bereavement Leave | `true` | `require_remarks: true` |
| `ML` | `ML` | Maternity Leave | `true` | Statutory Maternity Benefit Act (26 weeks default) |
| `PL` | `PL` | Paternity Leave | `true` | Configurable days |

### 3.5 Canonical Starter Income Tax Sections, Saving Heads & FY 2025-26/2026-27 Slabs
- **Sections (`tax_declaration_sections`)**:
  - `80C` (*Chapter VI-A — 80C/80CCC/80CCD(1)*, cap `₹1,50,000`): PPF, ELSS, Life Insurance Premium, Children Tuition Fees, Home Loan Principal, 5-Year Tax-Saving FD, Post Office Deposit, Sukanya Samriddhi Yojana, NSC, Voluntary Employee PF, NPS Tier-I (80CCD(1)).
  - `80CCD_1B` (*Additional NPS*, cap `₹50,000`): Self NPS Contribution u/s 80CCD(1B).
  - `80CCD_2` (*Employer NPS*, `allowed_in_new_regime: true`): Employer NPS Contribution (up to 10% Basic Old / 14% Basic New).
  - `80D` (*Medical Insurance*): Self & Family `<60` (`₹25,000`) / Senior (`₹50,000`), Parents `<60` (`₹25,000`) / Senior `>=60` (`₹50,000`), Preventive Health Checkup (`₹5,000` within cap), Disabled Dependent Treatment u/s `80DD` (`₹75,000` / `₹1,25,000` severe).
  - `80E` (*Education Loan Interest*, no cap): Interest on Higher Education Loan.
  - `80G` (*Specified Donations*): 100% / 50% Approved Charitable Donations.
  - `SEC_24B` (*House Property Loss*, cap `₹2,00,000`): Home Loan Interest (Self-Occupied) & Pre-EMI Interest.
  - `SEC_10_HRA` (*House Rent Allowance*) & `LTA` (*Leave Travel Allowance*).
- **Starter Tax Regime Config (`tax_regime_configs` — FY 2025-26 / FY 2026-27 India Defaults)**:
  - **New Regime u/s 115BAC** (`standard_deduction: ₹75,000`, `rebate_87a_income_limit: ₹12,00,000`, `rebate_87a_marginal_relief: true`, `cess_pct: 4%`, surcharge capped `25%`):
    - `0 – 4,00,000`: `0%` | `4,00,001 – 8,00,000`: `5%` | `8,00,001 – 12,00,000`: `10%` | `12,00,001 – 16,00,000`: `15%` | `16,00,001 – 20,00,000`: `20%` | `20,00,001 – 24,00,000`: `25%` | `> 24,00,000`: `30%`.
  - **Old Regime (`standard < 60`)** (`standard_deduction: ₹50,000`, `rebate_87a_income_limit: ₹5,00,000`, `rebate_87a_marginal_relief: false`, `cess_pct: 4%`, surcharge up to `37%`):
    - `0 – 2,50,000`: `0%` | `2,50,001 – 5,00,000`: `5%` | `5,00,001 – 10,00,000`: `20%` | `> 10,00,000`: `30%`.
    - *(Senior 60–79: `0 – 3,00,000` @ 0%; Super Senior `>= 80`: `0 – 5,00,000` @ 0%.)*
- **Starter Reimbursement Components (`reimbursement_components`)**: Fuel & Vehicle Maintenance, Telephone & Internet, Books & Periodicals, Driver Salary, Meal / Sodexo Voucher (`is_fixed` optional per tenant).
- **Starter India Geography**: All 28 Indian States + 8 Union Territories seeded globally in `states`, with editable starter state PTAX & LWF templates for Maharashtra, Karnataka, Tamil Nadu, Gujarat, West Bengal, Telangana, Andhra Pradesh, Madhya Pradesh, Delhi, Haryana, and Uttar Pradesh.

---

## 4. Clean Static Asset & Font Manifest (Zero Client-Branded Files)

| Asset Location | Files to Bundle in New Repo | Purpose & Licensing |
|---|---|---|
| `apps/worker/assets/fonts/` | `Inter-Regular.woff2`, `Inter-Bold.woff2`, `NotoSansDevanagari-Regular.woff2`, `NotoSansDevanagari-Bold.woff2` | SIL Open Font License (OFL) — deterministic English + Hindi PDF rendering in Playwright |
| `apps/web/public/mediapipe/wasm/` | `@mediapipe/tasks-vision` WASM runtime (`vision_wasm_internal.{js,wasm}`, `vision_wasm_nosimd_internal.{js,wasm}`) | Apache 2.0 — self-hosted offline-capable PWA face liveness |
| `apps/web/public/models/` | `blaze_face_short_range.tflite`, `face_landmarker.task` | Apache 2.0 — MediaPipe face detection & blink/yaw landmarking |
| `apps/web/public/icons/` | Generic default PWA maskable icons (`192px`, `512px`) & notification badge | Overridden dynamically per tenant via `organizations.logo_file_id` & dynamic `/manifest.webmanifest` |
