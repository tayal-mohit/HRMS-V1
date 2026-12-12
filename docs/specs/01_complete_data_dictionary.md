# 01 — Complete PostgreSQL 16 Data Dictionary (Modules M0–M5)

> [!IMPORTANT]
> **Single Source of Truth for Database Implementation:** This specification defines the **complete, normalized, multi-tenant PostgreSQL 16 schema** for all 6 locked domains (`M0` Core Platform, `M1` Employee Lifecycle, `M2` Attendance & Leave, `M3` Payroll & Reimbursements, `M4` Income Tax, and `M5` Recruitment & Onboarding). Every legacy typo, duplicated collection (`alsoUpdateIn`), and client-specific column has been cleaned up and standardized for a generic B2B SaaS HRMS.

---

## 0. Global PostgreSQL Conventions (Apply to Every Table)

| Standard | Specification |
|---|---|
| **Primary Keys** | `id UUID PRIMARY KEY DEFAULT uuidv7()` (time-ordered, non-enumerable) |
| **Tenant Column** | `organization_id UUID NOT NULL REFERENCES organizations(id)` — leading column on all composite indexes & `FORCE ROW LEVEL SECURITY` policies |
| **Audit Columns** | `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `created_by UUID REFERENCES users(id)`, `updated_by UUID REFERENCES users(id)`, `deleted_at TIMESTAMPTZ` (soft delete only; partial unique indexes use `WHERE deleted_at IS NULL`) |
| **Financial & Rate Precision** | `NUMERIC(14, 2)` for currency amounts, `NUMERIC(6, 2)` for day counts / percentages, `NUMERIC(10, 6)` for FX rates & GPS coordinates — **never** `FLOAT`/`DOUBLE` |
| **Temporal Non-Overlap** | `effective_range DATERANGE NOT NULL` with `EXCLUDE USING gist (organization_id WITH =, employee_id WITH =, effective_range WITH &&) WHERE (deleted_at IS NULL)` |
| **Hierarchy Path** | `employees.org_path LTREE` with GiST index (`USING gist (org_path)`) for O(1) subtree queries & RLS |
| **PII Encryption** | Sensitive government IDs, bank accounts, and face embeddings live exclusively in `employee_pii_vault` (`BYTEA` AES-256-GCM + `VARCHAR(64)` HMAC-SHA256 blind index for exact-match deduplication) |

---

## 1. MODULE 0 — Core Platform, Multi-Tenant White-Label Masters & Zero-Trust RBAC

### 1.1 Tenant Organization & Configuration

#### `organizations`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK |
| `code` | `VARCHAR(32)` | `UNIQUE NOT NULL` (used in sequence prefixes) |
| `name`, `legal_name` | `VARCHAR(200)` | `NOT NULL` |
| `domains` | `TEXT[]` | Allowed SSO / email domains |
| `status` | `ENUM('active','suspended','trial','archived')` | Default `'active'` |
| `base_currency` | `CHAR(3)` | Default `'INR'` |
| `default_timezone` | `VARCHAR(64)` | Default `'Asia/Kolkata'` |
| `payroll_cycle_start_day`, `payroll_cycle_end_day` | `SMALLINT` | Default `1` / `31` (supports 26–25 cycles etc.) |
| `employee_code_prefix` | `VARCHAR(16)` | Default org code; plus `employee_code_prefix_overrides JSONB` (per employment type/dept) |
| `registered_office`, `branch_address`, `telephone`, `web_address`, `support_email` | `TEXT` | Used on payslips, Form 16 & letters |
| `cin`, `pan`, `tan`, `pf_code`, `esi_code` | `VARCHAR(64)` | Statutory employer identifiers |
| `gst_registrations` | `JSONB` | `[{ state_code, gstin, address }]` |
| `authorized_signatories` | `JSONB` | `[{ name, designation, employee_id, signature_file_id, scope }]` |
| `logo_file_id`, `letter_header_file_id`, `letter_footer_file_id` | `UUID` | FK → `stored_files(id)` |
| `brand_theme` | `JSONB` | `{ primary_hex, accent_hex, dark_mode_default, favicon_file_id }` |
| `hierarchy_labels` | `JSONB` | Default `{ region: "Region", area: "Area", cluster: "Cluster", location: "Location" }` |
| `feature_flags` | `JSONB` | `{ biometric_sync, face_punch, reimbursements, income_tax, recruitment, offroll, ai_ats, bgv, xobin, google_meet }` |
| `policy_settings` | `JSONB` | `{ idle_timeout_mins: 15, salary_approval_required: true, applicant_signature_required: true, salary_decimal_places: 2, face_match_threshold: 0.6, liveness_ttl_ms: 120000, default_notice_period_days: 30, reapply_restriction_months: 6, email_verification_mode: "optional", allow_self_registration: false }` |
| `notification_config` | `JSONB` | `{ from_name, from_email, hr_escalation_emails[], resignation_escalation_emails[], transfer_alert_emails[], offroll_approval_emails[], roster_reminder_emails[], sql_alert_emails[] }` |
| `integration_credentials_enc` | `BYTEA` | KMS-encrypted JSON (SMTP/SendGrid, SMS, Google Meet OAuth, Biometric MSSQL, SpringVerify, Xobin, AI keys) |

#### `tenant_sequences`
- `organization_id`, `sequence_key` (`employee_code`, `card_no`, `requisition`, `payment_no`, `reimb_plan`, `letter_ref`), `prefix`, `current_value BIGINT`, `padding SMALLINT`, `reset_policy ENUM('never','yearly','fy')`. Unique `(organization_id, sequence_key, prefix)`.

### 1.2 Auth, Sessions & 9-Tier Zero-Trust RBAC/ABAC

#### `users`
- `id`, `organization_id`, `email VARCHAR(255) UNIQUE`, `mobile_number VARCHAR(20)`, `password_hash TEXT` (Argon2id), `password_history_hashes TEXT[]` (last 5), `full_name`, `avatar_file_id`, `status ENUM('active','inactive','locked','pending_verification')`, `email_verified BOOLEAN`, `mfa_enabled BOOLEAN`, `mfa_secret_enc BYTEA`, `must_change_password BOOLEAN`, `failed_login_attempts SMALLINT`, `login_locked_until TIMESTAMPTZ`, `perm_version INT NOT NULL DEFAULT 1`, `token_version UUID`, `last_login_at TIMESTAMPTZ`, `login_provider ENUM('password','otp','google','sso')`, `employee_id UUID`, `contractor_id UUID`, `applicant_id UUID`, `is_platform_super_admin BOOLEAN DEFAULT false`.

#### `auth_sessions`
- `id`, `user_id`, `organization_id`, `family_id UUID NOT NULL`, `refresh_token_hash VARCHAR(128) UNIQUE`, `device_fingerprint`, `ip_address INET`, `user_agent TEXT`, `is_revoked BOOLEAN`, `revoked_reason`, `expires_at TIMESTAMPTZ`, `last_used_at TIMESTAMPTZ`.

#### `roles`
- `id`, `organization_id`, `code VARCHAR(64)`, `name VARCHAR(120)`, `description`, `rank_level SMALLINT NOT NULL CHECK (rank_level BETWEEN 0 AND 8)` (`0=Candidate/Offroll`, `1=Employee`, `2=Store/Shift Mgr`, `3=Line Mgr`, `4=Area/Cluster/Regional Mgr`, `5=HR Exec/Recruiter`, `6=Payroll/Tax Specialist`, `7=HR/Finance Head/Org Admin`, `8=Platform Super Admin`), `can_view_confidential_comp BOOLEAN DEFAULT false`, `is_system BOOLEAN`, `is_default BOOLEAN`, `status ENUM('active','inactive')`.

#### `permissions`, `role_permissions`, `user_roles`, `user_geo_scopes`
- `permissions`: `id`, `code VARCHAR(100) UNIQUE` (e.g., `payroll.runs:finalize`, `pii.govt_id:unmask`, `self.payslip:read`), `module`, `resource`, `action ENUM('read','create','update','delete','approve','export','unmask','manage')`, `min_rank SMALLINT`.
- `role_permissions`: `(role_id, permission_id)` PK.
- `user_roles`: `(user_id, role_id, organization_id)` PK.
- `user_geo_scopes`: `id`, `organization_id`, `user_id`, `scope_type ENUM('SELF','SUBTREE','LOCATION','CLUSTER','AREA','REGION','DEPARTMENT','ORG')`, `scope_entity_id UUID`.

### 1.3 Normalized Geography & Org Hierarchy Masters

| Table | Key Columns |
|---|---|
| `states` | `id`, `country_code CHAR(2) DEFAULT 'IN'`, `code VARCHAR(16)`, `name`, `is_union_territory BOOLEAN` |
| `city_categories` | `id`, `organization_id`, `name` (e.g. `Metro`, `Tier-1`, `Tier-2`, `Tier-3`, `Area-A/B/C`), `is_metro_hra BOOLEAN`, `status` |
| `cities` | `id`, `state_id`, `name`, `code`, `tier ENUM('1','2','3')`, `city_category_id` |
| `regions` | `id`, `organization_id`, `code`, `name`, `regional_manager_id`, `regional_hr_id`, `status` |
| `areas` | `id`, `organization_id`, `region_id`, `code`, `name`, `area_manager_id`, `fallback_approver_id`, `status` |
| `clusters` | `id`, `organization_id`, `region_id`, `area_id`, `code`, `name`, `cluster_manager_id`, `cluster_asst_manager_id`, `fallback_approver_id`, `status` |
| `locations` | `id`, `organization_id`, `region_id`, `area_id`, `cluster_id`, `code`, `short_code`, `name`, `location_type ENUM('headquarters','branch','store','warehouse','site','remote')`, `city_category_id`, `state_id`, `city`, `address`, `postal_code`, `opening_date`, `pf_applicable BOOLEAN`, `esic_applicable BOOLEAN`, `lwf_applicable BOOLEAN`, `ptax_applicable BOOLEAN`, `hiring_access_designation_ids UUID[]`, `hiring_notification_emails TEXT[]`, `location_email`, `hierarchy_history JSONB`, `status` |
| `geo_fences` | `id`, `organization_id`, `location_id`, `name`, `latitude NUMERIC(10,6)`, `longitude NUMERIC(10,6)`, `radius_meters INT`, `polygon_geojson JSONB`, `require_approval BOOLEAN`, `status` |
| `departments` | `id`, `organization_id`, `code`, `name`, `department_type` (matches `location_type`), `cost_centre_code`, `dept_head_ids UUID[]`, `status` |
| `sub_departments` | `id`, `organization_id`, `department_id`, `code`, `name`, `status` |
| `department_function_heads` | `id`, `organization_id`, `department_id`, `location_id`, `function_head_ids UUID[]`, `benchmark NUMERIC(10,2)`, `status` — Unique `(organization_id, department_id, location_id)` |
| `bands` | `id`, `organization_id`, `code`, `name`, `level SMALLINT`, `description`, `status` |
| `grades` | `id`, `organization_id`, `code`, `name`, `band_id`, `min_sensitivity_rank SMALLINT DEFAULT 1`, `is_confidential_comp_default BOOLEAN DEFAULT false`, `status` |
| `designation_categories` | `id`, `organization_id`, `code`, `name`, `description`, `status` |
| `designations` | `id`, `organization_id`, `code`, `name`, `department_id`, `department_type`, `band_id`, `designation_category_id`, `reports_to_designation_id`, `skill_ids UUID[]`, `key_responsibilities TEXT`, `offer_letter_approver_ids UUID[]`, `approval_levels JSONB` (levels 1–6), `recruiting_authority_designation_ids UUID[]`, `recruiting_authority_employee_ids UUID[]`, `requisition_authority_designation_ids UUID[]`, `requisition_authority_employee_ids UUID[]`, `enable_assessment BOOLEAN`, `assessment_external_id TEXT`, `min_assessment_pass_pct NUMERIC(5,2)`, `enable_observation_ppt BOOLEAN`, `requires_bgv BOOLEAN`, `special_bgv_check BOOLEAN`, `backdated_joining_limit_days SMALLINT`, `status` |
| `skills`, `languages` | `id`, `organization_id`, `code`, `name`, `category` (`skills` only), `status` |
| `employee_meta_fields` | `id`, `organization_id`, `field_key`, `label`, `field_type ENUM('text','number','date','select','checkbox','textarea','file')`, `options JSONB`, `section ENUM('personal','employment','statutory','other')`, `is_required BOOLEAN`, `show_in_salary_register BOOLEAN`, `department_ids UUID[]`, `designation_ids UUID[]`, `status` |

### 1.4 Cross-Cutting Platform & Governance Tables

| Table | Key Columns |
|---|---|
| `financial_years` | `id`, `organization_id`, `code VARCHAR(16)` (e.g. `2026-27`), `name`, `start_date DATE`, `end_date DATE`, `is_current BOOLEAN` |
| `freeze_windows` | `id`, `organization_id`, `categories TEXT[]` (`attendance`, `payroll`, `reimbursement`, `income_tax`), `scope ENUM('organization','location','department','designation','employee')`, `target_ids UUID[]`, `from_date`, `to_date`, `effective_date`, `is_active BOOLEAN`, `override_reason TEXT` |
| `approval_workflows` | `id`, `organization_id`, `entity_type`, `name`, `conditions JSONB`, `steps JSONB` (`[{ level, approver_type, role_id, designation_id, employee_id, sla_hours, escalate_to }]`), `status` |
| `master_change_requests` | `id`, `organization_id`, `entity_type ENUM('location','department','designation')`, `action ENUM('create','update','deactivate')`, `target_id UUID`, `payload JSONB`, `reason`, `status ENUM('pending','approved','rejected')`, `reviewed_by`, `reviewed_at` |
| `letter_templates` | `id`, `organization_id`, `name`, `template_type ENUM('offer','dynamic_offer','appointment','confirmation','internship','promotion','transfer','relieving','warning','absconding','fnf','custom')`, `warning_category`, `warning_attendance_subtype`, `language_code`, `department_ids UUID[]`, `designation_ids UUID[]`, `ctc_operator ENUM('gt','gte','lt','lte','eq')`, `ctc_value NUMERIC(14,2)`, `body_html TEXT`, `is_default BOOLEAN`, `status` |
| `message_templates` | `id`, `organization_id`, `code`, `name`, `channel ENUM('email','sms','push','in_app')`, `event_key`, `subject`, `body_template TEXT`, `from_email`, `cc_emails TEXT[]`, `external_template_id`, `cron_schedule`, `target_filters JSONB`, `status` |
| `stored_files` | `id`, `organization_id`, `s3_key`, `original_name`, `mime_type`, `size_bytes BIGINT`, `sha256`, `scan_status ENUM('pending','clean','infected')`, `owner_user_id`, `entity_type`, `entity_id`, `is_public BOOLEAN DEFAULT false` |
| `background_jobs` | `id`, `organization_id`, `queue_name`, `job_type`, `bullmq_job_id`, `status ENUM('queued','processing','completed','partial','failed','cancelled')`, `total_items INT`, `processed_items INT`, `failed_items INT`, `error_samples JSONB`, `result_file_id UUID`, `requested_by UUID`, `started_at`, `completed_at` |
| `import_batches` & `import_batch_errors` | Staged 3-phase Excel import tracking (`entity_type`, `file_id`, `stage ENUM('uploaded','validated','committed','failed')`, `total_rows`, `valid_rows`, `error_rows`, `row_number`, `column_name`, `error_message`, `raw_row JSONB`) |
| `notifications` & `push_subscriptions` | In-app notifications (`user_id`, `title`, `body`, `action_url`, `is_read`, `read_at`) & Web Push VAPID subscriptions (`endpoint`, `p256dh`, `auth`) |
| `dashboard_configurations` | `organization_id`, `role_id`, `sections JSONB`, `is_active` |
| `custom_report_definitions` | `organization_id`, `module ENUM('hr','attendance','payroll','tax','recruitment')`, `name`, `primary_entity`, `selected_columns TEXT[]` (whitelisted), `filters JSONB`, `sort_by JSONB`, `group_by TEXT[]`, `record_mode` |
| `ai_usage_logs` | `organization_id`, `user_id`, `feature ENUM('generate_jd','parse_resume','ats_score')`, `provider`, `model`, `input_tokens`, `output_tokens`, `cost_usd NUMERIC(10,6)` |
| `security_audit_logs` | Partitioned monthly, append-only: `id`, `organization_id`, `actor_user_id`, `impersonated_user_id`, `action`, `resource_type`, `resource_id`, `http_status`, `ip_address`, `reason`, `diff_json JSONB`, `prev_row_hash`, `row_hash` (SHA-256 chain) |

---

## 2. MODULE 1 — Employee Lifecycle (`hremployee`)

### 2.1 Core Employee Master & Encrypted PII Vault

#### `employees` *(Canonical Single Source of Truth — Replaces Legacy 3+ Duplicated Copies)*
| Group | Columns |
|---|---|
| **Identity & Auth** | `id`, `organization_id`, `user_id UNIQUE`, `employee_code VARCHAR(40) UNIQUE`, `title`, `first_name`, `middle_name`, `last_name`, `full_name`, `gender ENUM('male','female','other','prefer_not_to_say')`, `dob DATE`, `birth_place`, `marital_status ENUM('single','married','divorced','widowed')`, `nationality`, `religion`, `blood_group`, `category` (social category), `physically_challenged BOOLEAN`, `disability_type`, `profile_photo_file_id`, `signature_file_id` |
| **Contact** | `work_email`, `personal_email`, `mobile_number`, `emergency_contact_name`, `emergency_contact_relation`, `emergency_contact_number` |
| **Addresses** | `current_address JSONB` & `permanent_address JSONB` (`{ line1, line2, post_office, police_station, tehsil, district, city, state, country, postal_code }`), `distance_from_office_km NUMERIC(6,2)` |
| **Org & Hierarchy** | `department_id`, `sub_department_id`, `designation_id`, `designation_effective_date DATE`, `grade_id`, `band_id`, `region_id`, `area_id`, `cluster_id`, `location_id`, `location_type`, `permanent_location_id`, `base_department_id`, `base_reporting_manager_id`, `reporting_manager_id UUID REFERENCES employees(id)`, `org_path LTREE NOT NULL`, `cost_centre_code`, `is_temporary_location_changed BOOLEAN`, `is_leadership BOOLEAN` |
| **Security & Rank** | `sensitivity_rank SMALLINT NOT NULL DEFAULT 1`, `is_confidential_comp BOOLEAN NOT NULL DEFAULT false` |
| **Employment Lifecycle** | `employment_type ENUM('full_time','part_time','probation','intern','consultant','contract')`, `workforce_type ENUM('onroll','offroll')`, `contractor_id UUID`, `skill_category`, `employee_status ENUM('draft','active','on_notice','absconded','inactive','terminated','exited')`, `joining_date DATE NOT NULL`, `planned_probation_end_date`, `probation_end_date`, `date_of_confirmation`, `planned_internship_end_date`, `internship_end_date`, `promotion_date`, `notice_period_days SMALLINT`, `total_prior_experience_months INT`, `highest_qualification` |
| **Attendance & Statutory Flags** | `current_card_no VARCHAR(64)`, `geotagging_mode ENUM('disabled','geofence_only','geotagging_anywhere')`, `is_fingerprint_registered BOOLEAN`, `is_bonus_applicable BOOLEAN`, `pf_opted BOOLEAN`, `pf_scheme`, `pf_joining_date`, `is_excess_epf_eligible BOOLEAN`, `is_excess_eps_eligible BOOLEAN`, `is_existing_eps_member BOOLEAN`, `is_esi_eligible BOOLEAN`, `payment_mode ENUM('bank_transfer','cheque','dd','cash')`, `account_type ENUM('savings','current','salary')` |
| **Off-Roll Workflow** | `offroll_approval_status ENUM('not_applicable','draft','submitted','pending_correction','approved','rejected')`, `offroll_rejection_reason` |
| **Exit & Alumni** | `applied_for_resignation BOOLEAN`, `resign_date`, `last_working_day`, `fixed_expected_relieving_date`, `relieving_date`, `relieving_date_history JSONB`, `exit_status_id`, `resignation_reason_id`, `desirable_exit_status ENUM('desirable','undesirable')`, `is_voluntary_exit BOOLEAN`, `is_manual_exit BOOLEAN`, `is_rehireable BOOLEAN DEFAULT true`, `is_alumni BOOLEAN`, `absconded_date`, `fnf_status ENUM('none','pending','generated','completed')` |
| **Recruitment Trace** | `source_candidate_id UUID`, `mapped_requisition_id UUID`, `is_relative_in_company BOOLEAN`, `relative_reference_code`, `bgv_status`, `bgv_completed_at`, `bgv_report_file_id`, `meta_values JSONB` (custom tenant attributes) |

#### `employee_pii_vault` *(1:1 Encrypted Vault — Strict FLAC & Audited Unmask)*
| Column | Type / Storage |
|---|---|
| `employee_id` | `UUID PK REFERENCES employees(id)` |
| `organization_id` | `UUID NOT NULL` |
| `aadhaar_enc BYTEA`, `aadhaar_hash VARCHAR(64)`, `aadhaar_last4 CHAR(4)`, `name_on_aadhaar`, `aadhaar_verified BOOLEAN`, `aadhaar_verified_at` | AES-256-GCM + HMAC blind index |
| `pan_enc BYTEA`, `pan_hash VARCHAR(64)`, `pan_masked VARCHAR(16)`, `pan_verified BOOLEAN`, `pan_name_match BOOLEAN`, `pan_dob_match BOOLEAN`, `pan_verified_at` | AES-256-GCM + HMAC blind index |
| `bank_account_enc BYTEA`, `bank_account_last4 CHAR(4)`, `bank_name`, `bank_branch`, `bank_ifsc`, `name_as_per_bank`, `iban_enc BYTEA`, `bank_verified BOOLEAN`, `bank_verified_at` | AES-256-GCM |
| `uan_number`, `pf_number`, `family_pf_number`, `esi_number`, `pran_number`, `passport_enc BYTEA`, `driving_license_enc BYTEA` | Statutory IDs |
| `face_embedding_enc BYTEA`, `face_model_id VARCHAR(64)`, `face_enrolled_at TIMESTAMPTZ`, `face_enrollment_source` | Never serialized to client DTOs |
| `encryption_key_version VARCHAR(32)` | Supports seamless KMS key rotation |

### 2.2 Employee Sub-Tables & Lifecycle Workflows

| Table | Key Columns & Constraints |
|---|---|
| `employee_family_nominees` | `employee_id`, `relation`, `full_name`, `dob`, `gender`, `is_late BOOLEAN`, `is_nominee BOOLEAN`, `nominee_share_pct NUMERIC(5,2)`, `is_dependent BOOLEAN`, `id_front_file_id`, `id_back_file_id` |
| `employee_qualifications` | `employee_id`, `degree`, `institution`, `board_university`, `passing_year`, `percentage_or_cgpa`, `certificate_file_id` |
| `employee_experiences` | `employee_id`, `company_name`, `designation`, `from_date`, `to_date`, `last_ctc`, `offer_letter_file_id`, `relieving_letter_file_id`, `payslip_file_id`, `referee_name`, `referee_email`, `referee_phone` |
| `employee_documents` | `employee_id`, `document_type` (`aadhaar_front`, `aadhaar_back`, `pan`, `passbook`, `cancelled_cheque`, `bank_statement`, `epf_form_11`, `epf_form_2`, `gratuity_form`, `consent_form`, `police_verification`, `letter`, `other`), `file_id`, `letter_issuance_id`, `acknowledgement_required BOOLEAN`, `signature_required BOOLEAN`, `acknowledged BOOLEAN`, `acknowledged_at`, `reminder_sent_at` |
| `employee_config_histories` | Effective-dated temporal configs with `DATERANGE` GiST non-overlap per `(employee_id, config_type)`: `config_type ENUM('shift','schedule','holiday_calendar','leave_policy','auto_attendance')`, `config_entity_id UUID`, `effective_range DATERANGE` |
| `contractors` | `organization_id`, `code`, `name`, `tin_number`, `license_number`, `license_validity_date`, `labour_license_no`, `clra_no`, `esic_no`, `agreement_start_date`, `agreement_end_date`, `address`, `contact_name`, `contact_phone`, `contact_email`, `assigned_location_ids UUID[]`, `user_id`, `status` |
| `employee_transfers` | `organization_id`, `employee_id`, `category ENUM('permanent','deputation')`, `from_location_id`, `to_location_id`, `from_department_id`, `to_department_id`, `from_designation_id`, `to_designation_id`, `new_reporting_manager_id`, `from_date`, `to_date` (null for permanent), `distance_km`, `allowance_amount NUMERIC(14,2)`, `reason`, `status ENUM('pending_approval','approved','started','rejected','completed','cancelled')`, `closure_type ENUM('scheduled','early','superseded')`, `superseded_by_id`, `promotion_request_id`, `transfer_letter_file_id`, `requested_by`, `approved_by`, `started_at`, `completed_at` |
| `employee_replacements` | `organization_id`, `employee_id`, `replacement_employee_id`, `effective_from`, `reportee_action ENUM('transfer_all','keep','custom')`, `affected_reportee_ids UUID[]`, `status ENUM('pending','applied','cancelled')`, `applied_at`, `history JSONB` |
| `employee_function_histories` | `organization_id`, `employee_id`, `from_function`, `to_function`, `effective_from`, `effective_to`, `reason`, `status ENUM('pending','approved','rejected')`, `approved_by`, `approved_at`, `rejection_reason` |
| `employee_confirmations` | `organization_id`, `employee_id`, `confirmation_type ENUM('probation','internship')`, `due_date`, `approval_status ENUM('pending','recommended','confirmed','extended','rejected')`, `confirmation_date`, `is_extended BOOLEAN`, `extended_by_days INT`, `extended_details JSONB`, `assessment_scores JSONB`, `computed_score NUMERIC(5,2)`, `rating NUMERIC(4,2)`, `manager_feedback`, `hr_remark`, `recommended_by`, `confirmed_by` |
| `promotion_masters` (`promotion_cycles`, `promotion_rules`, `promotion_reasons`, `promotion_assessments`) | Self-contained rules: `from_grade_id`, `to_grade_id`, `from_designation_id`, `to_designation_id`, `min_months_in_grade`, `min_assessment_score`, `require_no_active_pip BOOLEAN`, `min_attendance_pct NUMERIC(5,2)`, `trigger_action ENUM('create_request','auto_approve')` |
| `promotion_requests` | `organization_id`, `employee_id`, `promotion_cycle_id`, `source ENUM('manual','auto_rule')`, `current_designation_id`, `current_grade_id`, `target_designation_id`, `target_grade_id`, `recommended_grade_id`, `promotion_reason_id`, `justification`, `key_achievements`, `assessment_scores JSONB`, `preferred_effective_date`, `approved_effective_date`, `include_transfer BOOLEAN`, `transfer_id`, `status ENUM('draft','submitted','manager_approved','hr_approved','completed','rejected')`, `requested_by`, `approved_by`, `applied_at` |
| `pip_cases` & `pip_timeline_events` | `employee_id`, `start_date`, `end_date`, `reason`, `improvement_goals`, `milestones JSONB`, `status ENUM('active','extended','completed','terminated')`, `outcome ENUM('successful','extended','separated')`, `acknowledgement JSONB` + append-only `pip_timeline_events` (`event_type`, `actor_id`, `notes`, `attachment_file_id`, `created_at`) |
| `resignations` | `organization_id`, `employee_id`, `submitted_by`, `submitted_on_behalf BOOLEAN`, `reason_id`, `comments`, `submission_date`, `requested_relieving_date`, `notice_period_days`, `minimum_relieving_date`, `shortfall_days`, `last_working_day`, `status ENUM('submitted','manager_pending','manager_discussion','manager_approved','manager_rejected','hr_pending','hr_approved','hr_rejected','withdrawn')`, `manager_status`, `manager_reviewed_by`, `manager_comments`, `hr_status`, `hr_reviewed_by`, `hr_comments`, `leave_balance_snapshot JSONB`, `is_withdrawn BOOLEAN`, `withdrawn_reason`, `desirable_status`, `is_voluntary BOOLEAN` |
| `absconding_cases` | `organization_id`, `employee_id`, `absence_start_date`, `consecutive_absent_days INT`, `stage ENUM('detected','manager_escalated','hr_review','notice_1_sent','notice_2_sent','show_cause_sent','terminated','resolved_returned')`, `hr_decision ENUM('pending','continue_tracking','revoke','terminate')`, `hr_decision_by`, `hr_decision_remarks`, `last_working_day`, `absconding_letter_file_id`, `termination_letter_file_id`, `timeline JSONB` |
| `clearance_setups`, `employee_clearances`, `employee_clearance_reviews` | `employee_clearances`: `employee_id`, `resignation_id`, `status ENUM('in_progress','on_hold','completed','rejected')`, `reporting_manager_clearance JSONB`, `self_clearance JSONB`, `notice_period_resolution ENUM('full_served','waive_off','buy_out')`, `fnf_status ENUM('pending','generated','completed')`, `fnf_salary_components JSONB`, `fnf_recovery_amount NUMERIC(14,2)`, `fnf_recovery_remark`, `fnf_personal_email`, `fnf_doc_file_ids UUID[]`. `employee_clearance_reviews`: per department (`department_id`, `review_authority_id`, `status ENUM('pending','draft','cleared','cleared_with_recovery','rejected')`, `recovery_amount`, `answers JSONB`, `remark`) |
| `letter_issuances` & `letter_generation_logs` | `employee_id`, `letter_template_id`, `letter_type`, `warning_category`, `warning_attendance_subtype`, `template_data JSONB`, `acknowledgement_required BOOLEAN`, `signature_required BOOLEAN`, `status ENUM('requested','approved','rejected','generated','sent','acknowledged')`, `generated_file_id`, `requested_by`, `approved_by`, `sent_at` |
| `hr_policy_categories`, `hr_policies`, `org_documents`, `feedback_campaigns`, `employee_feedback_responses`, `entity_remarks` | Org policy library, statutory org documents, structured employee survey campaigns (`questions`, `responses`, `due_date`), and contextual entity remarks (`entity_type`, `entity_id`, `message`, `attachment_file_id`) |

---

## 3. MODULE 2 — Attendance & Leave Engine (`attendance`)

### 3.1 Attendance Masters (in `M0` / `M2`)

| Table | Key Columns |
|---|---|
| `shifts` | `organization_id`, `code`, `name`, `shift_type ENUM('day','night')`, `start_time TIME`, `end_time TIME`, `duration_minutes INT`, `half_day_minutes INT`, `first_half_start/end TIME`, `second_half_start/end TIME`, `shift_buffer_minutes INT`, `punch_window_buffer_minutes INT DEFAULT 120`, `start_time_relaxation_minutes INT`, `end_time_relaxation_minutes INT`, `is_late_applicable BOOLEAN`, `late_relaxation_days SMALLINT`, `late_leave_deduction NUMERIC(4,2)` (`0.25 | 0.5 | 1.0`), `is_early_exit_allowed BOOLEAN`, `day_shift_overrides JSONB`, `applicable_location_ids UUID[]`, `applicable_department_ids UUID[]`, `status` |
| `schedules` | `organization_id`, `code`, `name`, `working_days_mask JSONB` (`{ monday: true..sunday: false }`), `monthly_offs JSONB` (`[{ weekday: 'Saturday', week_numbers: [2, 4], off_type: 'full_day' | 'half_day' }]`), `applicable_location_ids UUID[]`, `applicable_department_ids UUID[]` |
| `holiday_calendars` & `holiday_calendar_days` | `holiday_calendars`: `organization_id`, `name`, `from_date`, `to_date`, `state_id`, `location_type`, `department_type`. `holiday_calendar_days`: `calendar_id`, `holiday_date DATE`, `name`, `is_optional BOOLEAN`, `is_restricted BOOLEAN` |
| `leave_types` | `organization_id`, `code VARCHAR(16)`, `system_code ENUM('CL','SL','EL','COF','LWP','MRL','BL','ML','PL','OFF','CUSTOM')`, `name`, `is_paid BOOLEAN`, `is_off_day_leave BOOLEAN DEFAULT false` *(replaces hardcoded `OFF_DAY_LEAVE_TYPE_ID`!)*, `is_comp_off BOOLEAN DEFAULT false`, `max_lifetime_occurrences SMALLINT` (e.g., `1` for Marriage Leave), `max_consecutive_days SMALLINT`, `require_document BOOLEAN`, `require_remarks BOOLEAN`, `status` |
| `leave_policies` & `leave_policy_rules` | `leave_policies`: `organization_id`, `code`, `name`, `is_sandwich_applicable BOOLEAN`, `sandwich_policy_type ENUM('full_day_to_full_day','second_half_to_first_half')`, `sandwich_leave_type_id UUID`, `leave_apply_window_days SMALLINT DEFAULT 15`, `max_paid_leaves_per_month NUMERIC(4,2)`, `ewd_policy_type ENUM('paid','accrued_leaves','accrued_leaves_paid_holiday','adjust_absent')`, `ewd_min_working_minutes INT DEFAULT 300`, `comp_off_expiry_months SMALLINT DEFAULT 1`, `early_grant_config JSONB` (`{ enabled, max_days, deduct_from_future_allocation }`), `off_day_policy JSONB`. `leave_policy_rules` (per `leave_type_id`): `credit_frequency ENUM('monthly','quarterly','half_yearly','yearly')`, `accrual_base ENUM('month_start','month_end','joining_and_month_start','joining_and_skip_next_month_start','joining_and_skip_next_month_end')`, `credit_amount NUMERIC(5,2)`, `usage_eligible_after_value INT`, `usage_eligible_after_unit ENUM('days','months')`, `carry_forward_cap NUMERIC(5,2)`, `encashment_cap NUMERIC(5,2)`, `expiry_period ENUM('monthly','quarter_end','half_year_end','financial_half_year_end','year_end','financial_year_end')`, `allow_half_day BOOLEAN` |
| `presence_heatmap_configs` | `organization_id`, `code`, `name`, `display_order`, `is_active`, `filter_levels TEXT[]`, `slots JSONB`, `attendance_mapping JSONB`, `unassigned_as`, `status_thresholds JSONB`, `streak_config JSONB`, `header_stats JSONB`, `coverage_rule JSONB`, `auto_refresh_seconds INT` |

### 3.2 Operational Attendance & Double-Entry Leave Tables

| Table | Key Columns & Constraints |
|---|---|
| `employee_card_history` | `organization_id`, `employee_id`, `card_no`, `normalized_card_no`, `effective_range DATERANGE`, `reason` — GiST non-overlap on `(organization_id, normalized_card_no, effective_range)` preventing duplicate active card numbers! |
| `shift_roster_assignments` | `organization_id`, `employee_id`, `roster_date DATE`, `shift_id UUID`, `is_week_off BOOLEAN`, `is_published BOOLEAN`, `published_by`, `published_at` — Unique `(organization_id, employee_id, roster_date)` |
| `raw_punch_events` | `organization_id`, `employee_id`, `punched_at TIMESTAMPTZ NOT NULL`, `punch_date DATE`, `source ENUM('biometric_mssql','biometric_webhook','pwa_geofence','pwa_geotagging','manual_hr')`, `direction ENUM('in','out','auto')`, `device_id`, `latitude NUMERIC(10,6)`, `longitude NUMERIC(10,6)`, `accuracy_meters NUMERIC(8,2)`, `reverse_geocoded_address TEXT`, `face_match_score NUMERIC(5,4)`, `selfie_file_id`, `is_geofence_valid BOOLEAN`, `requires_approval BOOLEAN`, `sync_status ENUM('verified','pending_sync_verification','rejected')`, `idempotency_key VARCHAR(128) UNIQUE` |
| `daily_attendance` | `organization_id`, `employee_id`, `attendance_date DATE NOT NULL`, `year SMALLINT`, `month SMALLINT`, `shift_id`, `first_half_status ENUM('present','absent','leave','holiday','off','on_duty','wfh','ewd','unknown')`, `second_half_status`, `final_status`, `leave_type_id`, `in_time_utc TIMESTAMPTZ`, `out_time_utc TIMESTAMPTZ`, `worked_minutes INT`, `break_minutes INT`, `shift_duration_minutes INT`, `shift_full_day_threshold_minutes INT`, `overtime_minutes INT`, `punch_mode`, `punch_status ENUM('consistent','inconsistent')`, `is_late BOOLEAN`, `late_minutes INT`, `late_deduction_days NUMERIC(4,2)`, `late_arrival_ignored BOOLEAN`, `late_ignored_by`, `late_ignore_reason`, `is_early_exit BOOLEAN`, `early_exit_minutes INT`, `ewd_compensation ENUM('paid','accrued_leaves','adjust_absent')`, `ewd_base_day_type ENUM('off','holiday')`, `is_hr_ewd_override BOOLEAN`, `sandwich_type`, `was_manual_update BOOLEAN`, `manual_updated_by`, `purpose`, `remark`, `in_metadata JSONB`, `out_metadata JSONB` — Unique `(organization_id, employee_id, attendance_date)` |
| `monthly_attendance` | `organization_id`, `employee_id`, `year SMALLINT`, `month SMALLINT`, `cycle_start_date DATE`, `cycle_end_date DATE`, `total_days_in_month SMALLINT`, `present_days NUMERIC(5,2)`, `paid_leave_days NUMERIC(5,2)`, `lwp_days NUMERIC(5,2)`, `week_off_days NUMERIC(5,2)`, `holiday_days NUMERIC(5,2)`, `comp_off_days NUMERIC(5,2)`, `ewd_paid_days NUMERIC(5,2)`, `ewd_adjusted_absent_days NUMERIC(5,2)`, `late_deduction_days NUMERIC(5,2)`, `total_worked_hours NUMERIC(7,2)`, `overtime_hours NUMERIC(7,2)`, `payable_days NUMERIC(5,2)`, `is_salary_days_overridden BOOLEAN`, `is_frozen BOOLEAN`, `leave_summary JSONB`, `daily_breakdown JSONB`, `compiled_at`, `compiled_by` — Unique `(organization_id, employee_id, year, month)` |
| `attendance_requests` | `organization_id`, `employee_id`, `request_type ENUM('leave','ewd','on_duty','wfh','geofence_exception')`, `leave_type_id`, `ewd_compensation`, `ewd_base_day_type`, `from_date DATE`, `to_date DATE`, `duration_type ENUM('full_day','first_half','second_half')`, `total_days NUMERIC(5,2)`, `on_duty_details JSONB` (`{ travel_type: 'local'|'outstation', destination, expected_return_time, description }`), `status ENUM('pending','approved','rejected','cancelled')`, `remarks`, `document_file_id`, `raised_on_behalf BOOLEAN`, `raised_by`, `reviewed_by`, `reviewed_at`, `rejection_reason` |
| `attendance_regularisations` | `organization_id`, `employee_id`, `attendance_date DATE`, `requested_first_half`, `requested_second_half`, `requested_in_utc TIMESTAMPTZ`, `requested_out_utc TIMESTAMPTZ`, `reason`, `proof_file_id`, `status ENUM('pending','approved','rejected','cancelled')`, `approved_by`, `approved_at`, `rejection_reason` |
| `leave_ledger_entries` | Immutable double-entry ledger: `organization_id`, `employee_id`, `leave_type_id`, `leave_policy_id`, `transaction_type ENUM('regular_allocation','early_grant','early_grant_adjustment','leave_debit','leave_reversal','comp_off_credit','comp_off_debit','carry_forward','lapse','encashment','opening_balance','manual_adjustment')`, `direction ENUM('credit','debit')`, `quantity NUMERIC(6,2) CHECK (quantity > 0)`, `signed_delta NUMERIC(6,2)` (`+` or `-`), `balance_after NUMERIC(6,2)`, `effective_date DATE`, `cycle_start DATE`, `cycle_end DATE`, `reference_entity_type`, `reference_entity_id`, `related_early_grant_id`, `remarks`, `idempotency_key VARCHAR(128) UNIQUE` |
| `early_leave_grants` | `organization_id`, `employee_id`, `leave_type_id`, `leave_policy_id`, `granted_quantity NUMERIC(5,2)`, `effective_date DATE`, `repayment_schedule JSONB`, `deduct_from_future_allocation BOOLEAN`, `reason`, `status ENUM('granted','reversed')`, `granted_by`, `idempotency_key UNIQUE` |
| `comp_off_credits` | `organization_id`, `employee_id`, `source_date DATE`, `source_request_id`, `credited_days NUMERIC(4,2)`, `consumed_days NUMERIC(4,2) DEFAULT 0`, `remaining_days NUMERIC(4,2)`, `expires_on DATE NOT NULL`, `status ENUM('active','consumed','expired','lapsed')` |

---

## 4. MODULE 3 — Payroll & Reimbursements (`payroll`)

### 4.1 Payroll & Statutory Masters

| Table | Key Columns |
|---|---|
| `salary_components` | `organization_id`, `code VARCHAR(40)`, `name`, `component_type ENUM('earning','deduction','employer_contribution','reimbursement','benefit')`, `calculation_base ENUM('attendance_based','fixed','performance_based','net_payable_based','net_payable_attendance_based')`, `dependency_component_ids UUID[]`, `deduction_counterpart_id UUID`, `percentage NUMERIC(7,4)`, `base_amount NUMERIC(14,2)`, `max_limit NUMERIC(14,2)`, `applicable_min_limit NUMERIC(14,2)`, `applicable_max_limit NUMERIC(14,2)`, `ctc_calculation_type ENUM('include','exclude','above_ctc')`, `ctc_percentage NUMERIC(7,4)`, `is_taxable BOOLEAN`, `consider_in_new_regime BOOLEAN`, `is_flexi_component BOOLEAN`, `is_primary BOOLEAN`, `is_arrear BOOLEAN`, `arrear_payable_component_id`, `arrear_deductible_component_id`, `is_fixed_amount BOOLEAN`, `is_extendable BOOLEAN`, `is_manual BOOLEAN`, `is_mandatory BOOLEAN`, `not_extend_till_end_of_fy BOOLEAN`, `show_in_import BOOLEAN`, `show_in_payslip BOOLEAN DEFAULT true`, `show_in_salary_sheet BOOLEAN DEFAULT true`, `include_in_statutory TEXT[]` (`pf`, `esi`, `ptax`, `lwf`, `gratuity`, `bonus`, `nps`), `include_in_gross TEXT[]`, `pay_after_months SMALLINT`, `sheet_sequence SMALLINT`, `status` |
| `salary_templates` & `salary_template_components` | `salary_templates`: `organization_id`, `name`, `description`, `effective_from DATE`, `template_type ENUM('monthly','hourly','piece_rate')`, `allow_state_min_wage BOOLEAN`, `enable_employer_contribution BOOLEAN`, `allow_above_ctc BOOLEAN`, `enable_pf BOOLEAN`, `enable_gratuity BOOLEAN`, `enable_performance BOOLEAN`, `enable_incentive BOOLEAN`, `basic_ceiling_threshold NUMERIC(14,2)`. `salary_template_components`: `template_id`, `salary_component_id`, `bucket ENUM('earning','benefit','performance','incentive','deduction','reimbursement')`, `calculation_type ENUM('fixed','pct_of_ctc','pct_of_gross','pct_of_components','formula','statutory')`, `dependent_component_ids UUID[]`, `value NUMERIC(14,4)`, `max_amount NUMERIC(14,2)`, `payment_cycle ENUM('monthly','quarterly','yearly','one_time')` |
| `min_wage_rates` | `organization_id`, `state_id`, `city_category_id`, `skill_level`, `min_monthly_wage NUMERIC(14,2)`, `effective_range DATERANGE` |
| `ptax_slabs` | `organization_id`, `state_id`, `salary_component_id`, `payment_cycle ENUM('monthly','half_yearly','yearly')`, `applicable_months SMALLINT[]`, `slabs JSONB` (`[{ from_amount, to_amount, gender_filter, monthly_tax, feb_tax }]`), `effective_range DATERANGE`, `status` |
| `lwf_configs` | `organization_id`, `state_id`, `payment_cycle ENUM('monthly','half_yearly','yearly')`, `applicable_months SMALLINT[]`, `employee_component_id`, `employee_amount NUMERIC(14,2)`, `employer_component_id`, `employer_amount NUMERIC(14,2)`, `effective_range DATERANGE`, `status` |
| `allowance_configs`, `benefit_types`, `piece_rate_activity_types` | Role/marital-based default allowances; employee benefit definitions (`payment_timing`, `payment_months`, `calculation_type`, `proration_type`, `designation_ids`); piece-rate unit activity master |

### 4.2 Pay Structures, Monthly Payroll & Disbursal

| Table | Key Columns & Constraints |
|---|---|
| `pay_structures` | `organization_id`, `employee_id`, `salary_template_id`, `calculation_mode ENUM('monthly','hourly','piece_rate')`, `effective_range DATERANGE NOT NULL` (GiST non-overlap for `status = 'approved'`!), `review_date DATE`, `monthly_gross NUMERIC(14,2)`, `annual_gross NUMERIC(14,2)`, `performance_amount NUMERIC(14,2)`, `incentive_amount NUMERIC(14,2)`, `monthly_ctc NUMERIC(14,2)`, `annual_ctc NUMERIC(14,2)`, `is_bonus_applicable BOOLEAN`, `enable_performance BOOLEAN`, `enable_nps BOOLEAN`, `nps_amount NUMERIC(14,2)`, `hourly_attendance_source`, `hourly_rate NUMERIC(14,2)`, `overtime_applicable BOOLEAN`, `overtime_multiplier NUMERIC(5,2)`, `min_monthly_guarantee NUMERIC(14,2)`, `piece_rate_activities JSONB`, `status ENUM('draft','pending_approval','approved','rejected','superseded')`, `remarks`, `attachment_file_ids UUID[]`, `approved_by`, `approved_at` |
| `pay_structure_components` | `organization_id`, `pay_structure_id`, `employee_id`, `salary_component_id`, `bucket ENUM('earning','benefit','performance','incentive','reimbursement','deduction')`, `payment_cycle`, `monthly_amount NUMERIC(14,2)`, `annual_amount NUMERIC(14,2)`, `not_included_in_ctc BOOLEAN`, `effective_range DATERANGE` |
| `additional_salary_entries` | `organization_id`, `employee_id`, `salary_component_id`, `entry_category ENUM('addition','deduction','variable_pay')`, `year SMALLINT`, `month SMALLINT`, `from_date`, `to_date`, `amount_unit ENUM('fixed','percentage')`, `percent NUMERIC(6,2)`, `amount NUMERIC(14,2)`, `is_tds_frozen BOOLEAN DEFAULT false`, `remarks` |
| `payroll_runs` | `organization_id`, `year SMALLINT`, `month SMALLINT`, `cycle_start_date`, `cycle_end_date`, `status ENUM('generating','draft','partially_finalized','finalized','paid')`, `total_employees INT`, `total_gross NUMERIC(16,2)`, `total_deductions NUMERIC(16,2)`, `total_net_pay NUMERIC(16,2)`, `background_job_id` |
| `payroll_run_items` | `organization_id`, `payroll_run_id`, `employee_id`, `year SMALLINT`, `month SMALLINT`, `location_id`, `department_id`, `designation_id`, `salary_type ENUM('regular','fnf','arrear_only')`, `status ENUM('draft','hold','finalized','paid')`, `hold_reason TEXT`, `payable_days NUMERIC(5,2)`, `total_days_in_month SMALLINT`, `pf_applicable BOOLEAN`, `esi_applicable BOOLEAN`, `ptax_applicable BOOLEAN`, `lwf_applicable BOOLEAN`, `total_earnings NUMERIC(14,2)`, `total_deductions NUMERIC(14,2)`, `tds_deducted NUMERIC(14,2)`, `reimbursement_carveout NUMERIC(14,2)`, `net_pay NUMERIC(14,2)`, `currency_code CHAR(3)`, `exchange_rate NUMERIC(10,6) DEFAULT 1`, `base_net_pay NUMERIC(14,2)`, `reimbursement_paid BOOLEAN`, `payment_batch_id UUID`, `payment_mode`, `transaction_utr`, `payment_date DATE`, `attendance_snapshot JSONB`, `leave_snapshot JSONB`, `calculation_snapshot JSONB` (immutable audit of inputs/rates/segments), `payslip_file_id UUID`, `source ENUM('computed','imported')` — Unique `(organization_id, employee_id, year, month, salary_type)` |
| `payroll_line_items` | `organization_id`, `payroll_run_item_id`, `salary_component_id`, `component_code`, `component_name`, `component_type`, `structure_monthly_amount NUMERIC(14,2)`, `earned_or_deducted_amount NUMERIC(14,2)`, `arrear_amount NUMERIC(14,2)`, `employer_share NUMERIC(14,2)`, `is_taxable BOOLEAN`, `show_in_payslip BOOLEAN` |
| `employee_arrears` | `organization_id`, `employee_id`, `source_type ENUM('backdated_revision','hold_release','attendance_revision','manual')`, `for_year SMALLINT`, `for_month SMALLINT`, `payout_year SMALLINT`, `payout_month SMALLINT`, `discrepancy_days NUMERIC(5,2)`, `total_earnings NUMERIC(14,2)`, `total_deductions NUMERIC(14,2)`, `net_pay NUMERIC(14,2)`, `component_details JSONB`, `status ENUM('pending','included_in_payroll','paid','cancelled')` |
| `payment_batches` & `payment_batch_items` | `payment_batches`: `organization_id`, `payment_no VARCHAR(40) UNIQUE`, `batch_type ENUM('salary','reimbursement','variable_pay','fnf')`, `department_id`, `debit_account_masked`, `payment_mode ENUM('neft','rtgs','imps','cheque','cash')`, `transaction_no`, `payment_date`, `total_amount NUMERIC(16,2)`, `status ENUM('draft','exported','confirmed_paid')`, `remarks`. `payment_batch_items`: links to `payroll_run_item_id` or `employee_reimbursement_id` with `amount`, `utr_no`, `status` |
| `employee_benefits` & `employee_benefit_accruals` | Employee benefit enrollment (`benefit_type_id`, `effective_range`, `calculated_amount`, `payment_months`) & monthly accruals (`year`, `month`, `accrued_amount`, `is_payment_month`, `payout_amount`, `additional_salary_entry_id`) |

### 4.3 Reimbursement Subsystem

| Table | Key Columns |
|---|---|
| `reimbursement_components` | `organization_id`, `code`, `name`, `max_monthly_amount NUMERIC(14,2)`, `is_fixed BOOLEAN DEFAULT false`, `requires_bill BOOLEAN DEFAULT true`, `status` |
| `reimbursement_slabs` | `organization_id`, `financial_year_id`, `ctc_from NUMERIC(14,2)`, `ctc_to NUMERIC(14,2)`, `component_limits JSONB` (`[{ component_id, max_monthly_amount, max_annual_amount }]`) |
| `reimbursement_plans` | `organization_id`, `code`, `employee_id`, `financial_year_id`, `reimbursement_slab_id`, `effective_from DATE`, `monthly_ctc NUMERIC(14,2)`, `annual_ctc NUMERIC(14,2)`, `components JSONB` (`[{ component_id, slab_limit, declared_monthly, declared_annual, is_fixed, is_additional }]`), `total_monthly_declared NUMERIC(14,2)`, `total_annual_declared NUMERIC(14,2)`, `status ENUM('pending','submitted','approved','reopened','rejected')`, `submitted_by`, `submitted_at`, `approved_by`, `approved_at` — Unique `(organization_id, employee_id, financial_year_id)` |
| `reimbursement_claims` | `organization_id`, `employee_id`, `financial_year_id`, `reimbursement_plan_id`, `year SMALLINT`, `month SMALLINT`, `claim_date DATE`, `components JSONB` (`[{ component_id, planned_amount, brought_forward, available_amount, claimed_amount, approved_amount, carried_forward, bill_file_ids[], remarks }]`), `total_available NUMERIC(14,2)`, `total_claimed NUMERIC(14,2)`, `total_approved NUMERIC(14,2)`, `total_paid NUMERIC(14,2)`, `status ENUM('draft','submitted','approved','rejected','paid')`, `approved_by`, `approved_at`, `paid_at`, `rejection_reason`, `is_imported BOOLEAN` — Unique `(organization_id, employee_id, year, month)` |
| `employee_reimbursements` | Prorated monthly payout record: `organization_id`, `employee_id`, `financial_year_id`, `reimbursement_plan_id`, `reimbursement_claim_id`, `year SMALLINT`, `month SMALLINT`, `payable_days NUMERIC(5,2)`, `total_days_in_month SMALLINT`, `total_claimed NUMERIC(14,2)`, `total_approved NUMERIC(14,2)`, `total_paid NUMERIC(14,2)`, `carried_forward NUMERIC(14,2)`, `component_details JSONB`, `status ENUM('draft','finalized','paid')`, `payment_batch_id`, `payment_date`, `slip_file_id` |

---

## 5. MODULE 4 — Dedicated Income Tax (`income-tax`)

### 5.1 FY-Versioned Tax Setup Masters

| Table | Key Columns |
|---|---|
| `tax_declaration_sections` | `organization_id`, `code` (`80C`, `80CCD_1B`, `80CCD_2`, `80D`, `80E`, `80G`, `SEC_24B`, `SEC_10_HRA`, `LTA`, `FLEXI`, `PREV_EMP`), `name`, `max_section_limit NUMERIC(14,2)`, `allowed_in_new_regime BOOLEAN DEFAULT false` |
| `tax_saving_heads` | `organization_id`, `section_id`, `code`, `name`, `max_limit NUMERIC(14,2)`, `benefit_percent NUMERIC(5,2) DEFAULT 100`, `is_salary_paid_base BOOLEAN`, `allowed_in_new_regime BOOLEAN DEFAULT false` |
| `tax_regime_configs` | `organization_id`, `financial_year_id`, `regime ENUM('old','new_115bac')`, `age_bracket ENUM('standard','senior','super_senior')`, `standard_deduction NUMERIC(14,2)`, `rebate_87a_income_limit NUMERIC(14,2)`, `rebate_87a_max_amount NUMERIC(14,2)`, `rebate_87a_marginal_relief BOOLEAN`, `slabs JSONB` (`[{ from_amount, to_amount, rate_pct }]`), `surcharge_slabs JSONB` (`[{ from_amount, to_amount, rate_pct }]`), `cess_pct NUMERIC(5,2) DEFAULT 4.00` — Unique `(organization_id, financial_year_id, regime, age_bracket)` |

### 5.2 Employee Tax Profile, Declarations & Monthly TDS Schedule

| Table | Key Columns |
|---|---|
| `income_tax_profiles` | `organization_id`, `employee_id`, `financial_year_id`, `regime ENUM('old','new_115bac') NOT NULL DEFAULT 'new_115bac'`, `age_bracket`, `status ENUM('draft','submitted','has_issues','resubmitted','verified','frozen')`, `is_frozen BOOLEAN DEFAULT false`, `is_verified BOOLEAN DEFAULT false`, `is_metro_city_hra BOOLEAN DEFAULT false`, `landlord_name`, `landlord_pan_enc BYTEA`, `landlord_address`, `rent_exceeds_threshold BOOLEAN`, `manual_tds_override NUMERIC(14,2)`, `manual_nps_override NUMERIC(14,2)`, `manual_tax_sheet_file_id UUID`, `total_actual_salary_ytd NUMERIC(14,2)`, `total_projected_salary NUMERIC(14,2)`, `total_previous_employer_income NUMERIC(14,2)`, `total_previous_employer_tds NUMERIC(14,2)`, `hra_exemption NUMERIC(14,2)`, `lta_exemption NUMERIC(14,2)`, `flexi_exemption NUMERIC(14,2)`, `other_sec10_exemptions NUMERIC(14,2)`, `gross_salary_after_sec10 NUMERIC(14,2)`, `standard_deduction_16 NUMERIC(14,2)`, `ptax_deduction_16 NUMERIC(14,2)`, `house_property_loss_24b NUMERIC(14,2)`, `total_chapter_via NUMERIC(14,2)`, `net_taxable_income NUMERIC(14,2)`, `tax_on_total_income NUMERIC(14,2)`, `rebate_87a NUMERIC(14,2)`, `surcharge_amount NUMERIC(14,2)`, `marginal_relief_amount NUMERIC(14,2)`, `health_education_cess NUMERIC(14,2)`, `total_annual_tax NUMERIC(14,2)`, `tds_already_paid NUMERIC(14,2)`, `remaining_tax_payable NUMERIC(14,2)`, `variable_pay_tds_by_month JSONB` (`{ "2026-05": 18400.00 }`), `calculation_snapshot JSONB`, `submitted_at`, `reopened_at`, `reopened_by`, `verified_at`, `verified_by` — Unique `(organization_id, employee_id, financial_year_id)` |
| `tax_declaration_items` | Normalized child rows for 80C, 80D, 80CCD(1B), 80CCD(2), 80E, 80G, Sec 24(b), LTA, Flexi, Previous Employer, Additional Income/Exemption: `profile_id`, `section_code`, `saving_head_id`, `declared_amount NUMERIC(14,2)`, `approved_amount NUMERIC(14,2)`, `metadata JSONB` (lender name/PAN, donee PAN/address, policy no, previous employer TAN/dates/income/TDS), `proof_file_ids UUID[]`, `item_status ENUM('pending','verified','issue_raised')`, `hr_remark` |
| `tax_rent_receipts` | Monthly HRA rows: `profile_id`, `year SMALLINT`, `month SMALLINT`, `rent_paid NUMERIC(14,2)`, `is_metro BOOLEAN`, `landlord_name`, `landlord_pan_enc BYTEA`, `receipt_file_id`, `verified BOOLEAN` |
| `tax_section_reviews` | Section-level verification log: `profile_id`, `section_code`, `status ENUM('pending','verified','issue_raised','resubmitted')`, `remark`, `reviewed_by`, `reviewed_at` |
| `tax_monthly_tds_schedule` | `organization_id`, `profile_id`, `employee_id`, `year SMALLINT`, `month SMALLINT`, `regular_tds NUMERIC(14,2)`, `variable_pay_tds NUMERIC(14,2)`, `manual_tds NUMERIC(14,2)`, `final_tds_deducted NUMERIC(14,2)`, `is_locked BOOLEAN` — Unique `(profile_id, year, month)` |

---

## 6. MODULE 5 — Recruitment & Onboarding (`recruitment`)

### 6.1 Recruitment Masters (Self-Contained inside M0/M5)
- `job_masters`: `organization_id`, `code`, `title`, `department_id`, `designation_id`, `skill_ids UUID[]`, `key_responsibilities`, `jd_html`, `experience_range`, `education`, `position_type ENUM('technical','non_technical')`, `screening_questions JSONB`, `pre_screening_enabled BOOLEAN`, `min_qualification_pct NUMERIC(5,2)`, `auto_reject_below_min BOOLEAN`, `interview_rounds_config JSONB`, `status`.
- `recruitment_question_banks`: Unified question bank with `bank_type ENUM('screening','candidate','interview_feedback','reference','bgv')`, `category`, `designation_ids UUID[]`, `question_text`, `question_type ENUM('RADIO','MCQ','NUMERIC','TEXT','RATING')`, `options JSONB`, `rating_scale SMALLINT`, `is_mandatory BOOLEAN`.
- `reference_templates`, `onboarding_checklist_masters` (`department_id`, `authority_employee_id`, `questions JSONB`, `checklist_flow JSONB`).

### 6.2 Seat Budget, Requisitions, Openings & ATS

| Table | Key Columns |
|---|---|
| `budgeted_seats` | `organization_id`, `seat_number`, `location_id`, `department_id`, `designation_id`, `reporting_manager_designation_id`, `salary_budget NUMERIC(14,2)`, `occupancy_status ENUM('vacant','held','occupied')`, `employee_id`, `candidate_id`, `applicant_id`, `status ENUM('active','inactive')` |
| `talent_requisitions` | `organization_id`, `code UNIQUE`, `parent_requisition_id`, `tr_type`, `location_id`, `department_id`, `designation_id`, `reporting_manager_id`, `no_of_positions INT`, `no_of_engaged INT`, `no_of_offered INT`, `no_of_joined INT`, `type_of_hire ENUM('new_headcount','backfill','contractual','trainee')`, `backfill_employee_id`, `hiring_track`, `opening_visibility ENUM('internal','external','both')`, `must_have_skill_ids UUID[]`, `good_to_have_skill_ids UUID[]`, `education`, `experience_range`, `salary_budget NUMERIC(14,2)`, `requested_doj DATE`, `priority ENUM('urgent','high','medium','low')`, `justification`, `approval_chain JSONB` (levels 1–6 + labels), `current_approval_level SMALLINT`, `status ENUM('draft','pending_approval','approved','job_posted','on_hold','closed','rejected')`, `opening_created BOOLEAN`, `requested_by`, `engaged_at`, `offer_released_at`, `joined_at`, `closed_at` |
| `job_openings` | `organization_id`, `talent_requisition_id`, `job_master_id`, `title`, `department_id`, `designation_id`, `location_id`, `state_id`, `city`, `opening_mode ENUM('regular','independent')`, `creation_mode ENUM('manual','seat_master')`, `opening_visibility ENUM('internal','external','both')`, `no_of_positions INT`, `no_of_offers INT`, `no_of_hired INT`, `salary_budget NUMERIC(14,2)`, `salary_approval_required BOOLEAN`, `recruiter_ids UUID[]`, `jd_html`, `key_responsibilities`, `screening_questions JSONB`, `pre_screening_enabled BOOLEAN`, `min_qualification_pct`, `auto_reject_below_min BOOLEAN`, `selection_cutoff`, `interview_rounds JSONB`, `priority`, `status ENUM('active','hold','closed')`, `closed_at` |
| `bulk_applicant_resumes` | `organization_id`, `opening_id`, `resume_file_id`, `original_file_name`, `processing_status ENUM('queued','parsing','parsed','duplicate','engaged','failed')`, `parsed_payload JSONB`, `duplicate_applicant_id`, `created_applicant_id`, `referred_by_employee_id`, `parse_error` |
| `applicants` | `organization_id`, `opening_id`, `mapped_requisition_id`, `applicant_user_id`, `is_internal_employee BOOLEAN`, `internal_employee_id`, `full_name`, `email`, `phone_number`, `gender`, `dob`, `current_state`, `current_city`, `preferred_state`, `preferred_location`, `total_experience_range`, `previous_company`, `previous_designation`, `previous_salary NUMERIC(14,2)`, `salary_expectation NUMERIC(14,2)`, `higher_qualification`, `passing_year`, `academic_details JSONB`, `source ENUM('careers','referral','recruiter','bulk_resume','internal','agency','walkin')`, `referred_by_employee_id`, `resume_file_id`, `cover_letter`, `observation_ppt_file_id`, `observation_ppt_rating`, `screening_answers JSONB`, `ai_ats_score JSONB`, `interview_score NUMERIC(5,2)`, `engaged_by_user_id`, `engaged_at`, `application_occurrence SMALLINT`, `is_duplicate BOOLEAN`, `is_fraud_flagged BOOLEAN`, `status ENUM('pending','referral','resume_shortlisted','screening_rejected','interview_scheduled','qualified','offer_approval_pending','offer_released','offer_accepted','offer_declined','hold','park_next_opening','dropped','rejected','fraud','hired')`, `offered_designation_id`, `salary_template_id`, `proposed_ctc NUMERIC(14,2)`, `salary_breakup JSONB`, `negotiation_history JSONB`, `salary_approval_status`, `offer_letter_status ENUM('not_generated','generated','sent','accepted','not_accepted')`, `offer_letter_signature_required BOOLEAN`, `sent_offer_letter_file_id`, `signed_offer_letter_file_id`, `offer_date`, `offer_accepted_at`, `expected_doj`, `pre_joining_status`, `bgv_status`, `assessment_status`, `assessment_reports JSONB`, `assessment_best_score`, `kyc_flags JSONB`, `status_history JSONB` |
| `applicant_interviews` & `interview_feedbacks` | `applicant_interviews`: `applicant_id`, `round_number`, `round_name`, `interview_mode ENUM('in_person','online','telephonic')`, `scheduled_at TIMESTAMPTZ`, `location_id`, `meeting_link`, `google_event_id`, `interviewer_ids UUID[]`, `notes`. `interview_feedbacks`: `interview_id`, `interviewer_id`, `responses JSONB`, `computed_score`, `result ENUM('qualified','rejected','hold')`, `status ENUM('draft','submitted')` |
| `recruitment_approvals` | Multi-level offer approval chain: `applicant_id`, `opening_id`, `requested_by`, `offer_snapshot JSONB`, `eligible_approver_designation_ids UUID[]`, `approved_by`, `status ENUM('pending','approved','rejected')` |

### 6.3 Pre-Joining, BGV, Reference Check & Atomic Hire

| Table | Key Columns |
|---|---|
| `candidates` | Pre-joining record created on `offer_accepted`: `organization_id`, `applicant_id UNIQUE`, `opening_id`, `seat_id`, `candidate_status ENUM('pre_joining','ready_for_hire','approved','converted','rejected','no_show')`, `profile_draft JSONB` (collected pre-joining employee details), `card_no`, `expected_doj`, `converted_employee_id UUID` |
| `pre_joining_submissions` | `candidate_id`, `applicant_id`, `hiring_type`, `status ENUM('pending','submitted','has_issues','resubmitted','verified')`, `items JSONB` (`[{ field_key, section, value, file_id, status: 'pending'|'verified'|'issue_raised', remark }]`), `submitted_at`, `verified_at` |
| `bgv_kyc_checks` | Pluggable verification log (SpringVerify / manual / other): `organization_id`, `applicant_id`, `candidate_id`, `employee_id` *(supports Off-Roll KYC too!)*, `provider VARCHAR(40)`, `doc_type ENUM('aadhaar','pan','bank','bgv_package')`, `external_request_id`, `status ENUM('initiated','in_progress','verified','failed','discrepancy')`, `name_match BOOLEAN`, `dob_match BOOLEAN`, `verified_summary JSONB`, `report_file_id`, `initiated_at`, `completed_at` |
| `medical_examinations` | `candidate_id`, `applicant_id`, `scheduled_date`, `clinic_name`, `status ENUM('not_initiated','pending_submission','under_review','verified','rejected','skipped')`, `report_file_ids UUID[]`, `medical_remarks`, `hr_feedback` |
| `reference_checks` & `reference_tokens` | `reference_checks`: `applicant_id`, `template_id`, `status ENUM('pending','sent','received','verified')`, `referees JSONB` (`[{ name, email, phone, designation, status, responses, submitted_at, submitted_by_hr }]`), `hr_review JSONB`. `reference_tokens`: `token_hash VARCHAR(128) UNIQUE`, `reference_check_id`, `referee_index SMALLINT`, `expires_at TIMESTAMPTZ`, `used_at` |
| `onboarding_checklists` & `onboarding_checklist_reviews` | **100% self-contained (zero dependency on external Task module!)**: `candidate_id`, `template_id`, `status ENUM('in_progress','on_hold','completed')` + per-department reviews (`department_id`, `assignee_employee_id`, `checklist_items JSONB`, `status ENUM('pending','draft','approved')`, `reviewed_at`) |
| `fraud_blacklist` | `organization_id`, `aadhaar_hash VARCHAR(64)`, `pan_hash VARCHAR(64)`, `email_normalized`, `phone_normalized`, `reason`, `source_applicant_id`, `flagged_by`, `flagged_at` — Checked automatically on every new application & employee creation! |
