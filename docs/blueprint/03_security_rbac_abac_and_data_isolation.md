# 03 — Zero-Trust Security, RBAC/ABAC & Hierarchy Isolation Specification

> [!CAUTION]
> **Non-Negotiable Security Invariant:** A user with a lower role rank **MUST NEVER** be able to read, list, search, aggregate, export, or mutate personal, attendance, payroll, income-tax, or HR records belonging to a higher-role user—or out-of-scope peers—even if they know the target's UUID, craft direct API requests, or encounter a bug in a frontend page or backend service method.

---

## 1. Five-Layer Defense-in-Depth Model

Every single HTTP request passes through **five independent, fail-closed security gates**. Bypassing or misconfiguring Layer 1 never compromises Layers 2–5.

```mermaid
flowchart TD
    Req["Incoming Request"] --> L1["Layer 1: Edge & Next.js Middleware (CSP, HSTS, CSRF Origin Check, Session Cookie Gate)"]
    L1 --> L2["Layer 2: Fastify/NestJS AuthN Guard (RS256/EdDSA JWT + Redis Session/Revocation + Password Change Lock)"]
    L2 --> L3["Layer 3: Declarative Endpoint RBAC Guard (Global DENY-BY-DEFAULT; Explicit @RequirePermission)"]
    L3 --> L4["Layer 4: Domain ABAC & Rank Ceiling Guard (Actor Rank >= Target Rank + Org/Geo/Subtree Scope + Ownership)"]
    L4 --> L5["Layer 5: PostgreSQL Row-Level Security (RLS) + Field-Level Masking/Encryption (Enforced inside DB Tx)"]
    L5 --> Audit["Immutable SHA-256 Hash-Chained Security Audit Log"]
```

---

## 2. The 9-Tier Role Rank Hierarchy (Solving Upward Access Completely)

Unlike the legacy flat `Role` collection, **every role has an immutable numeric `rank_level` (`0` to `8`) and explicit sensitivity flags**. Every employee automatically derives an **`effective_sensitivity_rank`** equal to `MAX(assigned_role.rank_level, grade.min_sensitivity_rank)`.

| Tier | Rank | Canonical Roles | Default Data Scope | Can View Higher-Rank Data? | Salary / Tax / PII Visibility |
|---|---|---|---|---|---|
| **L0** | `0` | External Candidate, Off-Roll Contractor Worker | `SELF` (candidate/worker portal only) | **NEVER** | Own onboarding/offer docs only |
| **L1** | `1` | Regular Employee | `SELF` | **NEVER** | Own profile, own payslips, own tax, own attendance |
| **L2** | `2` | Store Manager / Shift Lead / Team Lead | `SELF` + `LOCATION` (assigned store only, `target_rank < 2`) | **NEVER** | Store attendance, roster & store candidates (`L0–L1`); **NO** salary/tax/PAN/Aadhaar of staff |
| **L3** | `3` | Line Manager / Department Lead | `SELF` + `SUBTREE` (`org_path <@ actor_path`, `target_rank < 3`) | **NEVER** | Team attendance, leave/transfer/PIP/resignation approvals for direct & indirect reportees; **NO** salary/tax/bank PII |
| **L4** | `4` | Area / Cluster / Regional Manager / Dept Function Head | `SELF` + `GEO_SCOPE` (`area`/`cluster`/`region` or `dept+loc`, `target_rank < 4`) | **NEVER** | Aggregated KPIs, heatmaps, approvals within assigned geo/dept; **NO** raw salary/tax/bank PII |
| **L5** | `5` | HR Executive / Regional HR / Recruiter | `GEO_SCOPE` or `ORG` (`target_rank <= 4` by default) | **NEVER** (Blocked from `L5+` peers & `L6–L8` leadership) | Employee master & recruitment ops for `L0–L4`; masked PII by default (`unmask` audited); **NO** payroll/tax access |
| **L6** | `6` | Payroll Specialist / Tax & Compliance Officer | `ORG` (non-confidential employees, `target_rank <= 5` & `is_confidential_comp = false`) | **NEVER** (Blocked from `L7–L8` & Executive Comp) | Full Payroll, Reimbursements, Statutory PF/ESI/LWF/PTAX & Income Tax for standard workforce |
| **L7** | `7` | HR Head / Finance Head / CXO / Org Admin | `ORG` (`target_rank <= 7`, includes `is_confidential_comp = true` if granted `payroll.executive:read`) | **NEVER** (Blocked from `L8` Platform Super Admin) | Full organizational HR & Executive Compensation (strictly audited with reason prompt) |
| **L8** | `8` | Platform Super Admin | Multi-Org (`ALL`) | System governance only | Full system administration; **every access to Payroll/PII requires Break-Glass JIT elevation + audit** |

### 2.1 Four Mathematical Access Invariants

For any `actor` requesting `action` (`read | create | update | approve | export | delete`) on `target` record belonging to `target_employee`:

1. **Tenant Invariant (Absolute)**:
   `target.organization_id === actor.active_organization_id` (enforced by JWT claim + PostgreSQL RLS).
2. **Self-Access Invariant**:
   If `target_employee.id === actor.employee_id`, allow ONLY actions in the explicit `self.*` permission namespace (e.g., `self.payslip:read`, `self.tax:write`, `self.leave:create`). Self can **never** approve their own leave, resignation, pay structure, reimbursement, or tax verification (**Segregation of Duties — SoD**).
3. **No-Upward-Access Invariant (Strict Rank Ceiling)**:
   For any non-self target (`target_employee.id !== actor.employee_id`):
   - Standard operational roles (`L2–L6`): **`target_employee.sensitivity_rank < actor.max_rank`** (strict `<`, so even a peer HR Executive `L5` cannot inspect another HR Executive `L5`'s confidential HR file, and NEVER an HR Head `L7` or CXO `L7`).
   - Org Admin / HR Head (`L7`): **`target_employee.sensitivity_rank <= 7`**, and accessing `is_confidential_comp = true` requires the separate `payroll.executive:read` capability.
   - **Role Assignment Escalation Guard**: No user can assign, edit, or grant a role with `rank_level >= actor.max_rank`, nor assign permissions they do not themselves hold.
4. **Domain & Scope Intersection Invariant**:
   Both **Functional Permission** AND **Data Scope** must match:
   - Example: A **Regional HR (`L5`)** assigned to `Region = North` with `employee.master:read` can view `L0–L4` employees in `Region = North`, **cannot** view `Region = South`, **cannot** view `L7` executives in `Region = North`, and **cannot** call `/api/v1/payroll/*` (no payroll permission).
   - Example: A **Store Manager (`L2`)** with `attendance.roster:manage` can manage shifts for `L1` staff at their own `location_id`, **cannot** query any other store, and **cannot** read employee PAN/Aadhaar/Bank/Salary fields.

---

## 3. PostgreSQL Row-Level Security (RLS) Implementation

Even if a developer accidentally omits a `WHERE` clause in a query or joins across tables, **PostgreSQL itself enforces tenant, rank, and scope isolation**.

### 3.1 Per-Transaction Security Context Binding (NestJS + Drizzle)

Every authenticated request runs inside a scoped transaction helper (`db.withSecurityContext(ctx, async (tx) => ...)`):

```sql
-- Executed atomically at the start of EVERY DB transaction (SET LOCAL resets on commit/rollback)
SELECT
  set_config('app.org_id',            $1, true),
  set_config('app.user_id',           $2, true),
  set_config('app.employee_id',       $3, true),
  set_config('app.actor_rank',        $4, true), -- integer 0..8
  set_config('app.actor_org_path',    $5, true), -- ltree path of actor
  set_config('app.scope_type',        $6, true), -- SELF|SUBTREE|GEO|ORG|SUPER
  set_config('app.allowed_loc_ids',   $7, true), -- comma-separated UUIDs from Redis/DB scope resolver
  set_config('app.can_exec_comp',     $8, true), -- 'true' | 'false'
  set_config('app.bypass_rls_worker', 'false', true);
```

> [!IMPORTANT]
> The application database user (`hrms_app_role`) MUST **NOT** have `SUPERUSER` or `BYPASSRLS` privileges, and all tables MUST use `ALTER TABLE ... FORCE ROW LEVEL SECURITY;` so even table-owner queries respect RLS! Only the dedicated migration user runs DDL.

### 3.2 Concrete PostgreSQL RLS Policies (Employees & Payroll)

```sql
-- 1. EMPLOYEES TABLE: Strict Tenant + Self + Rank Ceiling + Tree/Geo Scope
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees FORCE ROW LEVEL SECURITY;

CREATE POLICY employees_isolation_read ON employees
FOR SELECT USING (
  organization_id = current_setting('app.org_id', true)::uuid
  AND deleted_at IS NULL
  AND (
    -- Always allow viewing own row
    id = NULLIF(current_setting('app.employee_id', true), '')::uuid
    OR (
      -- Super Admin (L8) or Org Admin (L7) within rank ceiling
      current_setting('app.actor_rank', true)::int >= 7
      AND sensitivity_rank <= current_setting('app.actor_rank', true)::int
    )
    OR (
      -- Operational / Managerial roles: STRICTLY lower target rank (< actor_rank)
      sensitivity_rank < current_setting('app.actor_rank', true)::int
      AND (
        (current_setting('app.scope_type', true) = 'ORG')
        OR (
          current_setting('app.scope_type', true) = 'SUBTREE'
          AND org_path <@ current_setting('app.actor_org_path', true)::ltree
        )
        OR (
          current_setting('app.scope_type', true) = 'GEO'
          AND location_id = ANY(string_to_array(current_setting('app.allowed_loc_ids', true), ',')::uuid[])
        )
      )
    )
  )
);

-- 2. PAYROLL_RUN_ITEMS TABLE: Adds Executive Comp Shield & Payroll Module Gate
ALTER TABLE payroll_run_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_run_items FORCE ROW LEVEL SECURITY;

CREATE POLICY payroll_items_isolation_read ON payroll_run_items
FOR SELECT USING (
  organization_id = current_setting('app.org_id', true)::uuid
  AND (
    -- Self can ONLY see own finalized/paid slips (never draft/hold!)
    (
      employee_id = NULLIF(current_setting('app.employee_id', true), '')::uuid
      AND status IN ('finalized', 'paid')
    )
    OR (
      -- Only Payroll Specialists (L6+) with strict rank & executive comp shield
      current_setting('app.actor_rank', true)::int >= 6
      AND EXISTS (
        SELECT 1 FROM employees e
        WHERE e.id = payroll_run_items.employee_id
          AND e.organization_id = payroll_run_items.organization_id
          AND (
            (current_setting('app.actor_rank', true)::int = 6
              AND e.sensitivity_rank < 6
              AND e.is_confidential_comp = false)
            OR (current_setting('app.actor_rank', true)::int >= 7
              AND e.sensitivity_rank <= current_setting('app.actor_rank', true)::int
              AND (e.is_confidential_comp = false OR current_setting('app.can_exec_comp', true) = 'true'))
          )
      )
    )
  )
);
```

### 3.3 Write & Insert Protection (Fixing Legacy SEC-06)

Every `INSERT` and `UPDATE` RLS policy uses `WITH CHECK (...)`:
- A `self.*` create (`attendance_requests`, `reimbursement_claims`, `income_tax_declarations`, `resignations`) enforces `WITH CHECK (employee_id = current_setting('app.employee_id')::uuid AND status = 'draft' OR status = 'pending')` — making it impossible to submit a request in another employee's name or pre-set `status = 'approved'`.
- Approval endpoints enforce **Segregation of Duties**: `approved_by <> employee_id` AND `actor_rank > target.sensitivity_rank` (or actor is the designated workflow approver for that step).

---

## 4. Field-Level Access Control (FLAC) & PII Encryption

### 4.1 Sensitive Field Vault (`employee_pii_vault`)

| Field Group | Storage Mechanism | Searchable? | Default API Response | Unmask Requirement |
|---|---|---|---|---|
| **Aadhaar Number** | AES-256-GCM (KMS Envelope DEK) | Yes via `HMAC-SHA256(pepper, aadhaar)` blind index (for duplicate/conflict checks!) | `XXXX-XXXX-4821` | `pii.govt_id:unmask` + `actor_rank > target_rank` + Audit Log |
| **PAN Number & Landlord PAN** | AES-256-GCM | Yes via HMAC blind index | `XXXXX1234X` | `pii.govt_id:unmask` OR `tax.compliance:export` (Form 24Q) + Audit Log |
| **Bank Account Number** | AES-256-GCM | Last 4 digits stored plaintext | `XXXXXXXX9012` | `payroll.bank_transfer:export` (`L6+`) + Audit Log |
| **Face Embedding Vector** | AES-256-GCM | Never returned to client! Verified server-side or via ephemeral session token | **Never serialized** | Internal attendance verification service only |
| **Salary / CTC / Tax Totals** | `NUMERIC(14,2)` in RLS-protected tables | Restricted to `L6+` & `SELF` | **Omitted completely** from non-payroll DTOs (e.g. Org Chart, Directory, Attendance) | `payroll.read` + RLS + Rank Ceiling |

### 4.2 Explicit Response DTO Projection (Zero Over-Fetching)

Unlike legacy `DbService` (where clients pass `fields: [...]` in query strings), **clients can NEVER specify database fields to project**. Every endpoint returns a strict, static Zod-serialized Response DTO (`EmployeeDirectoryDto` vs `EmployeeHrDetailDto` vs `EmployeePayrollDto`). Sensitive fields (`passwordHash`, `mfaSecret`, `refreshTokenHash`, `faceEmbedding`) are excluded at the ORM repository layer.

---

## 5. Authentication, Session & API Hardening

```mermaid
sequenceDiagram
    participant Browser as Mobile/Desktop PWA
    participant Edge as Next.js Edge Middleware
    participant API as NestJS Fastify API
    participant Redis as Redis 7
    participant PG as PostgreSQL 16

    Browser->>API: POST /api/v1/auth/login (email/password or OTP or Google)
    API->>Redis: Check IP + Account Lockout (5 fails -> 15m exponential)
    API->>PG: Verify Argon2id password hash + user status == active
    API->>PG: Create auth_session (family_id, device_fingerprint, hashed refresh_token)
    API-->>Browser: Set-Cookie: __Host-access_token (15m, HttpOnly, Secure, SameSite=Lax)<br/>Set-Cookie: __Host-refresh_token (7d, HttpOnly, Secure, Path=/api/v1/auth/refresh)<br/>Set-Cookie: csrf_token (readable, double-submit)
    Browser->>Edge: GET /payroll/my-payslips (with cookies)
    Edge->>Edge: Verify JWT signature (EdDSA public key) + mustChangePassword flag
    Edge-->>Browser: Stream SSR Shell / Redirect /login if invalid
    Browser->>API: POST /api/v1/attendance/punch (Cookies + X-CSRF-Token)
    API->>Redis: Check token denylist + fetch cached user rank/scopes (v{permVersion})
    API->>PG: BEGIN; SET LOCAL app.*; Execute RLS-protected query; COMMIT;
    API-->>Browser: 200 OK (Strict DTO)
```

### Mandatory AuthN & Transport Controls

1. **Password Hashing**: **Argon2id** (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`) with password history (last 5 hashes rejected) and breach-list check.
2. **Short-Lived Asymmetric JWTs + Rotating Refresh Tokens**:
   - Access token: **EdDSA (`Ed25519`)** signed, **15-minute TTL**, stored ONLY in `__Host-` prefixed `HttpOnly; Secure; SameSite=Lax` cookie (zero tokens in `localStorage` or `sessionStorage`).
   - Refresh token: **7-day sliding / 30-day absolute TTL**, rotated on every use with **Reuse Detection**: if a previously rotated refresh token is presented, the entire token family is immediately revoked and the user is alerted (mitigating stolen cookies).
   - **Mandatory MFA (TOTP / WebAuthn Passkey)** for **`L6` (Payroll/Tax), `L7` (HR Head/Org Admin), and `L8` (Super Admin)** accounts.
3. **CSRF Protection**: Strict `Origin`/`Referer` verification + Double-Submit signed CSRF token (`X-CSRF-Token` header) on all state-changing (`POST/PUT/PATCH/DELETE`) routes.
4. **Strict Payload & Upload Limits**: Default JSON body limit **1 MB** (not legacy 50 MB!); file uploads go directly to **private S3 via presigned PUT URLs** (max 10 MB, strict MIME + magic-byte validation, async ClamAV virus scan before marking file `clean`, served via 5-minute presigned GET URLs—never public S3 URLs).
5. **Security Headers (Next.js & Fastify)**: Strict per-request nonce `Content-Security-Policy`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`.
6. **Zero Impersonation Loopholes**: Support impersonation (replacing legacy `virtual-admin`) is strictly restricted to `L8` with mandatory ticket ID, 30-minute hard expiry, prominent red UI banner, **blocked from reading/exporting Payroll or unmasked PII**, and dual-actor audit logging (`actor_id` + `impersonated_user_id`).
7. **15-Minute Shared-Terminal Idle Timeout**: Preserves and hardens legacy `useIdleTimeout` — automatic 15-minute inactivity timer (configurable per org, e.g., 10 min on store kiosks) with a 60-second countdown modal that revokes the server session cleanly on expiry.
8. **Cookie / Ephemeral Ticket Auth for Realtime Connections (Fixes SEC-15)**: SSE/WebSocket gateways NEVER accept JWTs in URL query strings (`?token=...`). Connections authenticate via the `__Host-access_token` HttpOnly cookie or a single-use 30-second opaque Redis ticket (`POST /api/v1/realtime/ticket`).

---

## 6. Immutable Security Audit Trail & SIEM Readiness

Every sensitive event writes an append-only row to `security_audit_logs` (PostgreSQL monthly range partitions, `UPDATE`/`DELETE` revoked from `hrms_app_role`):

- **What is always logged**: Login/logout/MFA/lockout, role/permission/scope changes, failed `403` authorization/rank violations (anomaly alerts!), PII unmasking, Payroll run/finalize/unfreeze/disburse, Bank Transfer / Form 24Q / Master Sheet exports, Candidate→Employee conversion, Salary structure approvals, and Admin password resets.
- **Tamper Evidence**: Each row computes `row_hash = SHA256(prev_row_hash || timestamp || actor_id || action || resource_id || diff_json)` per organization partition, verifiable nightly by an integrity job.
- **Zero PII Leakage in Logs**: Structured Pino logs automatically redact `password`, `token`, `cookie`, `aadhaar`, `pan`, `bank_account`, `otp`, and `face_embedding` before stdout/OTel export.
