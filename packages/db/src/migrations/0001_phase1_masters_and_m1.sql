-- ============================================================================
-- HRMS v2 — Phase 1 Migration: Multi-Tenant Masters (M0) & Employee Lifecycle (M1)
-- 100% Idempotent DDL + Strict PostgreSQL FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Global Reference Table: Indian States & UTs
CREATE TABLE IF NOT EXISTS states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL DEFAULT 'IN',
  code VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  is_union_territory BOOLEAN NOT NULL DEFAULT false
);

-- 2. M0 Normalized Geography & Org Hierarchy Masters
CREATE TABLE IF NOT EXISTS city_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_metro_hra BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS cities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  state_id UUID NOT NULL REFERENCES states(id),
  city_category_id UUID REFERENCES city_categories(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  tier VARCHAR(8) NOT NULL DEFAULT '2',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, state_id, name)
);

CREATE TABLE IF NOT EXISTS regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  regional_manager_id UUID REFERENCES employees(id),
  regional_hr_id UUID REFERENCES employees(id),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  region_id UUID NOT NULL REFERENCES regions(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  area_manager_id UUID REFERENCES employees(id),
  fallback_approver_id UUID REFERENCES employees(id),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS clusters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  region_id UUID NOT NULL REFERENCES regions(id),
  area_id UUID NOT NULL REFERENCES areas(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  cluster_manager_id UUID REFERENCES employees(id),
  fallback_approver_id UUID REFERENCES employees(id),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  region_id UUID REFERENCES regions(id),
  area_id UUID REFERENCES areas(id),
  cluster_id UUID REFERENCES clusters(id),
  code VARCHAR(32) NOT NULL,
  short_code VARCHAR(16),
  name VARCHAR(160) NOT NULL,
  location_type VARCHAR(24) NOT NULL DEFAULT 'branch',
  city_category_id UUID REFERENCES city_categories(id),
  state_id UUID REFERENCES states(id),
  city VARCHAR(120),
  address TEXT,
  postal_code VARCHAR(16),
  opening_date DATE,
  pf_applicable BOOLEAN NOT NULL DEFAULT true,
  esic_applicable BOOLEAN NOT NULL DEFAULT true,
  lwf_applicable BOOLEAN NOT NULL DEFAULT true,
  ptax_applicable BOOLEAN NOT NULL DEFAULT true,
  location_email VARCHAR(255),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);
CREATE INDEX IF NOT EXISTS locations_org_idx ON locations(organization_id);

CREATE TABLE IF NOT EXISTS geo_fences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  latitude NUMERIC(10,6) NOT NULL,
  longitude NUMERIC(10,6) NOT NULL,
  radius_meters INT NOT NULL DEFAULT 150,
  require_approval BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- 3. M0 Org Structure Masters
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  department_type VARCHAR(24) NOT NULL DEFAULT 'branch',
  cost_centre_code VARCHAR(40),
  dept_head_ids UUID[] NOT NULL DEFAULT '{}',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS sub_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, department_id, code)
);

CREATE TABLE IF NOT EXISTS department_function_heads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  function_head_ids UUID[] NOT NULL DEFAULT '{}',
  benchmark NUMERIC(10,2),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, department_id, location_id)
);

CREATE TABLE IF NOT EXISTS bands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  level SMALLINT NOT NULL DEFAULT 1,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS grades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  band_id UUID REFERENCES bands(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  min_sensitivity_rank SMALLINT NOT NULL DEFAULT 1 CHECK (min_sensitivity_rank BETWEEN 0 AND 8),
  is_confidential_comp_default BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS designation_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS designations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  department_id UUID REFERENCES departments(id),
  band_id UUID REFERENCES bands(id),
  designation_category_id UUID REFERENCES designation_categories(id),
  reports_to_designation_id UUID REFERENCES designations(id),
  key_responsibilities TEXT,
  requires_bgv BOOLEAN NOT NULL DEFAULT false,
  backdated_joining_limit_days SMALLINT NOT NULL DEFAULT 7,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(80),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS languages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(16) NOT NULL,
  name VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS employee_meta_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  field_key VARCHAR(64) NOT NULL,
  label VARCHAR(120) NOT NULL,
  field_type VARCHAR(24) NOT NULL DEFAULT 'text',
  options JSONB NOT NULL DEFAULT '[]',
  section VARCHAR(24) NOT NULL DEFAULT 'other',
  is_required BOOLEAN NOT NULL DEFAULT false,
  show_in_salary_register BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, field_key)
);

-- 4. M0 HR Governance & Platform Masters
CREATE TABLE IF NOT EXISTS financial_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(16) NOT NULL,
  name VARCHAR(80) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS notice_period_masters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  name VARCHAR(120) NOT NULL,
  department_id UUID REFERENCES departments(id),
  designation_id UUID REFERENCES designations(id),
  employment_type VARCHAR(24) NOT NULL DEFAULT 'full_time',
  notice_days SMALLINT NOT NULL DEFAULT 30,
  probation_notice_days SMALLINT NOT NULL DEFAULT 15,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resignation_reasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  is_voluntary BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS exit_statuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  is_rehireable_default BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS clearance_setups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  department_name VARCHAR(120) NOT NULL,
  department_id UUID REFERENCES departments(id),
  reviewer_role_code VARCHAR(64) NOT NULL DEFAULT 'HR_EXECUTIVE',
  checklist_items JSONB NOT NULL DEFAULT '[]',
  display_order SMALLINT NOT NULL DEFAULT 1,
  is_mandatory BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS letter_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(48) NOT NULL,
  name VARCHAR(160) NOT NULL,
  template_type VARCHAR(32) NOT NULL,
  language_code VARCHAR(16) NOT NULL DEFAULT 'en',
  subject VARCHAR(200),
  body_html TEXT NOT NULL,
  acknowledgement_required BOOLEAN NOT NULL DEFAULT false,
  signature_required BOOLEAN NOT NULL DEFAULT false,
  is_default BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS contractors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(180) NOT NULL,
  tin_number VARCHAR(40),
  license_number VARCHAR(64),
  license_validity_date DATE,
  labour_license_no VARCHAR(64),
  clra_no VARCHAR(64),
  esic_no VARCHAR(64),
  agreement_start_date DATE,
  agreement_end_date DATE,
  address TEXT,
  contact_name VARCHAR(120),
  contact_phone VARCHAR(24),
  contact_email VARCHAR(255),
  assigned_location_ids UUID[] NOT NULL DEFAULT '{}',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS hr_policy_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  name VARCHAR(120) NOT NULL,
  display_order SMALLINT NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hr_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  category_id UUID REFERENCES hr_policy_categories(id),
  title VARCHAR(200) NOT NULL,
  summary TEXT,
  content_html TEXT,
  file_id UUID REFERENCES stored_files(id),
  version VARCHAR(20) NOT NULL DEFAULT '1.0',
  effective_from DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Expand Phase 0 `employees` & `employee_pii_vault` to Full M1 Employee 360 Schema
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS title VARCHAR(16),
  ADD COLUMN IF NOT EXISTS first_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS middle_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS last_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS gender VARCHAR(24),
  ADD COLUMN IF NOT EXISTS dob DATE,
  ADD COLUMN IF NOT EXISTS marital_status VARCHAR(24),
  ADD COLUMN IF NOT EXISTS blood_group VARCHAR(12),
  ADD COLUMN IF NOT EXISTS nationality VARCHAR(64) DEFAULT 'Indian',
  ADD COLUMN IF NOT EXISTS personal_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS emergency_contact_relation VARCHAR(64),
  ADD COLUMN IF NOT EXISTS emergency_contact_number VARCHAR(24),
  ADD COLUMN IF NOT EXISTS current_address JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS permanent_address JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS sub_department_id UUID REFERENCES sub_departments(id),
  ADD COLUMN IF NOT EXISTS designation_id UUID REFERENCES designations(id),
  ADD COLUMN IF NOT EXISTS designation_effective_date DATE,
  ADD COLUMN IF NOT EXISTS grade_id UUID REFERENCES grades(id),
  ADD COLUMN IF NOT EXISTS band_id UUID REFERENCES bands(id),
  ADD COLUMN IF NOT EXISTS region_id UUID REFERENCES regions(id),
  ADD COLUMN IF NOT EXISTS area_id UUID REFERENCES areas(id),
  ADD COLUMN IF NOT EXISTS cluster_id UUID REFERENCES clusters(id),
  ADD COLUMN IF NOT EXISTS location_type VARCHAR(24) DEFAULT 'branch',
  ADD COLUMN IF NOT EXISTS permanent_location_id UUID REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS employment_type VARCHAR(24) NOT NULL DEFAULT 'full_time',
  ADD COLUMN IF NOT EXISTS workforce_type VARCHAR(16) NOT NULL DEFAULT 'onroll',
  ADD COLUMN IF NOT EXISTS contractor_id UUID REFERENCES contractors(id),
  ADD COLUMN IF NOT EXISTS joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS planned_probation_end_date DATE,
  ADD COLUMN IF NOT EXISTS probation_end_date DATE,
  ADD COLUMN IF NOT EXISTS date_of_confirmation DATE,
  ADD COLUMN IF NOT EXISTS planned_internship_end_date DATE,
  ADD COLUMN IF NOT EXISTS internship_end_date DATE,
  ADD COLUMN IF NOT EXISTS promotion_date DATE,
  ADD COLUMN IF NOT EXISTS notice_period_days SMALLINT NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS current_card_no VARCHAR(64),
  ADD COLUMN IF NOT EXISTS geotagging_mode VARCHAR(28) NOT NULL DEFAULT 'geofence_only',
  ADD COLUMN IF NOT EXISTS pf_opted BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_esi_eligible BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_bonus_applicable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(24) NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) NOT NULL DEFAULT 'salary',
  ADD COLUMN IF NOT EXISTS offroll_approval_status VARCHAR(24) NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN IF NOT EXISTS offroll_rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS applied_for_resignation BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS resign_date DATE,
  ADD COLUMN IF NOT EXISTS last_working_day DATE,
  ADD COLUMN IF NOT EXISTS relieving_date DATE,
  ADD COLUMN IF NOT EXISTS exit_status_id UUID REFERENCES exit_statuses(id),
  ADD COLUMN IF NOT EXISTS resignation_reason_id UUID REFERENCES resignation_reasons(id),
  ADD COLUMN IF NOT EXISTS desirable_exit_status VARCHAR(20),
  ADD COLUMN IF NOT EXISTS is_voluntary_exit BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_rehireable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_alumni BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS absconded_date DATE,
  ADD COLUMN IF NOT EXISTS fnf_status VARCHAR(20) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS is_leadership BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS meta_values JSONB NOT NULL DEFAULT '{}';

ALTER TABLE employee_pii_vault
  ADD COLUMN IF NOT EXISTS name_on_aadhaar VARCHAR(200),
  ADD COLUMN IF NOT EXISTS aadhaar_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pan_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bank_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS bank_branch VARCHAR(120),
  ADD COLUMN IF NOT EXISTS name_as_per_bank VARCHAR(200),
  ADD COLUMN IF NOT EXISTS bank_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS uan_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS pf_number VARCHAR(40),
  ADD COLUMN IF NOT EXISTS esi_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS pran_number VARCHAR(24),
  ADD COLUMN IF NOT EXISTS passport_enc BYTEA,
  ADD COLUMN IF NOT EXISTS driving_license_enc BYTEA,
  ADD COLUMN IF NOT EXISTS face_embedding_enc BYTEA;

CREATE INDEX IF NOT EXISTS pii_vault_aadhaar_hash_idx ON employee_pii_vault(organization_id, aadhaar_hash);
CREATE INDEX IF NOT EXISTS pii_vault_pan_hash_idx ON employee_pii_vault(organization_id, pan_hash);

-- 6. M1 Employee 360 Sub-Tables
CREATE TABLE IF NOT EXISTS employee_family_nominees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  relation VARCHAR(40) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  dob DATE,
  gender VARCHAR(20),
  is_nominee BOOLEAN NOT NULL DEFAULT false,
  nominee_share_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  is_dependent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_qualifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  degree VARCHAR(120) NOT NULL,
  institution VARCHAR(180) NOT NULL,
  board_university VARCHAR(180),
  passing_year SMALLINT,
  percentage_or_cgpa VARCHAR(24),
  certificate_file_id UUID REFERENCES stored_files(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_experiences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  company_name VARCHAR(180) NOT NULL,
  designation VARCHAR(120) NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE,
  last_ctc NUMERIC(14,2),
  referee_name VARCHAR(120),
  referee_email VARCHAR(255),
  referee_phone VARCHAR(24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  document_type VARCHAR(48) NOT NULL,
  title VARCHAR(180) NOT NULL,
  file_id UUID REFERENCES stored_files(id),
  acknowledgement_required BOOLEAN NOT NULL DEFAULT false,
  signature_required BOOLEAN NOT NULL DEFAULT false,
  acknowledged BOOLEAN NOT NULL DEFAULT false,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_card_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  card_no VARCHAR(64) NOT NULL,
  normalized_card_no VARCHAR(64) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emp_card_hist_org_card_idx ON employee_card_history(organization_id, normalized_card_no);

-- 7. M1 Lifecycle Workflow Tables
CREATE TABLE IF NOT EXISTS employee_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category VARCHAR(20) NOT NULL DEFAULT 'permanent',
  from_location_id UUID REFERENCES locations(id),
  to_location_id UUID REFERENCES locations(id),
  from_department_id UUID REFERENCES departments(id),
  to_department_id UUID REFERENCES departments(id),
  from_designation_id UUID REFERENCES designations(id),
  to_designation_id UUID REFERENCES designations(id),
  from_reporting_manager_id UUID REFERENCES employees(id),
  new_reporting_manager_id UUID REFERENCES employees(id),
  from_date DATE NOT NULL,
  to_date DATE,
  allowance_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_approval',
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  confirmation_type VARCHAR(20) NOT NULL DEFAULT 'probation',
  due_date DATE NOT NULL,
  approval_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  confirmation_date DATE,
  is_extended BOOLEAN NOT NULL DEFAULT false,
  extended_by_days SMALLINT DEFAULT 0,
  rating NUMERIC(4,2),
  manager_feedback TEXT,
  hr_remark TEXT,
  recommended_by UUID REFERENCES users(id),
  confirmed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS promotion_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS promotion_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  name VARCHAR(140) NOT NULL,
  from_grade_id UUID REFERENCES grades(id),
  to_grade_id UUID REFERENCES grades(id),
  from_designation_id UUID REFERENCES designations(id),
  to_designation_id UUID REFERENCES designations(id),
  min_months_in_grade SMALLINT NOT NULL DEFAULT 12,
  min_assessment_score NUMERIC(5,2),
  require_no_active_pip BOOLEAN NOT NULL DEFAULT true,
  min_attendance_pct NUMERIC(5,2),
  trigger_action VARCHAR(24) NOT NULL DEFAULT 'create_request',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS promotion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  promotion_cycle_id UUID REFERENCES promotion_cycles(id),
  source VARCHAR(20) NOT NULL DEFAULT 'manual',
  current_designation_id UUID REFERENCES designations(id),
  current_grade_id UUID REFERENCES grades(id),
  target_designation_id UUID REFERENCES designations(id),
  target_grade_id UUID REFERENCES grades(id),
  justification TEXT NOT NULL,
  key_achievements TEXT,
  preferred_effective_date DATE NOT NULL,
  approved_effective_date DATE,
  status VARCHAR(24) NOT NULL DEFAULT 'submitted',
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pip_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL,
  improvement_goals TEXT NOT NULL,
  milestones JSONB NOT NULL DEFAULT '[]',
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  outcome VARCHAR(24),
  initiated_by UUID REFERENCES users(id),
  closed_by UUID REFERENCES users(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pip_timeline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  pip_case_id UUID NOT NULL REFERENCES pip_cases(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  event_type VARCHAR(32) NOT NULL,
  actor_user_id UUID REFERENCES users(id),
  notes TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resignations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  submitted_by UUID REFERENCES users(id),
  submitted_on_behalf BOOLEAN NOT NULL DEFAULT false,
  reason_id UUID REFERENCES resignation_reasons(id),
  comments TEXT,
  submission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  requested_relieving_date DATE NOT NULL,
  notice_period_days SMALLINT NOT NULL DEFAULT 30,
  minimum_relieving_date DATE NOT NULL,
  shortfall_days SMALLINT NOT NULL DEFAULT 0,
  last_working_day DATE NOT NULL,
  status VARCHAR(28) NOT NULL DEFAULT 'submitted',
  manager_reviewed_by UUID REFERENCES users(id),
  manager_comments TEXT,
  manager_reviewed_at TIMESTAMPTZ,
  hr_reviewed_by UUID REFERENCES users(id),
  hr_comments TEXT,
  hr_reviewed_at TIMESTAMPTZ,
  is_withdrawn BOOLEAN NOT NULL DEFAULT false,
  withdrawn_reason TEXT,
  desirable_status VARCHAR(20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS absconding_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  absence_start_date DATE NOT NULL,
  consecutive_absent_days INT NOT NULL DEFAULT 5,
  stage VARCHAR(28) NOT NULL DEFAULT 'detected',
  hr_decision VARCHAR(28) NOT NULL DEFAULT 'pending',
  hr_decision_by UUID REFERENCES users(id),
  hr_decision_remarks TEXT,
  last_working_day DATE,
  timeline JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_clearances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  resignation_id UUID REFERENCES resignations(id),
  status VARCHAR(24) NOT NULL DEFAULT 'in_progress',
  notice_period_resolution VARCHAR(24) NOT NULL DEFAULT 'full_served',
  fnf_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  fnf_recovery_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  fnf_recovery_remark TEXT,
  fnf_personal_email VARCHAR(255),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_clearance_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  clearance_id UUID NOT NULL REFERENCES employee_clearances(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  department_name VARCHAR(120) NOT NULL,
  reviewer_user_id UUID REFERENCES users(id),
  status VARCHAR(28) NOT NULL DEFAULT 'pending',
  recovery_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  remark TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS letter_issuances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  letter_template_id UUID REFERENCES letter_templates(id),
  letter_ref_no VARCHAR(64),
  letter_type VARCHAR(32) NOT NULL,
  title VARCHAR(200) NOT NULL,
  rendered_html TEXT NOT NULL,
  acknowledgement_required BOOLEAN NOT NULL DEFAULT true,
  signature_required BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(24) NOT NULL DEFAULT 'sent',
  acknowledged_at TIMESTAMPTZ,
  signature_text VARCHAR(200),
  issued_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 8. STRICT FORCE ROW LEVEL SECURITY ON ALL PHASE 1 TABLES
-- ============================================================================

-- 8.0 Allow self-service updates on an employee's own row (API whitelists
-- contact/emergency/address & resignation flags; strictly blocks rank escalation)
DROP POLICY IF EXISTS employees_isolation_update ON employees;
CREATE POLICY employees_isolation_update ON employees
  FOR UPDATE USING (
    organization_id = app_org_id()
    AND (
      id = app_employee_id()
      OR (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  )
  WITH CHECK (
    organization_id = app_org_id()
    AND (
      (id = app_employee_id() AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  );

-- 8a. Tenant-Scoped Master Tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'city_categories', 'cities', 'regions', 'areas', 'clusters', 'locations',
    'geo_fences', 'departments', 'sub_departments', 'department_function_heads',
    'bands', 'grades', 'designation_categories', 'designations', 'skills',
    'languages', 'employee_meta_fields', 'financial_years',
    'notice_period_masters', 'resignation_reasons', 'exit_statuses',
    'clearance_setups', 'letter_templates', 'contractors',
    'hr_policy_categories', 'hr_policies', 'promotion_cycles', 'promotion_rules'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant_iso ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_tenant_iso ON %I USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());',
      tbl, tbl
    );
  END LOOP;
END
$$;

-- 8b. Employee-Linked Sub-Tables & Lifecycle Tables
-- Inherits strict Tenant + 9-Tier Rank Ceiling + Geo/Subtree/Self scope via `employees` FORCE RLS!
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'employee_family_nominees', 'employee_qualifications', 'employee_experiences',
    'employee_documents', 'employee_card_history', 'employee_transfers',
    'employee_confirmations', 'promotion_requests', 'pip_cases',
    'pip_timeline_events', 'resignations', 'absconding_cases',
    'employee_clearances', 'employee_clearance_reviews', 'letter_issuances'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_read ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_insert ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_update ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_delete ON %I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY %I_read ON %I FOR SELECT USING (
        organization_id = app_org_id()
        AND (
          employee_id = app_employee_id()
          OR EXISTS (
            SELECT 1 FROM employees e
            WHERE e.id = %I.employee_id AND e.organization_id = app_org_id()
          )
        )
      );',
      tbl, tbl, tbl
    );

    EXECUTE format(
      'CREATE POLICY %I_insert ON %I FOR INSERT WITH CHECK (
        organization_id = app_org_id()
        AND (
          employee_id = app_employee_id()
          OR EXISTS (
            SELECT 1 FROM employees e
            WHERE e.id = %I.employee_id AND e.organization_id = app_org_id()
          )
        )
      );',
      tbl, tbl, tbl
    );

    EXECUTE format(
      'CREATE POLICY %I_update ON %I FOR UPDATE USING (
        organization_id = app_org_id()
        AND (
          employee_id = app_employee_id()
          OR EXISTS (
            SELECT 1 FROM employees e
            WHERE e.id = %I.employee_id AND e.organization_id = app_org_id()
          )
        )
      ) WITH CHECK (
        organization_id = app_org_id()
        AND (
          employee_id = app_employee_id()
          OR EXISTS (
            SELECT 1 FROM employees e
            WHERE e.id = %I.employee_id AND e.organization_id = app_org_id()
          )
        )
      );',
      tbl, tbl, tbl, tbl
    );

    EXECUTE format(
      'CREATE POLICY %I_delete ON %I FOR DELETE USING (
        organization_id = app_org_id()
        AND app_actor_rank() >= 5
        AND EXISTS (
          SELECT 1 FROM employees e
          WHERE e.id = %I.employee_id AND e.organization_id = app_org_id()
        )
      );',
      tbl, tbl, tbl
    );
  END LOOP;
END
$$;

-- 9. Least-Privilege Grants for Non-Superuser `hrms_app`
GRANT SELECT ON states TO hrms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  city_categories, cities, regions, areas, clusters, locations, geo_fences,
  departments, sub_departments, department_function_heads, bands, grades,
  designation_categories, designations, skills, languages, employee_meta_fields,
  financial_years, notice_period_masters, resignation_reasons, exit_statuses,
  clearance_setups, letter_templates, contractors, hr_policy_categories,
  hr_policies, employee_family_nominees, employee_qualifications,
  employee_experiences, employee_documents, employee_card_history,
  employee_transfers, employee_confirmations, promotion_cycles,
  promotion_rules, promotion_requests, pip_cases, pip_timeline_events,
  resignations, absconding_cases, employee_clearances,
  employee_clearance_reviews, letter_issuances
TO hrms_app;
