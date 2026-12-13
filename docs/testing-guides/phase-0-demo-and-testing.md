# Phase 0 — Demo & Automated Testing Guide

This guide walks through starting the Phase 0 HRMS stack locally, running the **automated Chrome browser E2E test suite**, verifying the **9-Role PostgreSQL `FORCE RLS` security matrix**, and manually demoing every Phase 0 screen and zero-trust boundary.

---

## 1. One-Time Local Database Setup

If you have not yet created the `hrms_admin` role and `hrms` database in your local PostgreSQL (`localhost:5432`), run this once (replace `-U postgres` with your local Postgres superuser if different):

```bash
psql -U postgres -d postgres \
  -c "CREATE ROLE hrms_admin LOGIN SUPERUSER PASSWORD 'hrms_admin_dev_password';" \
  -c "CREATE DATABASE hrms OWNER hrms_admin;"
```

*(Alternatively, if using Docker Desktop, run `docker compose up -d` from the repository root.)*

Then apply the Phase 0 schema (`FORCE RLS`, `ltree`, `pgcrypto`, non-superuser `hrms_app` `NOBYPASSRLS` role, immutable audit table) and seed both multi-tenant demo organizations (`Acme Enterprise` + `Globex Corporation`):

```bash
pnpm db:migrate
pnpm db:seed
```

---

## 2. Start the Full Stack Locally

Start the NestJS Fastify API (`:4000`), BullMQ Worker, and Next.js 15 Web App (`:3000`) together:

```bash
pnpm dev
```

| Service | URL | Notes |
|---|---|---|
| **Web Application (PWA)** | `http://localhost:3000` | Auto-redirects `/` → `/login` when signed out |
| **API Health Check** | `http://localhost:4000/api/v1/healthz` | Returns `{"status":"ok"}` |
| **API Readiness Check** | `http://localhost:4000/api/v1/readyz` | Verifies live PostgreSQL + Redis connections |
| **Swagger OpenAPI 3.1 UI** | `http://localhost:4000/api/docs` | Enabled in non-production environments only |

---

## 3. Automated Testing Commands

### A. Automated Browser E2E Suite (Opens Real Google Chrome)

With `pnpm dev` running in one terminal, run any of these in a second terminal:

```bash
# Watch Chrome automatically open, log into every persona, click through every screen,
# test CSRF, BullMQ jobs, escalation guards, white-label themes, audit chain & mobile 390px
pnpm test:e2e:headed

# Run fast headless Chrome E2E (ideal for CI / pre-commit — completes in ~9s)
pnpm test:e2e

# Open Playwright's interactive visual step-by-step debugger UI
pnpm test:e2e:ui
```

**What [`packages/testing/e2e/phase0.e2e.spec.ts`](../../packages/testing/e2e/phase0.e2e.spec.ts) automatically verifies:**
1. **Health, Swagger & Hardening**: Verifies `/healthz`, `/readyz` (PostgreSQL + Redis), Swagger UI loads cleanly, unauthenticated API returns `401`, and `/dashboard` redirects to `/login` with `X-Frame-Options: DENY` and `X-Content-Type-Options: nosniff`.
2. **Invalid Credentials**: Confirms wrong password shows generic `Invalid email or password.` without leaking account existence.
3. **CXO (`L7`) Full Governance**:
   - Sees all 9 Acme employees (`ACME-0001`–`ACME-C001`) and **0** Globex Corp rows.
   - Sees CXO confidential executive net pay (`₹3,47,500`).
   - **CSRF Double-Submit Proof**: `POST /api/v1/core/sequences/next` without `X-CSRF-Token` returns `403 CSRF_INVALID`; with cookie-matched `X-CSRF-Token` returns `201` (`ACME-0001`).
   - **BullMQ Async Worker Proof**: Clicks `Run Demo Async Job` → verifies job progresses to `10/10` `completed`.
   - **Roles & Privilege Escalation Guard**: Creates a custom `L2` role in `<ResponsiveSheet />`, then attempts to create an `L8` role → verifies server rejects with `403`.
   - **Users & Scopes**: Confirms Org A users render and **0** Org B users leak.
   - **Tamper-Evident Audit Chain**: Clicks `Verify SHA-256 Chain` → verifies **`Integrity check: INTACT`**.
   - **White-Label Live Re-Branding**: Changes primary hex to `#7C3AED` → confirms CSS variable `--brand-primary` updates live without code deploy → restores `#2563EB`.
4. **Payroll Specialist (`L6`) — Executive Comp Shield**: Verifies standard workforce slips show, while CXO (`ACME-0001`) and `₹3,47,500` are completely invisible at PostgreSQL RLS layer; `Tenant Settings` link is hidden and direct `PATCH /api/v1/core/organization` returns `403`.
5. **HR Executive (`L5`) — Rank Ceiling**: Sees `L0`–`L4` + self, **0** rows for `L6` Payroll & `L7` CXO, and ONLY own paid slip (`₹82,500`).
6. **Employee (`L1`) on Mobile (`390×844`)**: Confirms **zero horizontal overflow**, fixed mobile bottom navigation bar, self-only paid slip (`₹39,500`), `403` on employee directory API, and light/dark mode toggle.
7. **Org B (`Globex Corporation`) Cross-Tenant Isolation**: Confirms tenant branding switches automatically to green `#059669`, shows only `GLOBEX-0001`, and **0** Acme Enterprise rows leak.

### B. Unit Tests, Coverage & Live PostgreSQL `FORCE RLS` Penetration Matrix

```bash
# Unit tests + 9-Role policy matrix + property-based money calc tests (with coverage)
pnpm test

# Live PostgreSQL FORCE RLS penetration matrix via strict non-superuser `hrms_app` (NOBYPASSRLS)
pnpm test:security

# Full strict TypeScript + ESLint + production build gate
pnpm typecheck && pnpm lint && pnpm build
```

---

## 4. Seeded Multi-Tenant Personas (Manual Demo Matrix)

All seeded demo accounts use password **`Admin@12345!`**. You can click the quick-fill buttons on `/login` or enter any email directly.

| Organization | Persona Email | Rank | Scope | What You Should Observe on `/dashboard` |
|---|---|---|---|---|
| **Acme Enterprise** (`#2563EB`) | `cxo@acme.local` | `L7` | `ORG` (Exec Comp ON) | All 9 Acme employees, all 8 payslips incl. `₹3,47,500`, all 5 admin nav pages, BullMQ jobs, Audit SHA-256 verifier, Tenant Settings |
| **Acme Enterprise** | `payroll@acme.local` | `L6` | `ORG` (Exec Comp OFF) | 8 Acme employees (`ACME-0001` hidden), 7 payslips (**CXO `₹3,47,500` hidden**), no Tenant Settings |
| **Acme Enterprise** | `hr@acme.local` | `L5` | `ORG` | 7 Acme employees (`L6` & `L7` hidden), **only 1 payslip** (own `₹82,500`) |
| **Acme Enterprise** | `manager@acme.local` | `L3` | `SUBTREE` (`root.cxo.mgr1`) | Only Site 1 subtree (`ACME-0004`, `ACME-0005`, `ACME-0007`), Site 2 branch hidden, own payslip only |
| **Acme Enterprise** | `sitemgr1@acme.local` | `L2` | `LOCATION` (Site 1) | Only Site 1 lower-rank staff (`ACME-0005`, `ACME-0007`, `ACME-C001`), Site 2 & Manager `L3` hidden |
| **Acme Enterprise** | `employee@acme.local` | `L1` | `SELF` | Directory hidden (`Self`), own `paid` April slip (`₹39,500`) visible |
| **Acme Enterprise** | `employee2@acme.local` | `L1` | `SELF` | Directory hidden (`Self`), **0 payslips** (April slip is `draft` — blocked at PostgreSQL RLS) |
| **Globex Corp** (`#059669`) | `admin@globex.local` | `L7` | `ORG` (Exec Comp ON) | Live **green** tenant theme, ONLY `GLOBEX-0001` (`₹2,87,500`), **0 Acme rows anywhere** |

---

## 5. Manual Interactive Demo Checklist (5 Minutes)

1. **Responsive Mobile Check**: Open Chrome DevTools (`Cmd + Option + I`) → toggle Device Toolbar (`Cmd + Shift + M`) → select **iPhone 14 Pro (`390×844`)**.
   - Confirm desktop sidebar disappears and the **bottom tab bar** anchors cleanly at the bottom.
   - Visit `/admin/roles` and `/admin/users`: confirm the desktop data table automatically switches to **stacked mobile cards** with zero horizontal scrollbar.
   - Click `New Role` on `/admin/roles`: confirm the drawer opens as a **bottom sheet** on mobile vs a **right slide-over sheet** on desktop.
2. **Privilege Escalation Proof**: On `/admin/roles` as `cxo@acme.local` (`L7`), try creating a role with Rank `8` → observe the instant `403` rejection banner.
3. **Tamper-Evident Audit Chain**: On `/admin/audit`, click **Verify SHA-256 Chain** → observe `Integrity check: INTACT`.
4. **Live White-Label Re-Branding**: On `/admin/settings`, change the color picker (e.g. emerald or purple) and click **Save Tenant Settings** → watch buttons, active nav pills, and badges re-theme live immediately.
5. **Cross-Tenant Isolation**: Sign out and log in as `admin@globex.local` → confirm the workspace immediately switches to **Globex Corporation** (`#059669` green) with zero Acme data visible.
