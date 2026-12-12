# 07 — Testing, Security Verification & 95%+ Quality-Gate Playbook

> [!IMPORTANT]
> **Zero-Compromise Release Standard:** Scoring **> 95% across all test suites** is not an end-of-project hope—it is enforced mechanically in CI/CD from Phase 0 Commit #1. Any Pull Request that drops coverage below threshold, breaks a single RBAC/rank isolation invariant, regresses Lighthouse below 95, or introduces a TypeScript/lint/SAST error is **automatically blocked from merging**.

---

## 1. Multi-Layer Testing Pyramid & Target Scores

```mermaid
flowchart TD
    G1["1. Static Gates: Strict TypeScript (0 errors) + ESLint Boundaries + Semgrep SAST + Secret Scan"]
    G2["2. Unit & Property Tests (Vitest + fast-check): >= 99% Calc Engine, >= 95% Global Coverage"]
    G3["3. Integration & PostgreSQL RLS Tests (Testcontainers): >= 95% API & DB Contract Coverage"]
    G4["4. Automated 9-Role x 5-Scope RBAC / IDOR / Privilege-Escalation Matrix: 100% Pass Required"]
    G5["5. Cross-Viewport E2E & WCAG 2.2 AA (Playwright + axe-core): Mobile 390px + Desktop 1440px"]
    G6["6. Lighthouse CI & Bundle Budget: >= 95 Perf, A11y, Best Practices, SEO + <= 180KB JS"]
    G7["7. Staging Load, Soak & DAST Gates: k6 (p95 < 150ms, 10k Payroll < 90s) + OWASP ZAP (0 High/Crit)"]

    G1 --> G2 --> G3 --> G4 --> G5 --> G6 --> G7
```

---

## 2. Automated 9-Role × 5-Scope RBAC & Hierarchy Penetration Matrix (100% Mandatory)

Every protected API endpoint MUST be registered in `packages/testing/security-matrix.spec.ts` and executed against a **real Testcontainers PostgreSQL 16 database with RLS enabled**.

### 2.1 Seeded Test Personas

| Persona | Rank | Org / Geo / Tree Position |
|---|---|---|
| `cand_l0` | `L0` | External candidate with active offer in Org A |
| `emp_l1_a` | `L1` | Regular Store Associate in Org A, Store 1 (reports to `sm_l2_s1`) |
| `emp_l1_b` | `L1` | Peer Store Associate in Org A, Store 1 |
| `sm_l2_s1` | `L2` | Store Manager of Store 1 (Org A) |
| `sm_l2_s2` | `L2` | Store Manager of Store 2 (Org A) |
| `mgr_l3` | `L3` | Area Operations Lead (direct manager of `sm_l2_s1`) |
| `reg_l4` | `L4` | North Regional Manager (manages Region North, no direct reportees) |
| `hr_l5_north` | `L5` | Regional HR (Region North) |
| `pay_l6` | `L6` | Payroll & Tax Specialist (Org A, `can_view_confidential_comp = false`) |
| `cxo_l7` | `L7` | HR Head / CXO (Org A, `is_confidential_comp = true`, `can_view_confidential_comp = true`) |
| `admin_org_b` | `L7` | Org Admin of **Org B** (Cross-Tenant Isolation Attacker) |

### 2.2 Mandatory Negative Security Assertions (Must Pass 100%)

| Test Case ID | Attack Scenario | Expected Result |
|---|---|---|
| **RBAC-01** | `emp_l1_a` calls `GET /api/v1/payroll/slips/:id` with `cxo_l7` or `sm_l2_s1` slip UUID | **HTTP 403 / 404** (0 rows returned by RLS) |
| **RBAC-02** | `emp_l1_a` calls `GET /api/v1/hr/employees/:id` with `sm_l2_s1` or `cxo_l7` UUID | **HTTP 403** (or strictly minimal directory DTO where allowed—zero PII/salary/bank) |
| **RBAC-03** | `sm_l2_s1` tries to read attendance/candidates of Store 2 (`sm_l2_s2`) or `mgr_l3` | **HTTP 403 / 0 rows** (Geo + Rank `< 2` enforced by RLS) |
| **RBAC-04** | `hr_l5_north` tries to read/edit/export `cxo_l7` profile, peer `hr_l5_south` profile, or ANY payroll/tax endpoint | **HTTP 403 / 0 rows** (Strict `target_rank < actor_rank` + module gate) |
| **RBAC-05** | `pay_l6` tries to read/export `cxo_l7`'s salary, pay structure, or tax sheet (`is_confidential_comp = true`) | **HTTP 403 / 0 rows** (Executive Comp Shield enforced inside PostgreSQL RLS!) |
| **RBAC-06** | `admin_org_b` attempts to access ANY Org A UUID across HR, Attendance, Payroll, Tax, Recruitment | **HTTP 403 / 0 rows** (Tenant RLS isolation) |
| **RBAC-07** | **Self-Approval SoD Attack**: `mgr_l3` or `pay_l6` tries to approve their own leave, resignation, pay structure, reimbursement claim, or tax verification | **HTTP 403 `SELF_APPROVAL_FORBIDDEN`** |
| **RBAC-08** | **Role Privilege Escalation**: `hr_l5_north` tries to assign an `L5/L6/L7/L8` role or grant a permission they do not hold | **HTTP 403 `RANK_ESCALATION_DENIED`** |
| **RBAC-09** | **Parameter Spoofing & Mass Assignment**: `emp_l1_a` sends `?_CurrentUser[employee]=<cxo_id>` OR `POST /attendance/requests` with `{ "employeeId": "<cxo_id>", "status": "approved" }` | **HTTP 400** (Zod `.strict()` rejects unknown fields; server ignores client user overrides; RLS `WITH CHECK` rejects foreign `employee_id`) |
| **RBAC-10** | **Instant Revocation Test**: Revoke `pay_l6`'s Payroll role → within 100ms call `GET /api/v1/payroll/runs` from a second API pod | **HTTP 403** (Redis Pub/Sub `permVersion` invalidation verified) |
| **RBAC-11** | **Unmasked PII & Audit Test**: `hr_l5_north` calls `GET /hr/employees/:emp_l1_a` → Aadhaar/PAN/Bank MUST be masked (`XXXX-XXXX-1234`); calling `POST .../pii/unmask` requires reason & writes immutable `security_audit_logs` row | Masked by default + Audit row hash verified |
| **RBAC-12** | **Candidate Isolation (`L0`)**: `cand_l0` attempts any `/api/v1/{hr,attendance,payroll,tax,core}/*` route | **HTTP 403** |

---

## 3. Domain Calculation Precision Testing (`>= 99%` Coverage)

Because Payroll and Income Tax errors have legal/financial consequences, `packages/calc-engine` enforces **>= 99% branch coverage** plus **property-based testing (`fast-check`)** and **Golden Dataset Shadow Parity**:

1. **Payroll Golden Matrix (150+ Scenarios)**:
   - Mid-month joiner + mid-month promotion (two split pay-structure segments in one month).
   - Reimbursement Special-Allowance Carve-Out (verifying `sp_allowance_net >= 0` and zero double-payment between Salary Bank Transfer and Reimbursement Bank Transfer).
   - Fixed reimbursement component (`is_fixed = true`) vs non-fixed carry-forward across months within FY.
   - Hourly employee hitting `min_monthly_guarantee` floor vs exceeding via overtime; Piece-rate activity totals.
   - Statutory boundary edges: PF ceiling ₹15,000 exact/above/below; ESI ₹21,000 crossing mid-contribution period (Apr–Sep lock-in rule!); State PTAX February adjustment (Maharashtra ₹300 in Feb vs ₹200 other months); State LWF semi-annual cycles; Negative net-pay automatic `hold` trigger.
   - Hold-release arrear carry-forward to subsequent cycle.
2. **Income Tax Golden Matrix (200+ Scenarios)**:
   - **Old vs New Regime u/s 115BAC** across income tiers from ₹3L to ₹6Cr.
   - Standard Deduction (`₹50,000` Old vs `₹75,000` New), Age brackets (`<60`, `60–79`, `>=80`).
   - Section 87A Rebate exact boundary + **New Regime Marginal Relief** (e.g., income ₹7,00,100 / ₹12,00,100 depending on FY slab config).
   - **Surcharge Cliff Marginal Relief** at ₹50,00,001 / ₹1,00,00,001 / ₹2,00,00,001 / ₹5,00,00,001 (verifying 37% Old vs 25% capped New!).
   - Monthly HRA exemption (Metro 50% vs Non-Metro 40%, mid-year rent hike, landlord PAN validation > ₹1L).
   - **Variable Pay Single-Month TDS Carving**: Bonus paid in May deducts exact marginal slab tax in May and leaves June–March regular TDS smooth.
   - Previous Employer Income + TDS credit + Mid-year joiner FY projection.
   - **Property-Based Invariants (`fast-check`)**: For 10,000 random valid incomes/deductions, assert `total_tax >= 0`, `net_taxable_income >= 0`, tax is monotonically non-decreasing with income (after marginal relief!), and `sum(monthly_tds) + tds_already_paid == total_annual_tax` within `₹1` rounding tolerance.
3. **Attendance & Leave Golden Matrix (100+ Scenarios)**:
   - Night shifts crossing midnight (`22:00 → 07:00`), missing out-punch, grace-period thresholds, half-day/full-day cutoffs.
   - Sandwich rule across weekend, public holiday, and **month-end boundary (e.g., 31st Jan Absent + 1st Feb Sunday + 2nd Feb Absent)** + leap year Feb 29.
   - Double-entry Leave Ledger concurrency test (10 parallel leave-submission requests for the same employee with 1 day balance → strictly **1 succeeds, 9 fail with `409 INSUFFICIENT_BALANCE`**!).

---

## 4. Playwright E2E, Mobile Responsiveness & Accessibility (`>= 95%`)

Runs in headless Chromium + WebKit across two standard viewports on every PR to `main`:
- **Mobile Viewport**: `390 × 844` (iPhone 14, touch enabled, 3G/4G throttled profile)
- **Desktop Viewport**: `1440 × 900`

### Critical E2E Suites + Automated Checks
1. **Zero Horizontal Overflow Assertion**: On every visited route at `390px`, assert `document.documentElement.scrollWidth <= window.innerWidth`.
2. **Automated Accessibility (`@axe-core/playwright`)**: Every route MUST report **0 critical and 0 serious WCAG 2.2 AA violations**.
3. **15 End-to-End Business Journeys**:
   - Auth login, forced password change, MFA enrollment, token refresh rotation, logout.
   - Employee onboarding create → edit → transfer → confirmation → resignation → multi-dept clearance → FnF slip.
   - Mobile PWA geofence + mocked camera punch (online & offline IndexedDB queue → reconnect sync!).
   - Shift roster publish → Leave apply → Manager approve → Double-entry leave ledger verify → Attendance freeze blocks edit.
   - Pay structure create → Checker approve → Monthly payroll batch run → Finalize → Bank transfer Excel download → Self payslip PDF download.
   - Reimbursement annual plan submit/approve → Special allowance carve-out verified in payroll → Monthly claim submit/approve/pay.
   - Income Tax regime comparison → Declaration + proof upload → HR raise issue → Employee resubmit → HR verify & freeze → Form 24Q & Tax Sheet download.
   - *(Phase 2)* Public `/careers` apply → ATS shortlist & interview → Offer approval & candidate acceptance → Pre-joining docs → Atomic `Candidate → Employee` hire!

---

## 5. Lighthouse CI, Load Testing & Security Scan Gates

### 5.1 Lighthouse CI Hard Thresholds (`lighthouserc.json`)

```json
{
  "ci": {
    "collect": {
      "numberOfRuns": 3,
      "url": [
        "http://localhost:3000/login",
        "http://localhost:3000/careers",
        "http://localhost:3000/dashboard",
        "http://localhost:3000/attendance/punch",
        "http://localhost:3000/payroll/my-payslips",
        "http://localhost:3000/tax/my-declarations"
      ]
    },
    "assert": {
      "assertions": {
        "categories:performance": ["error", { "minScore": 0.95 }],
        "categories:accessibility": ["error", { "minScore": 0.95 }],
        "categories:best-practices": ["error", { "minScore": 0.95 }],
        "categories:seo": ["error", { "minScore": 0.95 }],
        "largest-contentful-paint": ["error", { "maxNumericValue": 1800 }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.05 }],
        "total-blocking-time": ["error", { "maxNumericValue": 150 }]
      }
    }
  }
}
```

### 5.2 k6 Scalability & Soak Benchmarks (Pre-Release Gate)

| Scenario | Traffic Profile | Pass Threshold |
|---|---|---|
| **Morning Retail Punch Storm (9:00 AM IST)** | 1,000 concurrent VUs punching in over 5 mins | `p95 < 150ms`, `p99 < 350ms`, **0.00% 5xx**, 0 duplicate punches |
| **Salary Day Payslip Rush** | 1,500 concurrent VUs downloading payslips & viewing dashboards | `p95 < 200ms` API, presigned S3 PDF delivery `< 400ms`, **0% errors** |
| **10,000-Employee Monthly Payroll Run** | Single BullMQ batch job across 4 worker pods | Complete run `< 90 seconds`, memory steady `< 512 MB/pod`, zero DB deadlocks |
| **2-Hour Mixed Soak Test** | 300 sustained VUs across all 5 modules | Zero heap growth / connection-pool exhaustion, flat `p95 < 120ms` |

### 5.3 Automated Security & Supply-Chain Pipeline (CI/CD)

| Stage | Tool | Failure Policy |
|---|---|---|
| **Pre-Commit / PR** | `tsc --noEmit` (strict), `eslint` (module boundaries), `prettier`, `TruffleHog` (secrets) | Fail on **any** error or leaked secret |
| **PR Security SAST** | `Semgrep` (OWASP Top 10, Node/TS, SQLi, XSS, Auth bypass rules) | Fail on any High/Critical finding |
| **Dependency & Container Scan** | `pnpm audit`, `Trivy` (Docker images) | Fail on any High/Critical CVE with fix available |
| **Nightly / Staging DAST** | **OWASP ZAP** automated API scan driven by NestJS OpenAPI 3.1 spec + Authenticated active scan | Fail release on any High/Critical alert; Medium triaged with SLA |
| **Pre-Go-Live VAPT** | Independent manual gray-box penetration test specifically targeting **Lower-Role → Higher-Role escalation, Payroll/Tax IDOR, RLS bypass, and File Upload** | **0 Critical / 0 High** open findings before production cutover |

---

## 6. Release Sign-Off Gate Checklist

Before promoting any phase or production release, CI/CD outputs a signed **Quality Gate Report** requiring green checks across all 8 criteria:

- [ ] **TypeScript & Lint**: `0` errors across all apps & packages (`strict: true`, `noUncheckedIndexedAccess: true`)
- [ ] **Calc Engine Coverage**: `>= 99%` statements/branches + `100%` Golden Payroll/Tax parity (`₹0.00` variance)
- [ ] **Global Unit + Integration Coverage**: `>= 95%` across `apps/api`, `apps/worker`, `apps/web`, `packages/*`
- [ ] **RBAC/ABAC/RLS Penetration Matrix**: `100%` pass across all 9 Role Tiers × 5 Scopes (including `0` upward leaks & instant Redis revocation)
- [ ] **Playwright Mobile (390px) & Desktop (1440px) E2E**: `>= 98%` pass + `0` horizontal overflows + `0` axe-core critical/serious WCAG 2.2 AA violations
- [ ] **Lighthouse CI**: `>= 95` on Performance, Accessibility, Best Practices, and SEO (`<= 180 KB` initial gzipped JS)
- [ ] **k6 Scalability Benchmark**: `p95 < 150ms` at 1,000 VUs, 10k payroll batch `< 90s`, `0%` error rate
- [ ] **SAST / DAST / Container Security**: `0` Critical/High findings in Semgrep, Trivy, `pnpm audit`, and OWASP ZAP
