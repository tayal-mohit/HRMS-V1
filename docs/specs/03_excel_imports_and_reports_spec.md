# 03 — Excel Bulk Imports & Statutory / Management Reports Specification

> [!IMPORTANT]
> **Generic SaaS Design Rule:** All Excel imports follow a unified 3-stage BullMQ pipeline (**Upload → Validate & Preview with row-level errors → Atomic Commit**) with downloadable sample workbooks (`Sample Data` + `Instructions` sheets). All exports stream via `ExcelJS` inside `excel-io` workers, strictly respect **PostgreSQL RLS**, enforce **PII unmask audit logging** whenever Aadhaar/PAN/Bank Account columns are included, and **dynamically project tenant-configured `salary_components` & `employee_meta_fields`** instead of hardcoding single-client or vendor-specific columns.

---

## 1. Universal Bulk Excel Import Architecture

Every bulk importer exposes:
- `GET /api/v1/{module}/imports/{type}/sample` — generates a live tenant-aware `.xlsx` workbook with Sheet 1 (`Data` with exact headers + data-validation dropdowns where applicable) and Sheet 2 (`Instructions` + valid reference codes for the tenant!).
- `POST /api/v1/{module}/imports/{type}/preview` — parses & validates every row against Zod schemas + DB uniqueness/FK lookups without writing, storing an `import_batches` record (`stage = 'validated'`) and returning `{ batchId, totalRows, validRows, errorRows, errorsSample[], errorReportUrl }`.
- `POST /api/v1/{module}/imports/{type}/commit` — enqueues BullMQ job applying validated rows in configurable atomic chunks (all-or-nothing or skip-invalid based on importer mode), streaming live SSE progress.

---

## 2. Complete Bulk Excel Import Catalog (Modules M0–M5)

### 2.1 M0 — Core Master Imports
| Import Key | Target Table | Required Columns | Optional / Reference Columns | Key Validation Rules |
|---|---|---|---|---|
| `core.cities` | `cities` | `State Code`, `City Name` | `City Code`, `Tier (1/2/3)`, `City Category` | State must exist; unique `(state, city_name)` |
| `core.departments` | `departments` | `Department Code`, `Name`, `Department Type` | `Cost Centre Code`, `Dept Head Emp Codes` | Unique code per org; `Department Type` matches valid `location_type` |
| `core.dept-function-heads` | `department_function_heads` | `Department Code`, `Location Code`, `Function Head Emp Codes` | `Benchmark`, `Status` | Unique `(department, location)`; comma-separated active employee codes |
| `core.designations` | `designations` | `Designation Code`, `Name`, `Department Code` | `Band Code`, `Category Code`, `Reports To Code`, `Skills`, `Requires BGV (Y/N)` | Unique code; department must exist |
| `core.locations` | `locations` | `Location Code`, `Name`, `Location Type`, `Region Code`, `Area Code`, `Cluster Code`, `State`, `City` | `Short Code`, `City Category`, `Address`, `Opening Date`, `PF/ESIC/LWF/PTAX Applicable (Y/N)`, `Location Email` | Strict parent hierarchy chain verified (`region → area → cluster`) |
| `core.holiday-calendar` | `holiday_calendar_days` | `Calendar Name`, `Holiday Date (YYYY-MM-DD)`, `Holiday Name` | `Is Optional (Y/N)`, `Is Restricted (Y/N)` | Date within calendar `from_date..to_date` |

### 2.2 M1 — Employee Lifecycle Imports
| Import Key | Purpose | Exact Key Columns | Special Business Rules |
|---|---|---|---|
| `hr.employees-new` | Bulk On-Roll Employee Creation | `Employee Code` *(optional if auto-seq)*, `Title`, `First Name`, `Last Name`, `Gender`, `DOB`, `Mobile`, `Work Email`, `Personal Email`, `Joining Date`, `Department Code`, `Designation Code`, `Grade`, `Location Code`, `Reporting Manager Code`, `Shift Code`, `Schedule Code`, `Leave Policy Code`, `Employment Type` | Runs Aadhaar/PAN/Email conflict checks, auto-creates `users` (`L1`), builds `org_path`, assigns effective-dated configs |
| `hr.employees-offroll` | Bulk Contractor / Off-Roll Onboarding | Same core identity + `Contractor Code`, `Assigned Location Code`, `Skill Category`, `Aadhaar`, `PAN`, `Bank Account`, `IFSC` | Enforces tenant Off-Roll KYC gates; routes to `offroll_approval_status = 'submitted'` |
| `hr.employees-basic-update` | Bulk Profile & Org Update | `Employee Code` *(match key)* + any subset of personal, address, department, designation, location, manager, status columns | Never overwrites `employee_code`; rebuilds `org_path` if manager changes |
| `hr.employees-bank-update` | Bulk Bank Details Update | `Employee Code`, `Bank Name`, `Account Number`, `IFSC Code`, `Bank Branch`, `Name As Per Bank`, `Account Type`, `Payment Mode` | Encrypts `Account Number` into `employee_pii_vault`; validates 11-char Indian IFSC regex `^[A-Z]{4}0[A-Z0-9]{6}$` |
| `hr.employees-pf-update` | Bulk Statutory IDs Update | `Employee Code`, `UAN`, `PF Number`, `PF Opted (Y/N)`, `PF Joining Date`, `ESI Number`, `ESI Eligible (Y/N)`, `PRAN`, `PAN` | Validates 12-digit UAN, 10-char PAN (`^[A-Z]{5}[0-9]{4}[A-Z]$`), encrypts PAN + HMAC blind index |
| `hr.employees-card-update` | Bulk Biometric Card Mapping | `Employee Code`, `Card Number`, `Effective From (YYYY-MM-DD)`, `Change Reason` | Mandatory `Effective From > latest history effective_from`; blocks duplicate active card numbers across org |
| `hr.employees-geotagging` | Bulk Geotagging Flag Update | `Employee Code`, `Geotagging Mode (disabled/geofence_only/geotagging_anywhere)` | Changing mode clears enrolled `face_embedding_enc` for security re-enrollment |
| `hr.transfers` & `hr.transfers-preapproved` | Bulk Employee Transfers | `Employee Code`, `Category (permanent/deputation)`, `To Location Code`, `To Department Code`, `To Designation Code`, `New Manager Code`, `From Date`, `To Date`, `Reason` | Validates no overlapping permanent/deputation transfers; pre-approved skips approval queue (`L5+` only) |
| `hr.function-transfers` | Bulk Function History | `Employee Code`, `From Function`, `To Function`, `Effective From`, `Effective To`, `Reason` | Chronological non-overlap validation |
| `hr.promotions` | Bulk Promotion Requests | `Employee Code`, `Requested By Code`, `Promotion Cycle`, `Target Designation Code`, `Target Grade`, `Reason`, `Justification`, `Key Achievement`, `Preferred Effective Date`, `Manager Remark` | Active cycle required; prevents duplicate open promotion request |
| `hr.contractors` | Bulk Contractor Master | `Code`, `Name`, `TIN`, `License No`, `License Validity`, `Labour License No`, `CLRA No`, `ESIC No`, `Agreement Start`, `Agreement End`, `Contact Name/Phone/Email`, `Location Codes` | Auto-creates contractor portal user if email provided |

### 2.3 M2 — Attendance & Leave Imports
| Import Key | Columns | Validation Rules |
|---|---|---|
| `attendance.daily` | `Employee Code`, `Date (YYYY-MM-DD)`, `First Half Status`, `Second Half Status`, `In Time (HH:mm)`, `Out Time (HH:mm)`, `Leave Type Code`, `Remark` | Blocked if date falls in active `attendance` Freeze Window; triggers monthly recompute + forward chain |
| `attendance.monthly` | `Employee Code`, `Month (1–12)`, `Year`, `Final Paid Days`, `Extra Days`, `Remark` | Blocked if frozen; updates `is_salary_days_overridden = true` |
| `attendance.shift-roster` | `Employee Code`, `Employee Name` *(read-only)*, dynamic date columns (`YYYY-MM-DD` for week/month) containing `Shift Code` or `WO` | Validates every shift code exists for org/location type; generates sample sheet with valid shift code legend |
| `attendance.leave-register` | `Employee Code`, `Month`, `Year`, dynamic columns per `Leave Type Code` (Opening / Adjustment), `Remarks` | Appends `opening_balance` / `manual_adjustment` entries to `leave_ledger_entries` (never mutates past ledger rows!) |
| `attendance.comp-off` | `Employee Code`, `Month`, `Year`, `Comp-Off Days`, `Expires On (YYYY-MM-DD)`, `Reason` | Inserts `comp_off_credits` + `leave_ledger_entries` atomically |

### 2.4 M3 — Payroll & Reimbursement Imports
| Import Key | Columns | Validation Rules |
|---|---|---|
| `payroll.structures` | `Employee Code`, `From Date`, `To Date`, `Calculation Mode`, `Salary Template Name`, `Monthly CTC` (or `Annual CTC`), `Is Bonus Applicable (Y/N)`, `Enable NPS (Y/N)`, `NPS Amount`, `Performance Amount`, `Incentive Amount`, optional component override columns | Runs `calc-engine/ctc` preview, verifies non-overlap with active structures, closes prior open structure cleanly on commit |
| `payroll.monthly-salary` | `Employee Code`, `Month`, `Year`, `Payable Days`, dynamic columns for `salary_components` where `show_in_import = true`, `Status` | Strictly `L6+`; respects Payroll Freeze Window & Executive Comp Shield |
| `payroll.additions` / `deductions` / `variable-pay` | `Employee Code`, `Month`, `Year`, `Component Code`, `Amount` (or `Percent`), `Remarks` | Component must match category; `variable-pay` triggers M4 Income Tax variable-pay TDS carving on next recalc |
| `payroll.reimbursement-plans` | `Employee Code`, `Financial Year`, `Effective From`, dynamic columns per `reimbursement_component.code` | Enforces `sum(declared) <= sp_allowance` and `declared <= min(slabLimit, component.max_monthly_amount)` |
| `payroll.reimbursement-claims` | `Employee Code`, `Month`, `Year`, `Component Code`, `Claimed Amount`, `Approved Amount`, `Remarks` | Blocked by Reimbursement Freeze Window; enforces `claimed <= available_amount` |

### 2.5 M5 — Recruitment Imports
| Import Key | Columns | Validation Rules |
|---|---|---|
| `recruitment.budgeted-seats` | `Seat Number`, `Location Code`, `Department Code`, `Designation Code`, `Reporting Manager Designation`, `Salary Budget` | Unique `seat_number` per org |
| `recruitment.requisitions` | `Location Code`, `Department Code`, `Designation Code`, `No of Positions`, `Type of Hire`, `Priority`, `Requested DOJ`, `Salary Budget`, `Justification` | Validates vacant seats if seat-budget validation enabled |
| `recruitment.openings` | `Title`, `Department Code`, `Designation Code`, `Location Code`, `No of Positions`, `Opening Mode`, `Visibility`, `Salary Budget`, `Recruiter Emails` | Auto-resolves location hierarchy & recruiting authorities |
| `recruitment.candidate-contracts` | `Candidate Email / ID`, `Salary Template`, `Monthly CTC`, `Joining Date`, `Card No`, `Shift Code`, `Schedule Code`, `Leave Policy Code` | Supports Aadhaar conflict resolution step prior to atomic hire commit |

---

## 3. Statutory, Bank & Management Reports Specification

### 3.1 Module 3 — Payroll & Statutory Reports (`L6+`, Audited PII Exports)

#### 1. Salary Register (`GET /api/v1/payroll/reports/register`)
Dynamic multi-section financial workbook (cleaned of all legacy client hardcodes):
- **Identity & Org Block**: `Employee Code`, `Card No`, `Employee Name`, `Location Short Code`, `Location`, `State`, `Region`, `Area`, `Cluster`, `Designation`, `Department`, `Cost Centre`, `DOJ`, `Date of Exit`, `Working Status`, `Salary Release Status`, `Workforce Type (On-Roll/Off-Roll)`, `Deputation/Temporary Flag`, `Permanent/Booking Location`, `Booking State`, *plus any tenant `employee_meta_fields` with `show_in_salary_register = true`*.
- **Statutory Flags Block**: `EPF [Y/N]`, `ESIC [Y/N]`, `P-TAX [Y/N]`, `LWF [Y/N]`.
- **Attendance & Rate Block**: `Month Days`, `Payable Days`, `LOP Days`, `Extra Days`, `Previous Month Salary`, `Increment Amount`, `Fixed Gross With NPS`, `Fixed Gross`, `Monthly Reimbursement Carve-Out`, `Fixed Gross After Reimbursement`.
- **Dynamic Earnings Columns**: All active tenant `salary_components` (`component_type = 'earning'`, `show_in_salary_sheet = true`) ordered by `sheet_sequence`, followed by `Arrears`, `Variable Pay`, `Extra Amount`, **`Total Gross Earnings`**.
- **Dynamic Deductions Columns**: All active tenant `salary_components` (`component_type = 'deduction'`, `show_in_salary_sheet = true`) ordered by `sheet_sequence` *(EPF Emp, ESI Emp, PTAX, LWF Emp, TDS, Loans/Advances, tenant-configured custom deductions)*, **`Total Deductions`**.
- **Employer Contributions & Payout Block**: Employer PF/EPS/Admin/EDLI, Employer ESI, Employer NPS, Employer LWF, **`Net Pay`**, `Hold-Release Arrear`, **`Bank Transfer Amount`**, `Bank Name`, `IFSC Code`, `Account Number` *(decrypted only with `payroll.bank_transfer:export` + audit log)*, `Bank Transfer Status`, `Payment Date`, `UTR Number`, `Remarks`, `State Min Wage`, `Basic %`.

#### 2. Bank Transfer Report (`GET /api/v1/payroll/reports/bank-transfer?report_type=salary|reimbursement`)
- **Strict Inclusion Rules**:
  - `salary`: Includes **ONLY `status = 'finalized'`** payroll items (excludes `draft`, `hold`, `paid`, and items already released via hold-release arrear!). Hard-errors if duplicate employee rows exist for `(month, year)`.
  - `reimbursement`: Pulls `employee_reimbursements` `total_paid_amount` (prorated by payable days; never overlaps Salary Bank Transfer). Hard-errors if any generated payout is not finalized.
- **Default Columns (Row 1 Header — Supports Tenant Bank Column Mapper for HDFC/ICICI/SBI/Axis CSV/XLSX)**:
  `E.CODE`, `EMP. NAME`, `NET PAYMENT`, `BANK`, `IFSC CODE`, `ACCOUNT NO.`, `LOCATION`, `Remark`, `STATUS`, `UTR NO`, `PAYMENT DATE`.
- **Validation Flags in `Remark` (Never Silently Drops Rows!)**: Flags `"Bank account no. missing"`, `"IFSC code missing"`, `"Net payment is zero"`, `"Net payment is negative"`. `UTR NO` & `PAYMENT DATE` remain blank for bank upload, then bulk-imported back to mark batch `paid`.

#### 3. Statutory Return Workbooks (Exact Column Contracts)
| Report | Exact Columns | Format / Special Notes |
|---|---|---|
| **EPF Report & ECR** | `Employee ID`, `Card No`, `Location`, `Employee Name`, `UAN`, `PF Applicable [Y/N]`, `Actual Basic`, `PF Basic`, `Payable Days`, `PF Wages`, `Admin Wages`, `EDLI Wages`, `Employee PF (12%)`, `Employer PF (3.67%)`, `EPS (8.33%)`, `Admin Charges`, `EDLI`, `VPF`, `Total Contribution`, `NCP Days` | Exports both `.xlsx` working sheet AND official EPFO **`#~#`-delimited `.txt` ECR file** (`UAN#~#NAME#~#GROSS#~#EPF_WAGES#~#EPS_WAGES#~#EDLI_WAGES#~#EE_EPF#~#ER_EPS#~#ER_EPF#~#NCP_DAYS#~#REFUND`) |
| **ESI Return** | `Employee ID`, `Card No`, `Location`, `Employee Name`, `ESIC No`, `Gross Salary`, `Payable Days`, `Payable Gross Salary`, `Employee Contribution (0.75%)`, `Employer Contribution (3.25%)`, `Total Contribution`, `Reason Code (if 0 days)` | Ceiling-rounded to whole rupees matching ESIC portal upload |
| **PTAX Report** | `Employee ID`, `Card No`, `Location`, `Employee Name`, `State`, `Gross Salary`, `Earned Gross Salary`, `PT Slab`, `PT Deducted`, `Month` | Filterable by state; reflects February adjustment slab |
| **LWF Report** | `Employee ID`, `Card No`, `Location`, `Employee Name`, `State`, `Cluster`, `Employee Share`, `Employer Share`, `Total LWF`, `Contribution Month` | State-wise & cycle-aware |
| **NPS Report** | `Employee Name`, `Employee Code`, `Payment Date`, `Aadhaar` *(masked unless unmasked permission)*, `PRAN`, `UAN`, `NPS Employee`, `NPS Employer` | Supports corporate NPS upload |
| **Bonus Report** | `Company Name`, `Employee Code`, `Card No`, `Name`, `DOJ`, `Location Short Code`, `State`, `Designation`, `Eligibility`, `Date of Leaving`, `Working Status`, `Gross Salary`, `CTC`, `Release Status`, `Total Payable Days`, `Total Paid Amount`, `Total Salary For Bonus Calc`, `Bonus Before Deduction`, `Deductions/Advances`, `TDS`, `Net Bonus Amount`, `Bank`, `IFSC`, `Account No`, `UTR`, `Payment Date`, `Remarks` | Statutory Payment of Bonus Act calculation |
| **Gratuity Report** | `Employee ID`, `Card No`, `Location`, `Employee Name`, `DOJ`, `Date of Relieving`, `Years of Service`, `Years for Gratuity`, `Last Drawn Salary`, `Current Basic Salary`, `Eligibility (>= 4y 240d)`, `Estimated Gratuity` | Formula: `(Basic × 15 / 26) × YearsForGratuity` capped at statutory limit (`₹20,00,000`) |
| **Salary Annexure** | `Employee Code`, `Name`, `DOJ`, `LWD`, `Designation`, `Department`, `Location Short Code`, `State`, `Cluster`, `PF Eligibility`, `ESIC Eligibility`, dynamic CTC components (Earnings, Employer Benefits, Performance/Incentive), `CTC (Monthly)`, `CTC (Annual)` | Full CTC structure snapshot |
| **Reimbursement Report** | **Mode 1 (`component_wise`)**: Multi-sheet (1 sheet per component + consolidated summary) with `Employee ID`, `Employee Name`, `Month`, `Year`, `Component`, `Planned`, `Brought Forward`, `Available`, `Claimed`, `Carried Forward`, `Bills Count`, `Remarks`, `Approved`, `Approved Amount`, `Claim Status`. **Mode 2 (`overall`)**: Single-sheet employee summary across all components. | Distinct from Bank Transfer payout (`total_paid_amount`) |

---

### 3.2 Module 4 — Income Tax Reports (`L6+` / Own for Self)

1. **Employee Tax Sheet (Excel & PDF)**:
   - Structured 3-column summary (`Particulars`, `Amount`, `Total`) + month-by-month `Apr..Mar` (`Actual` vs `Projected` + `Total`) matrix:
     - Employee Header (`Code`, `Name`, `DOJ`, `PAN`, `Gender`, `Age Bracket`, `Tax Regime`)
     - `Earnings` (Payroll Taxable YTD + Projected, Employer NPS, Outside Payroll Income, Prev Employer Income 12B)
     - `Section 10 Exemptions` (Flexi, Food Coupon, LTA, HRA u/s 10(13A) + monthly breakdown table)
     - `Section 16 Deductions` (Standard Deduction 16(ia), PTAX 16(iii)) → `Income Chargeable under Salaries`
     - `Section 24(b)` House Property Interest → `Gross Total Income`
     - `Chapter VI-A` (80C + Payroll PF, 80CCD(2), 80CCD(1B), 80D, 80E) → `Income After 80 Deduction` → `Section 80G Donations` → **`Net Taxable Income`**
     - `Tax Computation` (Slab-by-slab breakdown, Rebate 87A, Surcharge + Marginal Relief, Cess 4% split 2%+1%+1%, **`Total Tax Payable`**)
     - `Tax Deducted & Monthly Projection` (Current Employer TDS, Prev Employer TDS, Balance Payable, Shortfall/Refund, Remaining Months, Month-wise Actual/Projected TDS including carved Variable Pay months).
2. **Form 24Q (Quarterly Q1–Q4 Export)**:
   - Bulk-computed from the exact same `calc-engine/income-tax` core; dynamically unions all paid/exempted salary components (excluding `tds`, `pf_emp`, `food_coupon`, `nps_er` which have dedicated columns); catches per-employee validation failures into an appended `Errors` block rather than aborting the batch.
3. **TRACES Annexure II (Form 24Q Q4 — Exact 68 Columns, `A..BP`)**:
   - Exact statutory column layout matching Income Tax India TRACES specification:
     - Cols 1–9: `Employee Code`, `Serial No`, `PAN/Aadhaar`, `Employee Name`, `Organization/Payset`, `Opting u/s 115BAC (Yes/No)`, `Deductee Type (Senior Citizen / Super Senior Citizen / Others)`, `Employed From (dd/mm/yyyy)`, `Employed To (dd/mm/yyyy)`
     - Cols 10–13: `Gross Salary 17(1)`, `Perquisites 17(2)`, `Total Current Employer Gross`, `Previous Employer Gross`
     - Cols 14–25: `LTA 10(5)`, `Gratuity 10(10)`, `Leave Encashment 10(10AA)`, `HRA 10(13A)`, `Landlord 1–3 Name & PAN` (6 cols), `Other Sec 10`, `Total Sec 10`
     - Cols 26–29: `Sec 16(ia) Std Deduction`, `Sec 16(ii) Entertainment`, `Sec 16(iii) PTAX`, `Income Chargeable under Salaries`
     - Cols 30–36: `House Property Income/Loss 192(2B)`, `Lender 1–2 Name & PAN` (4 cols), `Other Sources Income`, `Gross Total Income`
     - Cols 37–54: Gross & Deductible pairs for `80C`, `80CCC`, `80CCD(1)`, `80CCD(1B)`, `80CCD(2)`, `80D`, `80E`, plus Gross/Qualifying/Deductible triple for `80G`, and `Total Chapter VI-A`
     - Cols 55–68: `Total Taxable Income`, `Tax on Total Income`, `Rebate 87A`, `Surcharge`, `Health & Education Cess`, `Relief u/s 89`, `Net Tax Liability`, `TDS Current Employer`, `TDS Previous Employer`, `Total TDS`, `Shortfall (+)/Excess (-)`, `Higher Rate Due to No PAN (Yes/No)`, `Rent > ₹1L Flag (Yes/No)`, `Principal/Interest Repaid`.
4. **Form 16 (Part B) PDF**: Single employee & bulk ZIP rendered by Playwright matching Annexure II figures down to `₹0.00`.

---

### 3.3 Module 1 (HR), Module 2 (Attendance) & Module 5 (Recruitment) Reports

| Module | Report Name | Key Columns & Scope |
|---|---|---|
| **M1 HR** | **Employee Master Sheet** | Complete normalized HR columns (identity, addresses, org hierarchy, employment dates, shift/schedule/leave policy, statutory flags, exit info, custom meta fields — masked PII by default, audited unmask for `L5+`) |
| **M1 HR** | **Attrition & Replacement Report** | `Total Headcount`, `Total Exits`, `Attrition %`, `Voluntary vs Involuntary`, `Desirable vs Undesirable`, `Avg Tenure Before Exit`, `Replacement Mapping Status` |
| **M1 HR** | **Headcount by Dept / Designation / Location** | Gender breakdown (`Male`, `Female`, `Other`, `Total`), On-Roll vs Off-Roll, Active vs On-Notice |
| **M1 HR** | **Transfer, Deputation & BGV Status Reports** | Transfer history/allowances, active deputations & revert dates, BGV/KYC completion status |
| **M1 HR** | **Employee Document ZIP** | Single or bulk ZIP containing rendered Employee Personal Details PDF + all uploaded proofs (`L5+` & `actor_rank > target_rank` enforced!) |
| **M2 Attendance** | **Monthly Attendance Register & Muster Roll** | Employee metadata + `Day 1..Day 31` status matrix (`P`, `HD`, `A`, `WO`, `H`, `CL/SL/EL`, `CO`, `OD`, `WFH`, `EWD`, `LWP`) + summary totals (`Present`, `Absent`, `Paid Leaves`, `LWP`, `Week Offs`, `Holidays`, `EWD`, `Late Deductions`, `Payable Days`) |
| **M2 Attendance** | **Attendance Exception Report** | Missing punches, late arrivals, early exits, inconsistent punches, unregularised days |
| **M2 Attendance** | **Leave Balance & Ledger Report** | Per employee × leave type: `Opening`, `Accrued`, `Early Grant`, `Consumed`, `Lapsed`, `Encashed`, `Closing Balance` |
| **M5 Recruitment** | **Offer-to-Join Ratio** | `Territory/Dept`, `Offers Made`, `Offers Accepted`, `Joined`, `Dropouts`, `Acceptance %`, `Joining %`, `Dropout Stage` |
| **M5 Recruitment** | **Process Tracking (TAT) & Open Positions** | `Requisition Code`, `Raised Date`, `Approved Date`, `Posted Date`, `First Shortlist`, `Offer Released`, `Joined Date`, stage-wise TAT days, remaining vacancies |
| **M5 Recruitment** | **Offered Candidates Status & Source Mix** | Pipeline status, pre-joining/BGV/medical blockers, applicant & hire counts grouped by source (`Careers`, `Referral`, `Internal`, `Recruiter`, `Bulk Resume`, `Agency`) |
| **All Modules** | **Safe Custom Report Builder** | Whitelisted column dictionary per module (strictly RLS-enforced, zero raw SQL, saved per tenant/role, exports `.xlsx`/`.csv`) |
