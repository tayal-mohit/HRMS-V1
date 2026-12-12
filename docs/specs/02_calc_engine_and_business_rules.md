# 02 — Deterministic Calculation Engine & Business Rules Specification

> [!IMPORTANT]
> **Implementation Standard (`packages/calc-engine`):** All financial, statutory, tax, attendance, and leave calculations MUST be implemented as **pure, deterministic, zero-IO TypeScript functions** using arbitrary-precision decimal arithmetic (`decimal.js` or integer paise `bigint` — never raw IEEE-754 floats) with **>= 99% branch coverage**. Every monetary threshold, statutory ceiling, tax slab, and HR milestone is passed in as a typed **effective-dated configuration object** loaded from PostgreSQL — zero client-specific hardcoding.

---

## 1. CTC & Pay Structure Breakdown Engine (`calc-engine/ctc`)

Used identically across **M5 Offer Preview**, **M3 Pay Structure Builder**, **M1 Promotion Preview**, and **M3 Bulk Contract Import** (eliminating legacy duplication).

### 1.1 Inputs & Template Resolution
- Input: `{ monthlyCtc | annualCtc, stateMinWage?, isBonusApplicable, performanceAmount, incentiveAmount, npsAmount?, includeVariablePay, earningOverrides?, locationType }` + effective `SalaryTemplate` + `SalaryTemplateComponents[]` + `AllowanceConfigs`.
- `monthlyCtc = input.monthlyCtc ?? (input.annualCtc / 12)`.

### 1.2 Component Eligibility Gating (Generic — No Hardcoded Thresholds)
A template component applies if and only if ALL hold:
1. `applicable_max_limit` (if set): `monthlyCtc <= applicable_max_limit` (e.g., ESIC `₹21,000`).
2. `applicable_min_limit` (if set): `monthlyCtc > applicable_min_limit` (e.g., GPA/GMC above statutory bonus threshold).
3. `applicable_location_types` (if set): includes employee's `location.location_type` (replaces hardcoded `isHeadOffice` check!).
4. If `includeVariablePay === false`: exclude `bucket IN ('performance', 'incentive')`.

### 1.3 Topological Evaluation Order
Components execute in **4 strict deterministic phases**:

1. **Phase 1 — Fixed & Direct-CTC Components**:
   - `fixed_monthly`: `amount = value`
   - `fixed_annual`: `amount = value / 12`
   - `percent_ctc`: `amount = applyCap((monthlyCtc * value) / 100, templateRow.max_amount)`
   - `allowance_config`: lookup by `(organization_id, component_id, designation_id, marital_status)`
   - **Basic Pay Guardrails** (evaluated immediately after Basic is computed):
     - If `template.allow_state_min_wage === true` and `basic < stateMinWage`: `basic = stateMinWage`.
     - If `template.basic_ceiling_threshold > 0` and `monthlyCtc > template.basic_ceiling_threshold` (ceiling-basic template mode): `basic = template.basic_ceiling_threshold`.
2. **Phase 2 — Dependent Components (Topological DAG Sort)**:
   - Build dependency DAG over `calculation_type = 'percent_component'` using `dependent_component_ids`. Detect and reject cycles at template save time!
   - For each component in topological order:
     - `depSum = sum(resolved[dep.code])`
     - `effectiveBase = component.max_limit ? min(depSum, component.max_limit) : depSum`
     - `amount = applyCap((effectiveBase * templateRow.value) / 100, templateRow.max_amount)`
3. **Phase 3 — Variable Pools (`performance` & `incentive`)**:
   - Allocate `monthlyPerformance = performanceAmount / 12` and `monthlyIncentive = incentiveAmount / 12` across configured variable components (supporting percentage splits or direct assignment).
4. **Phase 4 — Balancing Component (`sp_allowance`)**:
   - `employerBenefitsTotal = sum(resolved where bucket === 'benefit' and !not_included_in_ctc)`
   - If `template.allow_above_ctc === true`: employer benefits ride *above* monthly gross; otherwise they are carved out of `monthlyCtc`:
     - `earningsPool = allow_above_ctc ? monthlyCtc : (monthlyCtc - employerBenefitsTotal - monthlyVariableIncludedInCtc)`
   - `sp_allowance = earningsPool - sum(otherResolvedEarnings)`
   - **Validation Guard**: If `sp_allowance < 0`, return structured validation error `CTC_INSUFFICIENT_FOR_FIXED_COMPONENTS` (never silently emit negative Special Allowance!).

---

## 2. Monthly Payroll & Statutory Calculation Engine (`calc-engine/payroll`)

### 2.1 Employment Window & Multi-Segment Package Clipping
Given payroll period `[periodStart, periodEnd]` (`daysInMonth = inclusiveDays(periodStart, periodEnd)`):
1. Clip employment window:
   - `empStart = max(periodStart, employee.joining_date)`
   - `empEnd = min(periodEnd, employee.relieving_date ?? periodEnd)`
   - `employmentDays = inclusiveDays(empStart, empEnd)` (0 if `empStart > empEnd`).
2. Clip every approved `pay_structure` active in `[empStart, empEnd]` to `[max(struct.from, empStart), min(struct.to, empEnd)]` (handling mid-month promotions / salary revisions cleanly as sequential non-overlapping date segments!).
3. **Single-LOP Proportional Paid-Days Distribution**:
   - Attendance supplies `totalSalaryDays` across the employee's full employment window.
   - For any segment covering `coveredDays`:
     $$\text{paidDaysFor}(\text{coveredDays}) = \frac{\min(\text{totalSalaryDays},\ \text{employmentDays}) \times \text{coveredDays}}{\text{employmentDays}}$$
   - This ensures Loss-of-Pay (LOP) is applied **exactly once** across mid-month package splits rather than double-penalizing either segment.

### 2.2 Supported Pay Modes
1. **Fixed Monthly Mode (`monthly`)**: Component calculation per Section 2.3.
2. **Hourly Mode (`hourly`)**:
   - `basePay = regularWorkedHours * contract.hourly_rate`
   - `otPay = contract.overtime_applicable ? overtimeHours * contract.hourly_rate * contract.overtime_multiplier : 0`
   - `grossEarned = max(basePay + otPay, contract.min_monthly_guarantee ?? 0)` (prorated if mid-month joiner/exiter per org policy).
3. **Piece-Rate Mode (`piece_rate`)**:
   - `grossEarned = sum(verifiedUnits[activity] * activity.rate_per_unit)`.

### 2.3 Per-Component Calculation Bases & Rounding Rules
For each segment `structure` covering `structureDays`:

| `calculation_base` | `gross_amount` (Contract) | `payable_amount` (Earned/Deducted) |
|---|---|---|
| `attendance_based` | `structure.amount` | `(structure.amount / daysInMonth) * paidDaysFor(structureDays)` |
| `fixed` | `structure.amount` | `structure.amount * (structureDays / employmentDays)` |
| `fixed_with_days` | `structure.amount` | `(structure.amount / daysInMonth) * structureDays` |
| `net_payable_based` | Dependent total × effective % (capped once across month!) | Dependent payable total × effective % × `structureScale` |

#### Critical Rules Preserved from Production Audits
1. **Zero Payable Days Rule**: If `totalSalaryDays === 0`, ALL `deduction` and `employer_contribution` lines evaluate to `0`.
2. **Monthly Cap Across Mid-Month Splits (No Double PF Cap!)**:
   - For `net_payable_based` components with a monthly cap `L` (e.g., EPF wage cap `₹15,000`): compute `monthPayable = sum(dependentPayable across ALL segments)`. If `monthPayable > L`, scale each segment by `L / monthPayable` so the merged monthly line respects `min(monthPayable, L)` exactly once.
3. **Effective Max-Limit Override Precedence** (strict order):
   1. LWF state cap override → `(100 / lwfPct) * lwfCap`
   2. Employer NPS cap → `(100 / npsPct) * structureNpsAmount`
   3. Auto-injected deduction counterpart (e.g., `pf_emp` mirroring `pf_er`) → inherits base component's cap
   4. Template `percent_component` override → uses template `value`% and template `max_amount` (if unset, removes component default cap)
   5. Component master `max_limit`.
4. **Special Allowance Reimbursement Carve-Out**:
   - If employee has an `approved` annual `reimbursement_plan` active for `(year, month)`:
     - `sp_allowance_net = max(0, sp_allowance_base - plan.total_monthly_declared)`
     - Ensures salary payout and reimbursement payout **never double-count**.
5. **Component Merging & Rounding**:
   - Sequential non-overlapping segments of the same component merge into ONE payslip line: `payable = sum(rawPayable)` rounded ONCE; `gross = dayWeightedAvg(rawGross)`.
   - Overlapping/stacked entries (e.g., two additional earnings in the same month) sum both `payable` and `gross`.
   - **Standard Rounding**: Half-up to configured `organization.policy_settings.salary_decimal_places` (default `0` whole rupees for Indian payslips).
   - **ESIC Ceiling-Up Rule (Statutory Mandate)**: `esi_emp` and `esi_er` ALWAYS round **away from zero to the next higher whole rupee** on the merged monthly total: `sign(x) * ceil(|x| - 1e-6)` (e.g., `₹15,220 × 0.75% = 114.15 → ₹115`).
   - **Payslip Additivity Invariant**: `total_earnings = sum(rounded earning lines)`, `total_deductions = sum(rounded deduction lines)`, `net_pay = total_earnings - total_deductions`. Guarantees the payslip lines ALWAYS add up with zero `₹1` rounding drift.

### 2.4 Statutory Engines (India Defaults — Effective-Dated & Configurable)
- **EPF / EPS / EDLI**:
  - Applies when `location.pf_applicable && employee.pf_opted`.
  - Wage base = `sum(components where 'pf' in include_in_statutory)` capped at `pf_wage_ceiling` (`₹15,000`) unless `employee.is_excess_epf_eligible = true`.
  - Employee EPF = `12%`. Employer `12%` splits into **EPS = `8.33%` of `min(pfWages, ₹15,000)`** (0 if `age >= 58` or new entrant > ₹15k not existing EPS member) + **Employer EPF = `12% - EPS`**, plus EDLI (`0.5%` capped at ₹15k) & Admin charges (`0.5%`).
- **ESI (ESIC)**:
  - Applies when `location.esic_applicable && employee.is_esi_eligible` AND (`contractGross <= ₹21,000` (₹25,000 PwD) **OR** employee was covered at the start of the active **ESIC Contribution Period: Apr–Sep or Oct–Mar** — mandatory 6-month lock-in rule!).
  - Employee = `roundUpToRupee(esiWages * 0.75%)`, Employer = `roundUpToRupee(esiWages * 3.25%)`.
- **PTAX**: Lookup active `ptax_slabs` for `location.state_id` + `month` + `grossEarned` (+ optional `gender_filter`). Supports February adjustment slab (e.g., Maharashtra ₹300 in Feb, ₹200 other months).
- **LWF**: Lookup active `lwf_configs` for `location.state_id` where `month IN applicable_months`; deduct `employee_amount` and accrue `employer_amount`.
- **NPS u/s 80CCD(2)**: Employer contribution capped at `10%` of Basic (Old Regime) or `14%` of Basic (New Regime 115BAC) per active FY config.
- **TDS Pinning on Arrear Regeneration**:
  - When re-generating a month whose `payroll_run_item` is already `finalized` or `paid` (e.g., due to backdated salary revision or attendance change):
    - **Pin TDS** to previously deducted TDS (`pinTdsToExisting`) so re-runs never generate TDS arrears; income delta flows naturally into M4 Income Tax remaining months!
    - Compute per-component delta `newPayable - existingPayable` and route positive deltas to `arrear_payable_component_id` and negative deltas to `arrear_deductible_component_id` inside `employee_arrears` for next cycle payout.
- **Negative Net Pay Protection**:
  - If `net_pay < 0`, automatically set `status = 'hold'`, `hold_reason = 'NEGATIVE_NET_PAY'`, and block Bank Transfer export until Payroll Admin resolves.
- **Hold-Release Carry-Forward**:
  - When a `hold` salary item is released in a later month, create a `hold_release` entry in `employee_arrears` (or release directly into a payment batch) while preventing double-counting in Income Tax YTD totals (`isHoldReleaseArrear` guard).

---

## 3. Reimbursement Engine (`calc-engine/reimbursement`)

1. **Annual Plan Validation**:
   - `effective_from` defaults to `max(fy.start_date, employee.joining_date)`.
   - For each opted component: `declared_monthly <= min(slabLimit, component.max_monthly_amount)`.
   - **Hard Carve-Out Invariant**: `sum(declared_monthly) <= employee_active_pay_structure.sp_allowance`.
   - HR (`L6+`) may append an additional component (`is_additional = true`, capped by `component.max_monthly_amount`) to a `submitted` plan without mutating master slabs.
2. **Monthly Entitlement & Carry-Forward Formula**:
   - `monthsElapsed = (claimYear * 12 + (claimMonth - 1)) - (effYear * 12 + effMonth) + 1` (must be `>= 1`).
   - `accrued = planned_monthly * monthsElapsed`
   - `consumed = sum(approved_amount for same employee + FY + component across OTHER months where claim.status IN ('approved','paid'))` *(only HR-approved lines consume entitlement; unapproved claimed portions stay available and carry forward!)*.
   - `available = max(0, accrued - consumed)`
   - `broughtForward = max(0, available - planned_monthly)`
   - **Fixed Components (`is_fixed = true`)**: Auto-populate `claimed_amount = available`, `carried_forward = 0`, read-only (no bill upload required).
   - **Variable Components (`is_fixed = false`)**: `0 <= claimed_amount <= available`, `carried_forward = max(0, available - approved_amount)`.
3. **Prorated Monthly Payout (`employee_reimbursements`)**:
   - `paid_amount = round((approved_amount / total_days_in_month) * payable_days)` (or `approved_amount` if org policy sets `reimbursement_proration = false`).
   - Disbursed via separate `payment_batch(batch_type = 'reimbursement')` — never merged into Salary Bank Transfer.

---

## 4. Dedicated Income Tax Engine (`calc-engine/income-tax`)

All thresholds (`standard_deduction`, `rebate_87a_income_limit`, `slabs`, `surcharge_slabs`, `cess_pct`) are loaded from `tax_regime_configs` for the employee's `(organization_id, financial_year_id, regime, age_bracket)`.

### 4.1 Annual Income Projection (`Apr–Mar`)
- `fyMonths` = months from `max(fy.start_date, employee.joining_date)` through `fy.end_date` (or `relieving_date` for exited employees).
- For each FY month:
  - If `payroll_run_item.status IN ('finalized', 'paid')`: use **Actual** taxable earnings, PF, PTAX, Employer NPS, and actual TDS deducted.
  - Else: use **Projected** taxable earnings from active `pay_structure` (excluding `not_extend_till_end_of_fy = true` one-time components!).
- `grossSalary = (actualTaxableYtd + projectedTaxableRemaining) + employerNpsTotal + additionalIncomeOutsidePayroll + previousEmployerIncome`.

### 4.2 Regime-Specific Exemptions & Deductions
- **New Regime u/s 115BAC**:
  - Allowed ONLY: (1) Flexi exemptions where `salary_component.consider_in_new_regime = true`, (2) Standard Deduction u/s 16(ia) (e.g., `₹75,000`), (3) Employer NPS u/s 80CCD(2) (up to `14%` of Basic), (4) Previous Employer Income & TDS credit.
  - All Old-Regime declarations (`HRA`, `LTA`, `24(b)`, `80C`, `80CCD(1B)`, `80D`, `80E`, `80G`) automatically evaluate to `₹0` (and are cleanly ignored on regime switch without destructive loss if employee compares regimes!).
- **Old Regime**:
  1. **Section 10(13A) Monthly HRA Exemption** (computed month-by-month across `fyMonths`):
     $$\text{HRA}_{\text{month}} = \max\!\Big(0,\ \min\big(\text{ActualHRA}_m,\ r_{\text{metro}} \cdot \text{Basic}_m,\ \max(0,\ \text{Rent}_m - 0.10 \cdot \text{Basic}_m)\big)\Big)$$
     where $r_{\text{metro}} = 0.50$ if metro city else $0.40$. Enforces mandatory **Landlord PAN** when annual rent `> ₹1,00,000`.
  2. **Other Sec 10**: LTA, Food Coupons, Flexi exemptions, Additional Exemptions.
  3. **Section 16**: Standard Deduction u/s 16(ia) (`₹50,000`) + Professional Tax u/s 16(iii) (actual + projected PTAX).
  4. **Section 24(b) House Property Loss**: Self-occupied home loan interest capped at `₹2,00,000` (requires Lender Name & PAN).
  5. **Chapter VI-A (before 80G)**:
     - **80C / 80CCC / 80CCD(1)**: `min(employeePfTotal + declared80C, ₹1,50,000)`.
     - **80CCD(1B)**: `min(declaredEmployeeNps, ₹50,000)`.
     - **80CCD(2)**: Employer NPS capped at `10%` of Basic.
     - **80D**: Medical insurance (Self/Family `₹25k` or `₹50k` senior + Parents `₹25k` or `₹50k` senior + Preventive checkup `₹5k` inside cap).
     - **80E**: Higher education loan interest (no cap; requires Lender PAN).
  6. **Section 80G Donations** *(applied AFTER `Income After 80 Deduction`)*: 100% / 50% with or without 10% Adjusted GTI qualifying cap (requires Donee PAN & Address).
- `netTaxableIncome = max(0, roundToNearest10(grossSalary - totalSec10 - totalSec16 - sec24b - chapterViaExcl80G - sec80G))`.

### 4.3 Slab Tax, Sec 87A Rebate (+ Marginal Relief), Surcharge (+ Marginal Relief) & Cess
1. **Progressive Slab Walk**: Sum `min(remaining, slab.to - slab.from) * slab.rate_pct / 100` across sorted slabs → `slabTax`.
2. **Section 87A Rebate & Marginal Relief**:
   - If `netTaxableIncome <= config.rebate_87a_income_limit`: `taxOnIncome = 0`.
   - Else if `config.rebate_87a_marginal_relief === true` *(New Regime)*:
     $$\text{taxOnIncome} = \min\big(\text{slabTax},\ \text{netTaxableIncome} - \text{rebate\_87a\_income\_limit}\big)$$
   - Else *(Old Regime cliff)*: `taxOnIncome = slabTax`.
3. **Surcharge & Cliff Marginal Relief**:
   - Find `surchargeRate` = highest bracket rate where `netTaxableIncome > bracket.threshold` (`10% > ₹50L`, `15% > ₹1Cr`, `25% > ₹2Cr`, `37% > ₹5Cr` Old; capped at `25%` New).
   - If `surchargeRate > 0`:
     - `T = crossedThreshold`, `taxAtT = calcSlabTax(T, slabs)`, `rateAtT = getSurchargeRate(T, brackets)`
     - `ceiling = taxAtT * (1 + rateAtT) + (netTaxableIncome - T)`
     - `actualCombined = taxOnIncome * (1 + surchargeRate)`
     - `marginalRelief = max(0, actualCombined - ceiling)`
     - `surcharge = max(0, taxOnIncome * surchargeRate - marginalRelief)`
4. **Health & Education Cess (`4%`)**:
   - `cess = (taxOnIncome + surcharge) * (config.cess_pct / 100)` *(breakdown: 2% Education + 1% SHEC + 1% Health)*.
   - `totalAnnualTax = floor(taxOnIncome + surcharge + cess)`.

### 4.4 Monthly TDS Spread & Variable Pay Single-Month Carving
1. **Variable Pay Carving**:
   - Identify marginal slab rate `r_marg` for `netTaxableIncome` + effective surcharge rate `r_sur`.
   - For each variable-pay disbursement month `(m, y)` with taxable bonus/incentive `vpAmount`:
     $$\text{extraTax}_{m,y} = \text{round}\big(\text{vpAmount} \times r_{\text{marg}} \times (1 + r_{\text{sur}}) \times (1 + r_{\text{cess}})\big)$$
   - Cap cumulative `extraTax` across months by `max(0, totalAnnualTax)` (so employees below the 87A rebate threshold carve `₹0`!).
2. **Even Monthly Spread Across Unpaid FY Months**:
   - `overdueTax = max(0, totalAnnualTax - (tdsPaidCurrentEmployer + tdsPreviousEmployer))`
   - `unpaidExtraTax = sum(extraTax[m] for m in unpaidMonths)` *(NEVER subtract already-paid months' variable-pay tax — it is already inside `tdsPaidCurrentEmployer`!)*
   - `regularPool = max(0, overdueTax - unpaidExtraTax)`
   - `regularMonthlyTds = unpaidMonths.length > 0 ? floor(regularPool / unpaidMonths.length) : 0` *(last month of FY absorbs rounding remainder so `sum(monthlyTds) + tdsAlreadyPaid == totalAnnualTax`)*.
   - For each unpaid month `m`: `projectedTds[m] = regularMonthlyTds + (extraTax[m] ?? 0)`.

---

## 5. Attendance, Sandwich, Leave Ledger & Comp-Off Engine (`calc-engine/attendance`)

### 5.1 Daily Punch Pairing & Half-Day Attribution
1. **Effective Config Resolution**: Lookup `employee_config_histories` active on `attendance_date` for Shift (or `shift_roster_assignments` override), Schedule, Holiday Calendar (site-matched by `state + location_type` with optional `department_type` override), and Leave Policy.
2. **Night Shift & Circular Time Math**:
   - Punch window extends `± shift.punch_window_buffer_minutes` (default `120 min`) around shift start/end, supporting midnight-crossing shifts (`22:00 → 07:00`).
   - Early-exit minutes use circular mod-1440 math: `diff = ((endMin - outMin) % 1440 + 1440) % 1440; earlyExit = diff <= 720 ? diff : 0`.
3. **Day Grading**:
   - `fullDayThreshold = max(shift.duration_minutes - shift.shift_buffer_minutes, shift.half_day_minutes)`.
   - If `workedMinutes >= fullDayThreshold`:
     - Check early exit: if `!shift.is_early_exit_allowed && earlyExitMinutes > shift.end_time_relaxation_minutes` → grade **`P : A`** (flag `is_early_exit = true`).
     - Else → **`P : P`**.
   - Else if `workedMinutes >= shift.half_day_minutes`:
     - **Accurate Half Attribution (`resolvePresentHalf`)**: Compute punch overlap with First Half `[shiftStart, shiftStart + halfDayMin]` vs Second Half `[shiftStart + halfDayMin, shiftEnd]`. If second half overlap `>= 50%` and first half `< 50%`, grade **`A : P`**; otherwise **`P : A`**.
   - Else → **`A : A`**.
4. **Late Arrival & Relaxation Deduction**:
   - `lateMinutes = max(0, inTimeMin - (shiftStartMin + shift.start_time_relaxation_minutes))`.
   - If `shift.is_late_applicable && lateMinutes > 0 && !late_arrival_ignored`: increment monthly deductible late counter; every late arrival beyond `shift.late_relaxation_days` deducts `shift.late_leave_deduction` (`0.25 | 0.5 | 1.0` day) from payable days (or configured leave bucket).

### 5.2 Extra Working Day (EWD) & Comp-Off Rules
- Employee working on a `WO` (Week Off) or `H` (Holiday) with `workedMinutes >= policy.ewd_min_working_minutes` (default `300 min` / 5 hrs) can submit an EWD request.
- Policy (`ewd_policy_type`) resolves ONCE at write time into `ewd_compensation`:
  - `paid` → `Paid` (adds +1 / +0.5 payable day in Monthly Attendance)
  - `accrued_leaves` → `Accrued Leaves` (credits `comp_off_credits` expiring in `policy.comp_off_expiry_months`)
  - `accrued_leaves_paid_holiday` → `Accrued Leaves` if `ewd_base_day_type === 'off'`, `Paid` if `'holiday'`
  - `adjust_absent` → `Adjust Absent` (offsets an `Absent` day within the same payroll month).
- Comp-Off consumption uses strict **FIFO (earliest `expires_on` first)** inside a row-locked DB transaction.

### 5.3 Cross-Month Sandwich Rule & `predict-sandwich`
When `leave_policy.is_sandwich_applicable === true`:
- Evaluate contiguous runs of `OFF` / `HOLIDAY` days (scanning up to `sandwich_buffer_days` across month boundaries, default 7 days!).
- **`full_day_to_full_day` mode**: Intervening `OFF`/`H` days are sandwiched (converted to `sandwich_leave_type` or `LWP`) if both the immediately preceding working day AND immediately following working day are full-day `Absent`/`Leave`.
- **`second_half_to_first_half` mode**: Sandwiched if the preceding working day's **second half** AND following working day's **first half** are `Absent`/`Leave`.
- **`predict-sandwich` API**: Pure dry-run over the candidate leave range returning `{ affectedOffDays[], totalDeductedDays, warningMessage }` *before* the employee confirms submission!

### 5.4 Double-Entry Leave Ledger & Forward Monthly Chain
- All credits (`regular_allocation`, `early_grant`, `comp_off_credit`, `carry_forward`, `leave_reversal`) and debits (`leave_debit`, `early_grant_adjustment`, `lapse`, `encashment`) append immutable rows to `leave_ledger_entries` inside `SELECT ... FOR UPDATE` on `(organization_id, employee_id, leave_type_id)`.
- Supports all 5 accrual bases (`month_start`, `month_end`, `joining_and_month_start`, `joining_and_skip_next_month_start`, `joining_and_skip_next_month_end`), tiered `off_day_policy` (`min_working_days → allocated_off_days`), and prioritized `is_absent_adjust_with_leaves`.
- **Forward Recompute Cascade**: When month `M` is recomputed and its `leaveBalanceSignature` changes, automatically cascade-recompute months `M+1 ... M+24` until the signature stabilizes or hits a fully frozen payroll month.

---

## 6. Employee Lifecycle & Recruitment Key State Rules

1. **Absconding Safety & Escalation State Machine** (Milestones configurable per tenant; defaults: Day 5 / 7 / 10 / 14 / 16):
   - Uninformed consecutive absences `>= day_detect` (5) → `detected` (notify employee + manager)
   - `>= day_escalate` (7) → `manager_escalated`
   - `>= day_hr_review` (10) → `hr_review` (awaits explicit HR decision!)
   - `>= day_letter` (14) → auto-issue Absconding Notice Letter
   - `>= day_terminate` (16) → **HARD SAFETY RULE**: Auto-transition to `terminated` (LWD = `absence_start_date`, issue Termination Letter) **ONLY IF** `hr_decision = 'approved_absconded'`; NEVER auto-terminate an unreviewed case (send overdue HR alert instead!).
   - If employee punches in or regularises before termination → `resolved_returned`.
2. **Transfers & Deputation Overlap Guards**:
   - Permanent transfer clears `to_date` and travel allowance; Deputation requires `to_date >= from_date` and auto-reverts employee location/reporting manager on `to_date + 1` via scheduled job unless superseded by a permanent transfer.
   - Effective-date transfer atomically rebuilds `employees.org_path` (`ltree`) for the employee and their entire reporting subtree!
3. **Self-Contained Auto-Promotion Engine** *(Zero PMS / Academy dependency)*:
   - Evaluates active `promotion_rules` inside an open `promotion_cycle`: `monthsInGrade >= rule.min_months_in_grade` AND (`!rule.require_no_active_pip || noActivePip`) AND (`!rule.min_assessment_score || latestAssessmentScore >= min_assessment_score`) AND (`!rule.min_attendance_pct || ytdAttendancePct >= min_attendance_pct`).
   - Action: either creates a `submitted` `promotion_request` for approval or executes `auto_approve` (updating grade/designation, raising a draft Pay Structure revision in M3, and issuing a Promotion Letter).
4. **Resignation, Clearance & FnF**:
   - `minimum_relieving_date = submission_date + notice_period_days` (resolved from `notice_period_masters` by `(dept, designation)` or org default).
   - `shortfall_days = max(0, minimum_relieving_date - last_working_day)` resolved via `full_served | waive_off | buy_out` (feeding notice recovery into FnF).
   - Completing `fnf_status = 'completed'` atomically triggers Relieving Letter issuance, marks employee `exited`, and revokes user login sessions (`auth_sessions`).
5. **Recruitment Seat Occupancy & Atomic Hire (`M5 → M1 + M3`)**:
   - Budgeted Seat lifecycle: `vacant → held` (on offer accepted / candidate created) `→ occupied` (on atomic hire) `→ vacant` (if candidate rejected/no-show or employee exits).
   - Anti-fraud & re-apply guards: Reject applications matching `fraud_blacklist` (Aadhaar/PAN HMAC hash or normalized email/phone), block duplicate active applications, and enforce `organization.policy_settings.reapply_restriction_months` cooldown.
   - **Atomic Candidate → Employee Hire Transaction**: Single PostgreSQL ACID transaction creates `users` (`L1`, `must_change_password = true`), `employees` + `org_path`, `employee_pii_vault`, `employee_documents`, `employee_card_history`, `employee_config_histories` (shift/schedule/holiday/leave policy), initial draft/approved `pay_structures` in M3, marks `budgeted_seat = occupied`, marks `candidate = converted` & `applicant = hired`, and closes opening if `no_of_hired >= no_of_positions`.
