-- ============================================================================
-- HRMS v2 — Phase 0 Foundation Migration (PostgreSQL 16 + ltree + FORCE RLS)
-- Idempotent DDL + Non-Superuser Application Role + Immutable Audit Logs
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS ltree;

-- 1. Create strict non-superuser, NOBYPASSRLS application database role
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app') THEN
    CREATE ROLE hrms_app LOGIN PASSWORD 'hrms_app_dev_password'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- 2. Core Platform Tables
CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  legal_name VARCHAR(200) NOT NULL,
  domains TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  base_currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  default_timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  payroll_cycle_start_day SMALLINT NOT NULL DEFAULT 1,
  payroll_cycle_end_day SMALLINT NOT NULL DEFAULT 31,
  employee_code_prefix VARCHAR(16) NOT NULL DEFAULT 'EMP',
  brand_theme JSONB NOT NULL DEFAULT '{"primaryHex":"#2563EB","accentHex":"#0F172A","darkModeDefault":false}',
  hierarchy_labels JSONB NOT NULL DEFAULT '{"region":"Region","area":"Area","cluster":"Cluster","location":"Location"}',
  feature_flags JSONB NOT NULL DEFAULT '{"biometricSync":true,"facePunch":true,"reimbursements":true,"incomeTax":true,"recruitment":true,"offroll":true,"aiAts":false,"bgv":false}',
  policy_settings JSONB NOT NULL DEFAULT '{"idleTimeoutMins":15,"salaryApprovalRequired":true,"applicantSignatureRequired":true,"salaryDecimalPlaces":0,"faceMatchThreshold":0.6,"livenessTtlMs":120000,"defaultNoticePeriodDays":30,"reapplyRestrictionMonths":6}',
  notification_config JSONB NOT NULL DEFAULT '{}',
  integration_credentials_enc BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  email VARCHAR(255) NOT NULL UNIQUE,
  mobile_number VARCHAR(20),
  password_hash TEXT NOT NULL,
  password_history_hashes TEXT[] NOT NULL DEFAULT '{}',
  full_name VARCHAR(200) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  email_verified BOOLEAN NOT NULL DEFAULT false,
  mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  mfa_secret_enc BYTEA,
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  failed_login_attempts SMALLINT NOT NULL DEFAULT 0,
  login_locked_until TIMESTAMPTZ,
  perm_version INT NOT NULL DEFAULT 1,
  is_platform_super_admin BOOLEAN NOT NULL DEFAULT false,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS users_org_idx ON users(organization_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL,
  refresh_token_hash VARCHAR(128) NOT NULL UNIQUE,
  device_fingerprint VARCHAR(256),
  ip_address VARCHAR(64),
  user_agent TEXT,
  mfa_verified BOOLEAN NOT NULL DEFAULT false,
  is_revoked BOOLEAN NOT NULL DEFAULT false,
  revoked_reason VARCHAR(120),
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_family_idx ON auth_sessions(family_id);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  rank_level SMALLINT NOT NULL CHECK (rank_level BETWEEN 0 AND 8),
  can_view_confidential_comp BOOLEAN NOT NULL DEFAULT false,
  is_system BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) NOT NULL UNIQUE,
  module VARCHAR(32) NOT NULL,
  resource VARCHAR(48) NOT NULL,
  action VARCHAR(24) NOT NULL,
  min_rank SMALLINT NOT NULL DEFAULT 0,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS user_geo_scopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_type VARCHAR(24) NOT NULL,
  scope_entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_geo_scopes_user_idx ON user_geo_scopes(organization_id, user_id);

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID REFERENCES users(id),
  employee_code VARCHAR(40) NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  work_email VARCHAR(255),
  employee_status VARCHAR(24) NOT NULL DEFAULT 'active',
  location_id UUID,
  department_id UUID,
  reporting_manager_id UUID REFERENCES employees(id),
  org_path LTREE NOT NULL DEFAULT 'root',
  sensitivity_rank SMALLINT NOT NULL DEFAULT 1 CHECK (sensitivity_rank BETWEEN 0 AND 8),
  is_confidential_comp BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(organization_id, employee_code)
);
CREATE INDEX IF NOT EXISTS employees_org_loc_idx ON employees(organization_id, location_id);
CREATE INDEX IF NOT EXISTS employees_org_path_gist_idx ON employees USING GIST (org_path);

CREATE TABLE IF NOT EXISTS employee_pii_vault (
  employee_id UUID PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  aadhaar_enc BYTEA,
  aadhaar_hash VARCHAR(64),
  aadhaar_last4 VARCHAR(4),
  pan_enc BYTEA,
  pan_hash VARCHAR(64),
  pan_masked VARCHAR(16),
  bank_account_enc BYTEA,
  bank_account_last4 VARCHAR(4),
  bank_ifsc VARCHAR(16),
  encryption_key_version VARCHAR(32) NOT NULL DEFAULT 'v1',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payroll_run_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  employee_id UUID NOT NULL REFERENCES employees(id),
  year SMALLINT NOT NULL,
  month SMALLINT NOT NULL CHECK (month BETWEEN 1 AND 12),
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  total_earnings NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_deductions NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  net_pay NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, employee_id, year, month)
);

CREATE TABLE IF NOT EXISTS tenant_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  sequence_key VARCHAR(48) NOT NULL,
  prefix VARCHAR(32) NOT NULL,
  current_value BIGINT NOT NULL DEFAULT 0,
  padding SMALLINT NOT NULL DEFAULT 4,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id, sequence_key, prefix)
);

CREATE TABLE IF NOT EXISTS stored_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  s3_key TEXT NOT NULL UNIQUE,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL,
  sha256 VARCHAR(64),
  scan_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  owner_user_id UUID REFERENCES users(id),
  entity_type VARCHAR(64),
  entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  queue_name VARCHAR(64) NOT NULL,
  job_type VARCHAR(64) NOT NULL,
  bullmq_job_id VARCHAR(128),
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  total_items INT NOT NULL DEFAULT 0,
  processed_items INT NOT NULL DEFAULT 0,
  failed_items INT NOT NULL DEFAULT 0,
  error_samples JSONB NOT NULL DEFAULT '[]',
  requested_by UUID REFERENCES users(id),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_type VARCHAR(64) NOT NULL,
  file_id UUID REFERENCES stored_files(id),
  stage VARCHAR(24) NOT NULL DEFAULT 'uploaded',
  total_rows INT NOT NULL DEFAULT 0,
  valid_rows INT NOT NULL DEFAULT 0,
  error_rows INT NOT NULL DEFAULT 0,
  requested_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS import_batch_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  batch_id UUID NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  row_number INT NOT NULL,
  column_name VARCHAR(100),
  error_message TEXT NOT NULL,
  raw_row JSONB
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  action_url VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS security_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_id UUID,
  impersonated_user_id UUID,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(128),
  http_status SMALLINT NOT NULL DEFAULT 200,
  ip_address VARCHAR(64),
  reason TEXT,
  diff_json JSONB,
  prev_row_hash VARCHAR(64) NOT NULL,
  row_hash VARCHAR(64) NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_org_time_idx ON security_audit_logs(organization_id, occurred_at);

-- 3. Helper functions for reading per-transaction SET LOCAL security context cleanly
CREATE OR REPLACE FUNCTION app_org_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.org_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_employee_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.employee_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_actor_rank() RETURNS INT AS $$
  SELECT COALESCE(NULLIF(current_setting('app.actor_rank', true), '')::int, -1);
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_scope_type() RETURNS TEXT AS $$
  SELECT COALESCE(current_setting('app.scope_type', true), 'SELF');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_actor_org_path() RETURNS LTREE AS $$
  SELECT NULLIF(current_setting('app.actor_org_path', true), '')::ltree;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_allowed_loc_ids() RETURNS UUID[] AS $$
  SELECT CASE
    WHEN COALESCE(current_setting('app.allowed_loc_ids', true), '') = '' THEN ARRAY[]::uuid[]
    ELSE string_to_array(current_setting('app.allowed_loc_ids', true), ',')::uuid[]
  END;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_can_exec_comp() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.can_exec_comp', true), 'false') = 'true';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_auth_lookup() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.auth_lookup', true), 'false') = 'true';
$$ LANGUAGE sql STABLE;

-- 4. FORCE ROW LEVEL SECURITY POLICIES
-- 4a. Tenant-scoped core tables
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS roles_tenant_isolation ON roles;
CREATE POLICY roles_tenant_isolation ON roles
  USING (organization_id = app_org_id() OR app_is_auth_lookup())
  WITH CHECK (organization_id = app_org_id());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_tenant_isolation ON users;
CREATE POLICY users_tenant_isolation ON users
  USING (organization_id = app_org_id() OR app_is_auth_lookup())
  WITH CHECK (organization_id = app_org_id() OR app_is_auth_lookup());

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS auth_sessions_tenant_isolation ON auth_sessions;
CREATE POLICY auth_sessions_tenant_isolation ON auth_sessions
  USING (organization_id = app_org_id() OR app_is_auth_lookup())
  WITH CHECK (organization_id = app_org_id() OR app_is_auth_lookup());

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_roles_tenant_isolation ON user_roles;
CREATE POLICY user_roles_tenant_isolation ON user_roles
  USING (organization_id = app_org_id() OR app_is_auth_lookup())
  WITH CHECK (organization_id = app_org_id());

ALTER TABLE user_geo_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_geo_scopes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_geo_scopes_tenant_isolation ON user_geo_scopes;
CREATE POLICY user_geo_scopes_tenant_isolation ON user_geo_scopes
  USING (organization_id = app_org_id() OR app_is_auth_lookup())
  WITH CHECK (organization_id = app_org_id());

-- 4b. EMPLOYEES — Strict Tenant + Self + 9-Tier Rank Ceiling + Subtree/Geo Scope
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS employees_isolation_read ON employees;
CREATE POLICY employees_isolation_read ON employees
  FOR SELECT USING (
    app_is_auth_lookup()
    OR (
      organization_id = app_org_id()
      AND deleted_at IS NULL
      AND (
        -- Own record always visible
        id = app_employee_id()
        -- Org Admin (L7) / Super Admin (L8) within rank ceiling
        OR (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
        -- Operational & Managerial Roles (L2-L6): STRICTLY lower target rank (< actor_rank)
        OR (
          sensitivity_rank < app_actor_rank()
          AND (
            app_scope_type() = 'ORG'
            OR (
              app_scope_type() = 'SUBTREE'
              AND app_actor_org_path() IS NOT NULL
              AND org_path <@ app_actor_org_path()
            )
            OR (
              app_scope_type() IN ('LOCATION', 'CLUSTER', 'AREA', 'REGION')
              AND location_id = ANY(app_allowed_loc_ids())
            )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS employees_isolation_write ON employees;
DROP POLICY IF EXISTS employees_isolation_insert ON employees;
DROP POLICY IF EXISTS employees_isolation_update ON employees;
DROP POLICY IF EXISTS employees_isolation_delete ON employees;

CREATE POLICY employees_isolation_insert ON employees
  FOR INSERT WITH CHECK (
    organization_id = app_org_id()
    AND (
      (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  );

CREATE POLICY employees_isolation_update ON employees
  FOR UPDATE USING (
    organization_id = app_org_id()
    AND (
      (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  )
  WITH CHECK (
    organization_id = app_org_id()
    AND (
      (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  );

CREATE POLICY employees_isolation_delete ON employees
  FOR DELETE USING (
    organization_id = app_org_id()
    AND (
      (app_actor_rank() >= 7 AND sensitivity_rank <= app_actor_rank())
      OR (app_actor_rank() >= 5 AND sensitivity_rank < app_actor_rank())
    )
  );

-- 4c. EMPLOYEE PII VAULT — Mirrors strict Rank Ceiling & Tenant Isolation
ALTER TABLE employee_pii_vault ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_pii_vault FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pii_vault_isolation ON employee_pii_vault;
CREATE POLICY pii_vault_isolation ON employee_pii_vault
  USING (
    organization_id = app_org_id()
    AND (
      employee_id = app_employee_id()
      OR EXISTS (
        SELECT 1 FROM employees e
        WHERE e.id = employee_pii_vault.employee_id
          AND e.organization_id = app_org_id()
          AND (
            (app_actor_rank() >= 7 AND e.sensitivity_rank <= app_actor_rank())
            OR (app_actor_rank() >= 5 AND e.sensitivity_rank < app_actor_rank())
          )
      )
    )
  )
  WITH CHECK (
    organization_id = app_org_id()
    AND (
      employee_id = app_employee_id()
      OR EXISTS (
        SELECT 1 FROM employees e
        WHERE e.id = employee_pii_vault.employee_id
          AND e.organization_id = app_org_id()
          AND (
            (app_actor_rank() >= 7 AND e.sensitivity_rank <= app_actor_rank())
            OR (app_actor_rank() >= 5 AND e.sensitivity_rank < app_actor_rank())
          )
      )
    )
  );

-- 4d. PAYROLL_RUN_ITEMS — Tenant + Self (finalized/paid ONLY!) + L6+ + Executive Comp Shield
ALTER TABLE payroll_run_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_run_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_items_isolation_read ON payroll_run_items;
CREATE POLICY payroll_items_isolation_read ON payroll_run_items
  FOR SELECT USING (
    organization_id = app_org_id()
    AND (
      -- Self can ONLY read own finalized or paid slips (never draft/hold)
      (employee_id = app_employee_id() AND status IN ('finalized', 'paid'))
      OR (
        app_actor_rank() >= 6
        AND EXISTS (
          SELECT 1 FROM employees e
          WHERE e.id = payroll_run_items.employee_id
            AND e.organization_id = payroll_run_items.organization_id
            AND (
              (app_actor_rank() = 6 AND e.sensitivity_rank < 6 AND e.is_confidential_comp = false)
              OR (
                app_actor_rank() >= 7
                AND e.sensitivity_rank <= app_actor_rank()
                AND (e.is_confidential_comp = false OR app_can_exec_comp())
              )
            )
        )
      )
    )
  );

DROP POLICY IF EXISTS payroll_items_isolation_write ON payroll_run_items;
DROP POLICY IF EXISTS payroll_items_isolation_insert ON payroll_run_items;
DROP POLICY IF EXISTS payroll_items_isolation_update ON payroll_run_items;
DROP POLICY IF EXISTS payroll_items_isolation_delete ON payroll_run_items;

CREATE POLICY payroll_items_isolation_insert ON payroll_run_items
  FOR INSERT WITH CHECK (
    organization_id = app_org_id()
    AND app_actor_rank() >= 6
    AND EXISTS (
      SELECT 1 FROM employees e
      WHERE e.id = payroll_run_items.employee_id
        AND e.organization_id = app_org_id()
        AND (
          (app_actor_rank() = 6 AND e.sensitivity_rank < 6 AND e.is_confidential_comp = false)
          OR (
            app_actor_rank() >= 7
            AND e.sensitivity_rank <= app_actor_rank()
            AND (e.is_confidential_comp = false OR app_can_exec_comp())
          )
        )
    )
  );

CREATE POLICY payroll_items_isolation_update ON payroll_run_items
  FOR UPDATE USING (
    organization_id = app_org_id()
    AND app_actor_rank() >= 6
    AND EXISTS (
      SELECT 1 FROM employees e
      WHERE e.id = payroll_run_items.employee_id
        AND e.organization_id = payroll_run_items.organization_id
        AND (
          (app_actor_rank() = 6 AND e.sensitivity_rank < 6 AND e.is_confidential_comp = false)
          OR (
            app_actor_rank() >= 7
            AND e.sensitivity_rank <= app_actor_rank()
            AND (e.is_confidential_comp = false OR app_can_exec_comp())
          )
        )
    )
  )
  WITH CHECK (
    organization_id = app_org_id()
    AND app_actor_rank() >= 6
    AND EXISTS (
      SELECT 1 FROM employees e
      WHERE e.id = payroll_run_items.employee_id
        AND e.organization_id = app_org_id()
        AND (
          (app_actor_rank() = 6 AND e.sensitivity_rank < 6 AND e.is_confidential_comp = false)
          OR (
            app_actor_rank() >= 7
            AND e.sensitivity_rank <= app_actor_rank()
            AND (e.is_confidential_comp = false OR app_can_exec_comp())
          )
        )
    )
  );

CREATE POLICY payroll_items_isolation_delete ON payroll_run_items
  FOR DELETE USING (
    organization_id = app_org_id()
    AND app_actor_rank() >= 6
    AND EXISTS (
      SELECT 1 FROM employees e
      WHERE e.id = payroll_run_items.employee_id
        AND e.organization_id = payroll_run_items.organization_id
        AND (
          (app_actor_rank() = 6 AND e.sensitivity_rank < 6 AND e.is_confidential_comp = false)
          OR (
            app_actor_rank() >= 7
            AND e.sensitivity_rank <= app_actor_rank()
            AND (e.is_confidential_comp = false OR app_can_exec_comp())
          )
        )
    )
  );

-- 4e. Remaining tenant tables
ALTER TABLE tenant_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_sequences FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_sequences_iso ON tenant_sequences;
CREATE POLICY tenant_sequences_iso ON tenant_sequences
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());

ALTER TABLE stored_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE stored_files FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stored_files_iso ON stored_files;
CREATE POLICY stored_files_iso ON stored_files
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());

ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS background_jobs_iso ON background_jobs;
CREATE POLICY background_jobs_iso ON background_jobs
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());

ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS import_batches_iso ON import_batches;
CREATE POLICY import_batches_iso ON import_batches
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());

ALTER TABLE import_batch_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batch_errors FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS import_batch_errors_iso ON import_batch_errors;
CREATE POLICY import_batch_errors_iso ON import_batch_errors
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_iso ON notifications;
CREATE POLICY notifications_iso ON notifications
  USING (organization_id = app_org_id() AND user_id = app_user_id())
  WITH CHECK (organization_id = app_org_id());

ALTER TABLE security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_iso ON security_audit_logs;
CREATE POLICY audit_logs_iso ON security_audit_logs
  USING (organization_id = app_org_id())
  WITH CHECK (organization_id = app_org_id());

-- 5. Least-Privilege Grants for hrms_app (Immutable audit logs: NO UPDATE/DELETE!)
GRANT USAGE ON SCHEMA public TO hrms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  organizations, users, auth_sessions, roles, permissions, role_permissions,
  user_roles, user_geo_scopes, employees, employee_pii_vault, payroll_run_items,
  tenant_sequences, stored_files, background_jobs, import_batches,
  import_batch_errors, notifications
TO hrms_app;

REVOKE ALL ON security_audit_logs FROM hrms_app;
GRANT SELECT, INSERT ON security_audit_logs TO hrms_app;
