# 06 — Modern Responsive UI/UX & PWA Design System

> [!IMPORTANT]
> **Design Mandate:** The new HRMS must feel like a flagship modern SaaS product (Linear / Stripe / Rippling caliber) on **both a 375px smartphone and a 1920px desktop monitor**—with zero `react-native-web` quirks, zero horizontal page overflow, zero 1000px desktop modals trapping mobile users, sub-second page transitions, and **Lighthouse >= 95** across Mobile & Desktop.

---

## 1. Visual Language & Design Tokens (Tailwind CSS v4 + shadcn/ui)

### 1.1 Aesthetic & Typography Foundation

- **Component Primitive Layer**: **shadcn/ui** built on **Radix UI** primitives (giving WAI-ARIA keyboard navigation, focus traps, screen-reader announcements, and RTL/touch support automatically).
- **Color Architecture (Semantic CSS Variables + Dark Mode)**:
  - Clean neutral slate canvas (`--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--border-subtle`) with crisp high-contrast text (`>= 4.5:1` AA normal text, `>= 3:1` UI components).
  - Brand accent token (`--brand-primary`, `--brand-primary-subtle`) configurable per tenant Organization (multi-org theming preserved cleanly without inline `color-mix` hacks).
  - Strictly semantic status palette (never raw hardcoded hexes): `success` (Paid / Verified / Present), `warning` (Pending / Hold / Regularise), `danger` (Absent / Rejected / Frozen / Error), `info` (Draft / Submitted / In Review).
- **Typography**:
  - Primary UI font: **Inter** (or **Plus Jakarta Sans** headings + **Inter** body) loaded via `next/font/google` (zero layout shift `font-display: swap`).
  - **Mandatory `tabular-nums`** (`font-variant-numeric: tabular-nums`) on ALL salary amounts, tax slabs, employee codes, punch timestamps, and KPI counters so columns align effortlessly.
  - **Devanagari PDF Support**: `Noto Sans Devanagari` bundled inside Playwright PDF workers for bilingual HR letters.

---

## 2. Mobile-First Responsive Shell & Navigation

Replacing the legacy 1,096-line client-side `router.tsx` with true **Next.js 15 App Router layouts** and adaptive viewport navigation:

```mermaid
flowchart LR
    subgraph Desktop["Desktop (>= 1024px)"]
        DRail["Collapsed Icon Module Rail (64px): Home, HR, Attendance, Payroll, Tax, Recruitment, Admin"]
        DSide["Contextual Sub-Nav Sidebar (240px, collapsible)"]
        DTop["Top Bar (56px): Breadcrumbs, Cmd+K Global Search, Org Switcher, Notifications, Avatar"]
        DMain["Fluid Content Workspace + Optional Right Slide-Over Drawer"]
    end

    subgraph Mobile["Mobile (< 768px — PWA Native Feel)"]
        MTop["Compact Sticky Header (52px): Module Title, Search Icon, Notification Bell"]
        MMain["Single-Column Card Stream (16px gutter, Safe-Area Aware)"]
        MNav["Fixed Bottom Tab Bar (64px + safe-area-inset-bottom): Home | Punch | Pay & Tax | Requests | More Drawer"]
    end
```

### 2.1 Strict Interaction Surface Rules (Eliminating Legacy `1000px` Modals)

| Task Complexity | Legacy Pattern (Broken on Mobile) | New Responsive Pattern |
|---|---|---|
| **Quick Confirmation / Status Action** (Approve/Reject, Mark Hold, Freeze) | Centered `700px` modal | **Responsive AlertDialog** (max-w-md centered on desktop, bottom drawer on `< 640px`) |
| **Medium Form / Inspection** (Apply Leave, Regularise Punch, Add Claim, View Payslip Summary, Schedule Interview) | Fixed `1000px` centered modal | **Right Slide-Over Sheet (`480–640px`) on Desktop → Full-Height Swipeable Bottom Sheet (Vaul) on Mobile** |
| **Complex Multi-Section Workflow** (Employee 360, Pay Structure Builder, Income Tax Declaration Wizard, Offer Negotiation, Shift Roster Grid) | Cramped `1000px` modal | **Dedicated App Router Page** (`/hr/employees/[id]`, `/tax/declarations/[fy]`) with sticky action footer & URL-persisted tabs (deep-linkable & reload-safe!) |

---

## 3. Adaptive Data Views (`<AdaptiveDataView />`)

HRMS platforms are table-heavy (Employee Master, Monthly Attendance, Payroll Register, Income Tax Declarations, Applicant Pipeline). Every list screen uses a single shared `<AdaptiveDataView />` component built on **TanStack Table v8 + TanStack Virtual**:

- **Desktop (`>= 768px`)**:
  - High-density virtualized table supporting 10,000+ rows at 60fps.
  - Sticky left identity column (Avatar + Name + Employee Code) + sticky right Actions column.
  - Faceted filter chips, saved filter presets, URL query-param state sync (`?status=finalized&dept=...`), column visibility toggle, and contextual floating bulk-action bar (e.g., "Finalize 42 Selected", "Email Payslips", "Export Excel").
- **Mobile (`< 768px`)**:
  - **Automatically renders stacked Summary Cards** (zero awkward horizontal table scrolling!).
  - Each card displays: Top row (Identity/Title + Status Pill), Middle row (2–3 key tabular metrics, e.g., Payable Days / Net Pay / Tax Due), Bottom row (Primary action button + overflow menu).
  - Filters collapse into a single **"Filters (N)"** trigger opening a clean mobile bottom sheet with clear/apply controls.
  - Touch targets strictly **`>= 44×44px`** (WCAG 2.2 Target Size compliance).

---

## 4. Signature Module UX Improvements

1. **Mobile-First Employee Home & Quick Actions (`/dashboard`)**:
   - Instant above-the-fold **Live Shift & Punch Card** (single-tap Clock-In / Clock-Out showing shift timer, geofence status pill, and offline sync indicator).
   - 4 crisp KPI cards (Attendance This Month, Leave Balance, Latest Net Pay with eye-toggle privacy blur, Pending Approvals/Letters).
   - **Post-Login Governance Gates**: Pending mandatory Letter Acknowledgements render a clean blocking drawer (with PDF preview + mandatory signature upload flow for `signature_required` letters), a **15-minute idle timeout countdown modal** protects shared store kiosks, and Web Push notification opt-in follows Safari's user-gesture requirement cleanly.
2. **PWA Geofence + Face Verification Punch Flow (`/attendance/punch`)**:
   - Step 1: GPS acquisition with visual accuracy ring (rejects mock/stale coordinates > 100m accuracy with clear guidance).
   - Step 2: Live front-camera frame with lightweight client-side **MediaPipe Face Liveness** (lazy-loaded on demand—never in the main bundle!) + instant upload/match feedback.
   - Step 3: **Offline Resilience**: If store Wi-Fi/cellular drops, stores signed encrypted punch + GPS + selfie in IndexedDB, registers Background Sync, displays amber "Queued Offline — Syncing Automatically" badge, and reconciles when online.
3. **Interactive Payroll & Income Tax Studio**:
   - **Self Payslip Drawer**: Visual donut/bar breakdown (Earnings vs Deductions vs Take-Home), privacy eye-toggle (`₹ ***,***` masked by default when opening in public!), 1-tap PDF download, and month-over-month comparison.
   - **Interactive Tax Regime Comparator (`/tax/compare`)**: Live side-by-side cards comparing **Old Regime vs New Regime u/s 115BAC** with real-time sliders/inputs, green "Recommended — Saves ₹42,600/yr" badge, and guided section-by-section proof upload wizard with instant HR review status chips (`Verified`, `Action Needed` with inline remarks).
4. **Org Chart & Presence Heat Map**:
   - Desktop: Interactive `@xyflow/react` zoom/pan org tree + color-coded Store/Cluster/Region Heat Map grid.
   - Mobile: Accessible collapsible hierarchy list (search + jump to department/manager) and swipeable region heat map cards—**making Org Chart 100% usable on mobile** (no longer hidden via `MOBILE_HIDDEN_PATHS`).
5. **Public Careers Portal (`/careers`, `/careers/[id]`)**:
   - Pure SSR Next.js marketing-grade UI: fast instant search, location/department pills, mobile sticky "Apply Now" bar, resume dropzone with AI pre-fill, and **100 Lighthouse SEO** with `schema.org/JobPosting` JSON-LD.

---

## 5. PWA & Core Web Vitals 95+ Performance Engineering Budget

### 5.1 PWA Architecture (`Serwist` / Next.js App Router)

- **Web App Manifest (`/manifest.webmanifest`)**: Standalone display mode, maskable icons (`192px`, `512px`), theme color, app shortcuts ("Clock In/Out", "Apply Leave", "My Payslip").
- **Caching Policy (Strict Security Awareness!)**:
  - **Cache-First**: Static `/_next/static/*` hashed JS/CSS/fonts/icons.
  - **Network-Only (NEVER Cache in SW!)**: All `/api/v1/payroll/*`, `/api/v1/tax/*`, `/api/v1/hr/employees/*/pii/*`, and `/api/v1/auth/*` responses carry `Cache-Control: no-store, private` so sensitive financial/PII data is **never written to browser disk caches** on shared store terminals!
  - **Stale-While-Revalidate**: Public `/careers` assets and non-sensitive static master dropdowns (cleared immediately on logout).

### 5.2 Hard Performance Budgets (Enforced in CI)

| Metric / Asset | Hard CI Budget | Engineering Technique |
|---|---|---|
| **Initial Route JS (gzipped)** | `<= 180 KB` | React Server Components (RSC) by default; `'use client'` pushed strictly to leaf interactive islands; zero MUI / React Native Web / Monaco / Moment |
| **Heavy Widget Isolation** | `0 KB` on initial load | Dynamic `next/dynamic({ ssr: false })` for `@mediapipe/tasks-vision` (Punch page only), `@xyflow/react` (Org Chart only), `recharts` (Dashboards only), `pdfjs-dist` (Document Viewer only) |
| **LCP (Mobile 4G Slow)** | `<= 1.8 s` | SSR streaming with React `<Suspense>`, `next/image` AVIF/WebP + priority hints, preconnected fonts |
| **INP (Interaction to Next Paint)** | `<= 120 ms` | TanStack Virtual for large tables, debounced server search, Web Worker for client CSV preview parsing |
| **CLS (Cumulative Layout Shift)** | `<= 0.05` | Dimension-matched `<Skeleton />` loaders + reserved heights on all charts, avatars, and cards |
| **Lighthouse Score (Mobile & Desktop)** | **`>= 95` all 4 categories** | Verified automatically via Lighthouse CI on every PR |
