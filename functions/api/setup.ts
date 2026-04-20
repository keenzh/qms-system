// Database Setup Function - Cloudflare Pages Function
// Creates required Supabase tables for the Quality Notice system
//
// REQUIRES: SUPABASE_ACCESS_TOKEN env var (Supabase Dashboard personal access token, format: sbp_xxx)
// This is NOT the same as the service_role key. Create one at:
// https://supabase.com/dashboard/account/tokens

import type { Env } from './_utils';
import { corsHeaders } from './_utils';

const SUPABASE_PROJECT_REF = 'axyzbukujktgygdrqhhl';
const MANAGEMENT_API_BASE = 'https://api.supabase.com';

/** The DDL SQL to create the optimization tables */
const OPTIMIZATION_SQL = `-- 1. 质量指标追踪
CREATE TABLE IF NOT EXISTS quality_indicators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period TEXT NOT NULL,
  division_id UUID,
  division_name TEXT,
  project_id UUID,
  project_name TEXT,
  indicator_type TEXT NOT NULL CHECK (indicator_type IN ('notice_count', 'issue_count', 'rectification_rate', 'overdue_rate', 'repeat_rate')),
  indicator_value NUMERIC NOT NULL,
  target_value NUMERIC,
  unit TEXT NOT NULL DEFAULT '份',
  trend TEXT NOT NULL DEFAULT 'stable' CHECK (trend IN ('up', 'down', 'stable')),
  trend_change NUMERIC,
  calculated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 整改闭环跟踪
CREATE TABLE IF NOT EXISTS improvement_tracking (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notice_id UUID NOT NULL REFERENCES quality_notices(id) ON DELETE CASCADE,
  issue_id UUID NOT NULL REFERENCES quality_notice_issues(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'submitted', 'verified', 'rejected', 'closed')),
  assigned_to TEXT,
  deadline DATE,
  submitted_at TIMESTAMPTZ,
  submitted_by TEXT,
  submission_description TEXT,
  submission_photos TEXT[] DEFAULT '{}',
  verified_at TIMESTAMPTZ,
  verified_by TEXT,
  verification_result TEXT CHECK (verification_result IN ('pass', 'fail')),
  verification_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (issue_id)
);

-- 3. 分析报告存档
CREATE TABLE IF NOT EXISTS analysis_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period TEXT NOT NULL,
  report_type TEXT NOT NULL CHECK (report_type IN ('monthly', 'quarterly', 'special')),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  summary_data JSONB NOT NULL DEFAULT '{}',
  charts_data JSONB NOT NULL DEFAULT '{}',
  generated_by TEXT,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_quality_indicators_period ON quality_indicators(period DESC);
CREATE INDEX IF NOT EXISTS idx_quality_indicators_type ON quality_indicators(indicator_type);
CREATE INDEX IF NOT EXISTS idx_quality_indicators_division ON quality_indicators(division_id) WHERE division_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_quality_indicators_project ON quality_indicators(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_quality_indicators_period_type ON quality_indicators(period, indicator_type);
CREATE INDEX IF NOT EXISTS idx_improvement_tracking_notice ON improvement_tracking(notice_id);
CREATE INDEX IF NOT EXISTS idx_improvement_tracking_issue ON improvement_tracking(issue_id);
CREATE INDEX IF NOT EXISTS idx_improvement_tracking_status ON improvement_tracking(status);
CREATE INDEX IF NOT EXISTS idx_improvement_tracking_deadline ON improvement_tracking(deadline) WHERE deadline IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_improvement_tracking_notice_status ON improvement_tracking(notice_id, status);
CREATE INDEX IF NOT EXISTS idx_analysis_reports_period ON analysis_reports(period DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_reports_type ON analysis_reports(report_type);
CREATE INDEX IF NOT EXISTS idx_analysis_reports_period_type ON analysis_reports(period, report_type);
CREATE INDEX IF NOT EXISTS idx_analysis_reports_published ON analysis_reports(published) WHERE published = TRUE;

-- RLS
ALTER TABLE quality_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE improvement_tracking ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role full access on quality_indicators" ON quality_indicators FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on improvement_tracking" ON improvement_tracking FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on analysis_reports" ON analysis_reports FOR ALL USING (true) WITH CHECK (true);

-- Triggers
DROP TRIGGER IF EXISTS update_quality_indicators_updated_at ON quality_indicators;
CREATE TRIGGER update_quality_indicators_updated_at BEFORE UPDATE ON quality_indicators FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_improvement_tracking_updated_at ON improvement_tracking;
CREATE TRIGGER update_improvement_tracking_updated_at BEFORE UPDATE ON improvement_tracking FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_analysis_reports_updated_at ON analysis_reports;
CREATE TRIGGER update_analysis_reports_updated_at BEFORE UPDATE ON analysis_reports FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- View
CREATE OR REPLACE VIEW v_notice_tracking_summary AS
SELECT n.id AS notice_id, n.status AS notice_status,
  COUNT(t.id) AS total_issues,
  COUNT(t.id) FILTER (WHERE t.status IN ('verified', 'closed')) AS completed_count,
  COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'in_progress')) AS pending_count,
  COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'in_progress') AND t.deadline < CURRENT_DATE) AS overdue_count,
  ROUND(CASE WHEN COUNT(t.id) > 0 THEN COUNT(t.id) FILTER (WHERE t.status IN ('verified', 'closed'))::NUMERIC / COUNT(t.id) * 100 ELSE 0 END, 1) AS rectification_rate
FROM quality_notices n LEFT JOIN improvement_tracking t ON t.notice_id = n.id GROUP BY n.id, n.status;`;

/** The DDL SQL to create the required tables */
const SETUP_SQL = `-- 1. Sub-project categories (GB 55032-2022)
CREATE TABLE IF NOT EXISTS sub_project_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES sub_project_categories(id) ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK (level IN (1, 2, 3)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- 2. Quality rectification notices
CREATE TABLE IF NOT EXISTS quality_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  basic_info JSONB NOT NULL DEFAULT '{}',
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  project_name TEXT,
  division_id UUID REFERENCES divisions(id) ON DELETE SET NULL,
  division_name TEXT,
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  sub_project_category_id UUID REFERENCES sub_project_categories(id) ON DELETE SET NULL,
  sub_project_category_name TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'acknowledged', 'completed', 'archived')),
  sent_at TIMESTAMPTZ,
  sent_to TEXT[],
  issue_count INTEGER DEFAULT 0,
  created_by UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Quality notice issue details
CREATE TABLE IF NOT EXISTS quality_notice_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notice_id UUID NOT NULL REFERENCES quality_notices(id) ON DELETE CASCADE,
  issue_number INTEGER NOT NULL,
  description TEXT NOT NULL,
  category_id UUID REFERENCES sub_project_categories(id) ON DELETE SET NULL,
  category_name TEXT,
  sub_category_id UUID REFERENCES sub_project_categories(id) ON DELETE SET NULL,
  sub_category_name TEXT,
  rectification_requirement TEXT,
  deadline DATE,
  photo_urls TEXT[] DEFAULT '{}',
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Email sending logs
CREATE TABLE IF NOT EXISTS email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notice_id UUID REFERENCES quality_notices(id) ON DELETE CASCADE,
  recipients TEXT[] NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  error TEXT,
  provider TEXT DEFAULT 'wework',
  sent_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_quality_notices_project ON quality_notices(project_id);
CREATE INDEX IF NOT EXISTS idx_quality_notices_division ON quality_notices(division_id);
CREATE INDEX IF NOT EXISTS idx_quality_notices_status ON quality_notices(status);
CREATE INDEX IF NOT EXISTS idx_quality_notices_created ON quality_notices(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quality_notice_issues_notice ON quality_notice_issues(notice_id);
CREATE INDEX IF NOT EXISTS idx_quality_notice_issues_category ON quality_notice_issues(category_id);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON sub_project_categories(parent_id);
CREATE INDEX IF NOT EXISTS idx_categories_level ON sub_project_categories(level);
CREATE INDEX IF NOT EXISTS idx_email_logs_notice ON email_logs(notice_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_sent ON email_logs(sent_at DESC);

-- RLS
ALTER TABLE sub_project_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE quality_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE quality_notice_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;

-- Service role full access policies
CREATE POLICY "Service role full access on sub_project_categories" ON sub_project_categories FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on quality_notices" ON quality_notices FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on quality_notice_issues" ON quality_notice_issues FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on email_logs" ON email_logs FOR ALL USING (true) WITH CHECK (true);

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_quality_notices_updated_at ON quality_notices;
CREATE TRIGGER update_quality_notices_updated_at
  BEFORE UPDATE ON quality_notices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_quality_notice_issues_updated_at ON quality_notice_issues;
CREATE TRIGGER update_quality_notice_issues_updated_at
  BEFORE UPDATE ON quality_notice_issues
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`;

/** The DDL SQL to create the staff table */
const STAFF_SQL = `CREATE TABLE IF NOT EXISTS staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  employee_id TEXT UNIQUE,
  position TEXT,
  title TEXT,
  department TEXT,
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  division_id UUID REFERENCES divisions(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  phone TEXT,
  email TEXT,
  role TEXT DEFAULT 'staff',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_division ON staff(division_id);
CREATE INDEX IF NOT EXISTS idx_staff_project ON staff(project_id);
CREATE INDEX IF NOT EXISTS idx_staff_organization ON staff(organization_id);
CREATE INDEX IF NOT EXISTS idx_staff_role ON staff(role);
CREATE INDEX IF NOT EXISTS idx_staff_active ON staff(is_active);
CREATE INDEX IF NOT EXISTS idx_staff_name ON staff(name);
CREATE INDEX IF NOT EXISTS idx_staff_employee ON staff(employee_id);

ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role full access on staff" ON staff FOR ALL USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS update_staff_updated_at ON staff;
CREATE TRIGGER update_staff_updated_at BEFORE UPDATE ON staff FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`;

interface SetupResult {
  success: boolean;
  message: string;
  attempts: Array<{
    method: string;
    success: boolean;
    error?: string;
    details?: string;
  }>;
  tables_created?: string[];
}

/**
 * Attempt 1: Supabase Management API
 * Endpoint: POST /v1/projects/{ref}/database/query
 * Requires: Supabase Dashboard personal access token (sbp_xxx format)
 */
async function tryManagementApi(accessToken: string): Promise<{ success: boolean; error?: string; details?: string }> {
  const url = `${MANAGEMENT_API_BASE}/v1/projects/${SUPABASE_PROJECT_REF}/database/query`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: SETUP_SQL }),
  });

  if (response.ok) {
    const data = await response.json();
    return { success: true, details: JSON.stringify(data) };
  }

  const errorBody = await response.text();
  return {
    success: false,
    error: `HTTP ${response.status}`,
    details: errorBody,
  };
}

/**
 * Attempt 2: Verify tables exist via REST API (read-only check)
 */
async function verifyTablesViaRest(env: Env, tables?: string[]): Promise<{ success: boolean; tables: string[]; errors: string[] }> {
  const tableList = tables || ['sub_project_categories', 'quality_notices', 'quality_notice_issues', 'email_logs'];
  const existing: string[] = [];
  const errors: string[] = [];

  for (const table of tables) {
    try {
      const url = `${env.SUPABASE_URL?.replace(/\/+$/, '')}/rest/v1/${table}?select=id&limit=1`;
      const response = await fetch(url, {
        headers: {
          'apikey': env.SUPABASE_SERVICE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
        },
      });

      if (response.ok) {
        existing.push(table);
      } else {
        errors.push(`${table}: HTTP ${response.status}`);
      }
    } catch (e) {
      errors.push(`${table}: ${(e as Error).message}`);
    }
  }

  return {
    success: existing.length === tables.length,
    tables: existing,
    errors,
  };
}

// ==================== POST: Execute database setup ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context;
  const attempts: SetupResult['attempts'] = [];

  // Parse request body for optional overrides
  let body: { access_token?: string; sql?: string; verify_only?: boolean; setup_optimization?: boolean; setup_staff?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    // Empty body is fine
  }

  const setupOptimization = body.setup_optimization || false;
  const setupStaff = body.setup_staff || false;
  const sql = body.sql || (setupStaff ? STAFF_SQL : setupOptimization ? OPTIMIZATION_SQL : SETUP_SQL);
  const accessToken = body.access_token || env.SUPABASE_ACCESS_TOKEN;
  const verifyOnly = body.verify_only || false;

  const optTables = ['quality_indicators', 'improvement_tracking', 'analysis_reports'];
  const staffTables = ['staff'];
  const baseTables = ['sub_project_categories', 'quality_notices', 'quality_notice_issues', 'email_logs'];
  const tablesToVerify = setupStaff ? staffTables : setupOptimization ? optTables : baseTables;

  // Step 1: Check if tables already exist via REST API
  const restCheck = await verifyTablesViaRest(env, tablesToVerify);
  attempts.push({
    method: `REST API table verification (${setupStaff ? 'staff' : setupOptimization ? 'optimization' : 'base'} tables)`,
    success: restCheck.success,
    details: restCheck.success
      ? `All tables exist: ${restCheck.tables.join(', ')}`
      : `Missing tables. Existing: [${restCheck.tables.join(', ')}]. Errors: ${restCheck.errors.join('; ')}`,
  });

  if (restCheck.success) {
    return new Response(JSON.stringify({
      success: true,
      message: setupOptimization
        ? 'All optimization tables already exist in the database'
        : 'All required tables already exist in the database',
      tables_created: restCheck.tables,
      attempts,
    } satisfies SetupResult), {
      status: 200,
      headers: { ...corsHeaders() },
    });
  }

  if (verifyOnly) {
    return new Response(JSON.stringify({
      success: false,
      message: `Tables not yet created. ${restCheck.tables.length}/4 tables exist.`,
      tables_created: restCheck.tables,
      attempts,
    } satisfies SetupResult), {
      status: 200,
      headers: { ...corsHeaders() },
    });
  }

  // Step 2: Try Supabase Management API
  if (accessToken) {
    const mgmtResult = await tryManagementApi(accessToken);
    attempts.push({
      method: 'Supabase Management API (/v1/projects/{ref}/database/query)',
      success: mgmtResult.success,
      error: mgmtResult.error,
      details: mgmtResult.details,
    });
  } else {
    attempts.push({
      method: 'Supabase Management API',
      success: false,
      error: 'No SUPABASE_ACCESS_TOKEN provided. Need a Supabase Dashboard personal access token (format: sbp_xxx). Create one at https://supabase.com/dashboard/account/tokens',
    });
  }

  // Step 3: Verify again if Management API succeeded
  if (attempts[attempts.length - 1].success) {
    const finalCheck = await verifyTablesViaRest(env);
    return new Response(JSON.stringify({
      success: finalCheck.success,
      message: finalCheck.success
        ? 'Database setup completed successfully'
        : 'Management API reported success but tables verification failed',
      tables_created: finalCheck.tables,
      attempts,
    } satisfies SetupResult), {
      status: finalCheck.success ? 200 : 500,
      headers: { ...corsHeaders() },
    });
  }

  // All attempts failed
  return new Response(JSON.stringify({
    success: false,
    message: 'Could not create database tables. See attempts for details.',
    attempts,
    instructions: {
      option_1: 'Provide SUPABASE_ACCESS_TOKEN (Supabase Dashboard personal access token) as Cloudflare secret, then re-run setup',
      option_2: 'Use Supabase Dashboard SQL Editor (https://supabase.com/dashboard/project/axyzbukujktgygdrqhhl/sql) to run the SQL manually',
      option_3: 'Use Supabase CLI: supabase login (with dashboard token) && supabase link && supabase db push',
    },
  } satisfies SetupResult & { instructions: Record<string, string> }), {
    status: 500,
    headers: { ...corsHeaders() },
  });
};

// ==================== GET: Check table status ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;
  const restCheck = await verifyTablesViaRest(env);

  return new Response(JSON.stringify({
    success: restCheck.success,
    message: restCheck.success
      ? 'All 4 required tables exist'
      : `${restCheck.tables.length}/4 tables exist`,
    tables: restCheck.tables,
    missing: ['sub_project_categories', 'quality_notices', 'quality_notice_issues', 'email_logs'].filter(t => !restCheck.tables.includes(t)),
    errors: restCheck.errors,
  }), {
    status: 200,
    headers: { ...corsHeaders() },
  });
};

// ==================== OPTIONS: CORS preflight ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
