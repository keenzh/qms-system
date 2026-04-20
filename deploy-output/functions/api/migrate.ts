// Migration endpoint - adds new columns to staff table
// Strategy: Creates a pg_temp migration function via the service_role key,
// then calls it through RPC to execute DDL safely
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders } from './_utils';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env } = context;

    // Use the service_role key approach: create a temp function via raw pg endpoint
    const supabaseRestUrl = env.SUPABASE_URL?.replace(/\/+$/, '') || '';
    const serviceKey = env.SUPABASE_SERVICE_KEY || '';

    if (!serviceKey) {
      return errorResponse('SUPABASE_SERVICE_KEY not configured', 500);
    }

    // Strategy 1: Try Supabase /pg endpoint (available on some projects)
    const pgUrl = supabaseRestUrl + '/pg';
    const migrationSql = `
ALTER TABLE staff ADD COLUMN IF NOT EXISTS post_type TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS emp_type TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS building_area TEXT;
CREATE INDEX IF NOT EXISTS idx_staff_post_type ON staff(post_type);
CREATE INDEX IF NOT EXISTS idx_staff_emp_type ON staff(emp_type);
-- Clean up old fabricated seed data
DELETE FROM staff WHERE employee_id LIKE 'BU%' AND post_type IS NULL;
DELETE FROM qns_org_nodes WHERE level IN ('division', 'project') AND code LIKE 'BU%';
`;

    try {
      const pgRes = await fetch(pgUrl, {
        method: 'POST',
        headers: {
          'apikey': serviceKey,
          'Authorization': `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: migrationSql }),
      });

      if (pgRes.ok) {
        const pgResult = await pgRes.text();
        return jsonResponse({ success: true, message: 'Migration completed via pg endpoint', detail: pgResult });
      }

      console.log('pg endpoint status:', pgRes.status);
    } catch (pgErr) {
      console.warn('pg endpoint not available:', pgErr);
    }

    // Strategy 2: Try Supabase Management API
    const accessToken = env.SUPABASE_ACCESS_TOKEN || '';
    if (accessToken) {
      const projectRef = supabaseRestUrl.replace('https://', '').split('.')[0];
      const mgmtUrl = `https://api.supabase.com/v1/projects/${projectRef}/database/query`;

      try {
        const mgmtRes = await fetch(mgmtUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ query: migrationSql }),
        });

        if (mgmtRes.ok) {
          const mgmtResult = await mgmtRes.text();
          return jsonResponse({ success: true, message: 'Migration completed via Management API', detail: mgmtResult });
        }
      } catch (mgmtErr) {
        console.warn('Management API failed:', mgmtErr);
      }
    }

    // Strategy 3: Return SQL for manual execution, with clear instructions
    return jsonResponse({
      success: false,
      message: 'Auto-migration unavailable. The seed API will use fallback schema.',
      hint: 'Staff data will be imported without post_type/emp_type/building_area fields. To enable full schema, run the migration SQL below in Supabase Dashboard SQL Editor.',
      sql: migrationSql.trim(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Migration error';
    return errorResponse(message, 500);
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
