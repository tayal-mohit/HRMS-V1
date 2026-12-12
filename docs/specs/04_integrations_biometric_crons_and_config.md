# 04 — Pluggable Integrations, Biometric Sync, Face/Geofence PWA, Crons & Configuration Spec

> [!IMPORTANT]
> **SaaS Adapter Principle:** Every external integration sits behind a clean TypeScript port interface with **per-tenant encrypted credentials** stored in `organizations.integration_credentials_enc` (KMS envelope AES-256-GCM). Onboarding a new customer NEVER requires editing platform `.env` files or redeploying containers.

---

## 1. Pluggable Biometric Attendance Connector (`M2`)

Designed around a clean `BiometricConnector` interface so customers can connect **external MSSQL vendor databases** (default adapter), **REST push webhooks** (ZKTeco/eSSL/Matrix), or **CSV/SFTP drops** without touching attendance calculation logic.

### 1.1 Default Adapter: Read-Only MSSQL Biometric Sync (`biometric-sync` BullMQ Queue)
- **Strict Read-Only Guard**: Parameterized `SELECT` queries only (connection pool `max: 10`, `connectionTimeout: 60s`, `requestTimeout: 60s`, `encrypt: true` default with optional `trustServerCertificate` override).
- **Standard Vendor Table Contract** (configurable table/column mapping per tenant; default `[dbo].[attlog]`):
  - `punchesByDate`:
    ```sql
    SELECT * FROM [dbo].[attlog]
    WHERE [date] = CAST(@PunchDate AS date)
    ORDER BY employeecode, logdatetime
    ```
  - `punchesByRange` *(High-watermark cron poller)*:
    ```sql
    SELECT * FROM [dbo].[attlog]
    WHERE logdatetime >= @From AND logdatetime < @To
    ORDER BY employeecode, logdatetime
    ```
    > **Performance Note:** Vendor `attlog` tables often lack a leading index on `logdatetime` (~550–900ms scan at 8M rows). Keep polling interval `>= 15 mins` (configurable, never `< 5 mins`) with chunked multi-day backfills (`chunk_days: 7`, `max_range_days: 31`).
  - `latestEmployeeMultiPunches`: Paginated (`OFFSET / FETCH NEXT`, max `1000` rows/page) for HR punch inspection.
- **Card-to-Employee Resolution & Deduplication**:
  - Normalize `employeecode` → match against `employee_card_history` where `punch_date <@ effective_range` (ensuring reassigned biometric cards never corrupt historical employee attendance!).
  - Deduplicate every punch via deterministic `idempotency_key = sha256(org_id | employee_id | punched_at_iso | source)`.
  - Enqueue daily attendance recompute ONLY for employees/dates that received new punches (avoiding redundant monthly recomputes).
- **SQL Password Expiry Alerting**:
  - Detect MSSQL `ELOGIN` errors matching `/password.*expired/i`.
  - Dispatch cooldown-throttled (`default 60 mins`) alert email to `organization.notification_config.sql_alert_emails` so IT rotates vendor DB credentials before morning attendance breaks.

### 1.2 Webhook Push Adapter (Future-Proof Native Device Support)
- `POST /api/v1/integrations/biometric/:tenantSlug/webhook` (HMAC-SHA256 signed per-tenant secret) accepting `{ cardNo, punchedAt, deviceId, direction? }[]`, feeding the exact same `raw_punch_events` + idempotency pipeline.

---

## 2. Mobile-First PWA Geofence & MediaPipe Face Verification (`M2`)

### 2.1 Self-Hosted ML Assets (Zero External CDN Runtime Failure)
Bundle open-source MediaPipe runtime & models under `apps/web/public/` (lazy-loaded strictly on `/attendance/punch` via `next/dynamic({ ssr: false })` — `0 KB` on initial bundle!):
- `public/mediapipe/wasm/`: `vision_wasm_internal.{js,wasm}` & `vision_wasm_nosimd_internal.{js,wasm}`
- `public/models/`: `blaze_face_short_range.tflite`, `face_landmarker.task`

### 2.2 Server-Backed Anti-Spoof Liveness & Punch Flow
1. **Challenge Issuance (`POST /api/v1/attendance/liveness-challenge`)**:
   - Server generates a cryptographically signed ephemeral challenge token (stored in Redis, TTL = `organization.policy_settings.liveness_ttl_ms`, default `120s`) containing a randomized subset of actions from `['LOOK_STRAIGHT', 'TURN_LEFT', 'TURN_RIGHT', 'BLINK']`.
2. **Client-Side Active Liveness Engine (`ActiveLivenessEngine`)**:
   - Calibrates user's neutral `baselineYaw` (clamped `± maxBaselineYawDeg`).
   - Enforces single-face presence (fails if `multiFaceFrames` exceeds threshold).
   - Runs 4-phase blink state machine (`AWAIT_OPEN → AWAIT_CLOSE → CLOSED → REOPENING`) and head-yaw thresholds for each challenge step.
   - Captures crisp front-camera frame + extracts normalized face embedding vector.
3. **Geolocation Validation**:
   - Calls Browser Geolocation API (`enableHighAccuracy: true`); rejects stale timestamps or `accuracy_meters > tenant_max_accuracy` (default `100m`).
   - Computes Haversine distance against employee's assigned `geo_fences` (radius or GeoJSON polygon).
   - Reverse-geocodes coordinates via tenant's configured Geo Adapter (Redis-cached by rounded 4-decimal lat/lng!).
4. **Server Verification (`POST /api/v1/attendance/punch`)**:
   - Consumes single-use liveness token from Redis (replay-proof!).
   - Decrypts `employee_pii_vault.face_embedding_enc` server-side, computes cosine similarity against submitted embedding, and compares against `organization.policy_settings.face_match_threshold` (default `0.60`).
   - If `geotagging_mode === 'geofence_only'` and outside radius → rejects (or flags `requires_approval = true` for Geofence Exception workflow if `geo_fence.require_approval = true`).
   - **Offline PWA Queue**: If offline, encrypts punch payload (client monotonic timestamp + GPS + selfie blob + `idempotency_key`) in IndexedDB, registers Background Sync, and marks `sync_status = 'pending_sync_verification'` if server receipt skew `> 5 mins`.

---

## 3. Pluggable External Service Adapters

| Adapter Interface | Supported Providers | Per-Tenant Config & Security Rules |
|---|---|---|
| **`EmailProvider`** | SendGrid API, Standard SMTP (`nodemailer`), AWS SES | Tenant sets `from_name`, `from_email`, provider credentials. Global non-prod **`EMAIL_SANDBOX_MODE`** intercepts all outbound mail to configured test inbox (never leaks to real employees!). |
| **`SmsProvider`** | MSG91, Teleogix SMS, Twilio | Used for OTP login & critical HR alerts; DLT Template IDs stored in `message_templates.external_template_id`. |
| **`StorageProvider`** | AWS S3, MinIO, Linode Object Storage, Cloudflare R2 (all via `@aws-sdk/client-s3`) | Private buckets only; 5-min presigned PUT/GET URLs; async ClamAV scan (`pending → clean | infected`); Sharp thumbnail variants; orphan cleanup job. |
| **`GeoAddressProvider`** | Google Places API, Geoapify (reverse geocoding), Postal PIN lookup (Zipcodebase / India Post) | Redis-cached 24h TTL (`geo:pin:{code}`, `geo:rev:{lat4},{lng4}`) to minimize API billing. |
| **`BgvKycProvider`** *(M1 Off-Roll & M5)* | **SpringVerify** (default adapter) + Manual / Custom webhook | Supports Aadhaar (DigiLocker DD-MM-YYYY date parsing), PAN (`name_match`, `dob_match`), Bank account verification, and Full BGV package (education buckets `10/12/UNDERGRAD/POSTGRAD/PHD/OTHER`, employment proof auto-classification). Webhook verified via HMAC-SHA256 / per-tenant secret header. |
| **`AssessmentProvider`** *(M5)* | **Xobin API v2** (`https://app.xobin.com/api/v2`) + Custom | Auto-registers `start`, `submission`, and company `updates` webhooks; HMAC rawBody signature check; `pickBestReport` tracks highest completed score up to `max_attempts`; invite gated to active ATS stages (`resume_shortlisted`, `interview_scheduled`, `schedule_pending`). |
| **`VideoMeetingProvider`** *(M5)* | **Google Meet OAuth 2.0** (extensible to MS Teams / Zoom) | Per-org encrypted OAuth `refresh_token`, calendar email, and connection health check (`validate`). Auto-attaches Meet link + Calendar invite on interview schedule/reschedule. |
| **`AiLlmProvider`** *(M5)* | OpenAI, Google Gemini, Anthropic Claude | Unified retry + exponential backoff gateway with per-tenant monthly token quota & `ai_usage_logs` metering. Powers: JD Generator, Resume PDF/DOCX Parser, and JD-vs-Resume ATS Match Scoring. |
| **`PushRealtimeProvider`** *(M0)* | Web Push (VAPID) + SSE/WebSocket via Redis Pub/Sub | Service Worker (`sw.js`) defaults notification deep-links to `/dashboard` (not legacy `/chat`). Realtime streams authenticate via `__Host-access_token` cookie or 30s single-use Redis ticket (zero JWTs in URL query strings!). |

---

## 4. Complete Scheduled Jobs Catalog (BullMQ Repeatable Jobs)

All schedules execute in the **tenant's `default_timezone`** (default `Asia/Kolkata`) using distributed Redis locks so multi-pod deployments never double-fire a cron.

### 4.1 M0 — Core Platform Jobs
| Job Key | Default Schedule | Behavior |
|---|---|---|
| `core.holiday-calendar-assign` | Daily `00:15` | Auto-maps newly effective site holiday calendars to matching active employees |
| `core.celebration-notifications` | Daily `06:00` | Dispatches tenant-enabled Birthday & Work Anniversary notifications |
| `core.custom-message-templates` | Every 15 mins | Evaluates tenant-configured recurring `message_templates` (`cron_schedule`) |
| `core.audit-chain-verify` | Nightly `03:00` | Verifies SHA-256 hash chain integrity across `security_audit_logs` partitions |
| `core.orphan-file-cleanup` | Weekly Sun `04:00` | Deletes unattached `stored_files` older than 72h & quarantines infected scans |

### 4.2 M1 — Employee Lifecycle Jobs
| Job Key | Default Schedule | Behavior |
|---|---|---|
| `hr.transfer-apply` | Daily `00:05` | Applies approved transfers starting today (updates location/dept/designation/manager + rebuilds `org_path` subtree) |
| `hr.replacement-apply` | Daily `00:10` | Applies scheduled `employee_replacements` & transfers reportees + rebuilds `org_path` |
| `hr.transfer-deputation-revert` | Daily `00:20` | Reverts expired deputations (`to_date < today`) back to base location/manager unless superseded |
| `hr.auto-promotion-evaluate` | Daily `01:00` | Evaluates self-contained `promotion_rules` inside active cycles (zero PMS/Academy dependency!) |
| `hr.relieving-day-notify` | Daily `01:00` | Triggers relieving-day checklist & HR/IT deactivation reminders for employees reaching LWD |
| `hr.pip-reminders` | Daily `01:00` | Sends upcoming PIP milestone & closure reminders to manager, employee, and HR |
| `hr.clearance-auto-start` | Daily `06:00` | Auto-initiates multi-department Clearance (No-Dues) `N` days prior to approved LWD |
| `hr.confirmation-reminders` | Daily `08:30` | Sends 1st and 2nd Probation / Internship confirmation reminders per `probation_masters` / `internship_masters` |
| `hr.resignation-manager-reminder` | Daily `09:00` | Escalates unactioned resignations to HR after `policy_settings.resignation_escalation_days` |
| `hr.letter-ack-reminder` | Daily `09:00` | Reminds employees with pending mandatory Letter Acknowledgements after configured interval |
| `hr.exit-interview-reminder` | Daily `09:00` | Reminds departing employees / HR to complete exit feedback campaign |
| `hr.absconding-escalate` | Daily `23:30` | Escalates open `absconding_cases` across tenant milestones (Day 7 / 10 / 16 — **never auto-terminates without HR approval!**) |
| `hr.absconding-letter-issue` | Daily `23:45` | Auto-generates & dispatches Absconding Notice Letter at Day 14 threshold |

### 4.3 M2 — Attendance & Leave Jobs
| Job Key | Default Schedule | Behavior |
|---|---|---|
| `attendance.biometric-sql-sync` | Every 15–60 mins | Pulls new punches from configured tenant Biometric Connectors & enqueues affected daily recomputes |
| `attendance.sync-job-processor` | Every 10 mins | Advances manual chunked historical sync jobs (`attendance_sync_jobs`) & detects stale locks |
| `attendance.recompute-job-processor` | Every 10 mins | Advances manual chunked recompute jobs (`attendance_recompute_jobs`, respecting sandwich buffer) |
| `attendance.pending-requests-reminder` | Daily `06:00` | Reminds managers of pending Leave/EWD/On-Duty/WFH/Regularisation approvals |
| `attendance.leave-expiry-reminder` | Daily `06:00` | Alerts employees before Comp-Off or periodic leave lapse; runs lapse/carry-forward/accrual on period boundaries |
| `attendance.regularisation-reminder` | Daily `07:30` | Alerts employees with unregularised missing-punch / absent days within lookback window |
| `attendance.roster-reminder` | Fri–Tue `10:00` | Reminds Store/Line Managers & HR to publish upcoming week's shift roster |
| `attendance.missing-punch-in-alert` | Daily `10:30` | Alerts employees missing clock-in after shift start buffer |
| `attendance.missing-punch-out-alert` | Daily `19:00` | Alerts employees missing clock-out after shift end |
| `attendance.daily-rollup` | Daily `21:30` | Computes daily attendance statuses for all active/on-notice employees without punches or pending rollup |
| `attendance.absconding-detect` | Daily `22:30` | Detects `N` consecutive uninformed absences (default 5 days) and opens `M1` `absconding_cases` |
| `attendance.full-day-hours-alert` | Daily `23:00` | Sends daily summary alerts for employees who fell short of full-day shift hours |

### 4.4 M5 — Recruitment Jobs
| Job Key | Default Schedule | Behavior |
|---|---|---|
| `recruitment.bulk-resume-parse` | Every 5 mins | Processes queued `bulk_applicant_resumes` via AI Resume Parser & duplicate detector |
| `recruitment.prejoining-pending-reminder` | Daily `06:00` | Reminds candidates with incomplete pre-joining forms/documents |
| `recruitment.prejoining-issue-reminder` | Daily `06:00` | Reminds candidates to re-upload documents flagged `issue_raised` by HR |
| `recruitment.candidate-joining-reminder` | Daily `09:00` | Sends T-7 / T-3 / T-1 joining day countdown reminders to candidate, manager, and location HR |
| `recruitment.stale-seat-hold-release` | Daily `02:00` | Releases held `budgeted_seats` exceeding `seat_stale_hold_days` without conversion |

---

## 5. Clean Configuration Split: Platform `.env` vs Per-Tenant Database Settings

To operate as a true multi-tenant SaaS, **only infrastructure secrets belong in `.env`**; all business policies live in PostgreSQL (`organizations` / `organization_settings`):

| Layer | Variables / Settings |
|---|---|
| **Platform Infra `.env` (Global)** | `NODE_ENV`, `PORT`, `APP_BASE_URL`, `WEB_BASE_URL`, `DATABASE_URL` (app non-superuser role), `DATABASE_MIGRATION_URL`, `REDIS_URL`, `KMS_MASTER_KEY_ARN` (or envelope key), `PII_HMAC_PEPPER`, `JWT_ED25519_PRIVATE_KEY`, `JWT_ED25519_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `CLAMAV_HOST`, `EMAIL_SANDBOX_MODE`, `EMAIL_SANDBOX_TO`, `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT` |
| **Per-Tenant DB Config (`organizations`)** | Branding (`logo`, `brand_theme`, `hierarchy_labels`), `base_currency`, `default_timezone`, `payroll_cycle_start_day/end_day`, `feature_flags`, `policy_settings` (`idle_timeout_mins`, `face_match_threshold`, `liveness_ttl_ms`, `salary_decimal_places`, `default_notice_period_days`, `absconding_milestones`, `resignation_escalation_days`, `acknowledgement_reminder_days`, `reapply_restriction_months`, `seat_stale_hold_days`), `notification_config` (sender identity & HR escalation lists), and encrypted `integration_credentials_enc` (SMTP/SendGrid, SMS, Geoapify/Google Places, Biometric MSSQL, SpringVerify, Xobin, Google Meet OAuth, AI LLM keys) |
