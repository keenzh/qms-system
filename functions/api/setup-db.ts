import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse } from './_utils';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env } = context;
    
    // Get the database password from request body or env
    const body = await context.request.json() as { password?: string };
    const dbPassword = body.password || env.DATABASE_PASSWORD || '';
    
    if (!dbPassword) {
      return errorResponse('Database password is required. Pass it in the body as { "password": "..." }', 400);
    }

    // Connect to Supabase via pg (available in Cloudflare Workers via Hyperdrive or direct)
    // Use the pg-compatible connection
    const supabaseUrl = env.SUPABASE_URL?.replace(/\/+$/, '') || '';
    const projectRef = supabaseUrl.replace('https://', '').split('.')[0];
    
    // SQL statements to execute
    const sqlStatements = `
-- 1. 分部分项工程分类
CREATE TABLE IF NOT EXISTS sub_project_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES sub_project_categories(id) ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK (level IN (1, 2, 3)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- 2. 质量整改通知单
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

-- 3. 质量整改通知单问题明细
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

-- 4. 邮件发送记录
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

CREATE POLICY "Service role full access on sub_project_categories" ON sub_project_categories FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on quality_notices" ON quality_notices FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on quality_notice_issues" ON quality_notice_issues FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on email_logs" ON email_logs FOR ALL USING (true) WITH CHECK (true);

-- Updated_at trigger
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
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
`;

    // Execute SQL via Supabase Management API
    const managementToken = env.SUPABASE_ACCESS_TOKEN;
    
    if (managementToken) {
      // Use Management API
      const mgmtUrl = `https://api.supabase.com/v1/projects/${projectRef}/database/query`;
      const resp = await fetch(mgmtUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${managementToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: sqlStatements }),
      });
      
      if (resp.ok) {
        const result = await resp.json();
        return jsonResponse({ success: true, message: 'Tables created via Management API', result });
      } else {
        const error = await resp.text();
        // Fall through to REST API approach
        console.error('Management API failed:', error);
      }
    }

    // Fallback: try using the Supabase REST API approach
    // We can't do DDL via REST API, so return instructions
    return jsonResponse({
      success: false,
      message: 'Cannot execute DDL via REST API. Please use the Supabase Dashboard SQL Editor.',
      projectRef,
      sqlStatements,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Setup failed';
    console.error('Setup error:', error);
    return errorResponse(message, 500);
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: corsHeaders() });
};
