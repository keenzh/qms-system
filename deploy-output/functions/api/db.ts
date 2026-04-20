// =============================================================================
// functions/api/db.ts
// Single-file API handler using query parameter routing (Cloudflare Pages + KV)
//
// This file matches only the exact URL `/api/db`.
// All sub-routes use query parameters, e.g. `/api/db?action=init`
// =============================================================================

// ==================== Type Definitions ====================

interface Env {
  DB: KVNamespace;
}

interface Organization {
  id: string;
  name: string;
  code?: string;
  level: 'company' | 'division' | 'project';
  parentId?: string;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  createdAt: number;
  updatedAt: number;
}

interface SavedNotice {
  id: string;
  basicInfo: any;
  categories: any[];
  organizationId?: string;
  projectName?: string;
  divisionName?: string;
  companyName?: string;
  subProjectCategory?: string;
  status: 'draft' | 'sent' | 'acknowledged' | 'completed';
  sentAt?: number;
  sentTo?: string[];
  createdAt: number;
  updatedAt: number;
}

interface SubProjectCategory {
  id: string;
  code: string;
  name: string;
  parentId?: string;
  level: number;
  sortOrder: number;
}

interface EmailLog {
  id: string;
  noticeId: string;
  recipients: string[];
  subject: string;
  status: 'success' | 'failed';
  error?: string;
  sentAt: number;
}

// ==================== Helper Functions ====================

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

async function getKV<T>(key: string, env: Env): Promise<T | null> {
  try {
    const raw = await env.DB.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function putKV(key: string, data: unknown, env: Env): Promise<void> {
  await env.DB.put(key, JSON.stringify(data));
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

// ==================== Action: init ====================

async function handleInit(env: Env): Promise<Response> {
  const initialized = await env.DB.get('meta:initialized');
  if (!initialized) {
    return json({ success: false, error: 'Database not initialized. Seed data missing from KV.' }, 500);
  }

  const [categories, organizations, settings] = await Promise.all([
    getKV<SubProjectCategory[]>('data:categories', env),
    getKV<Organization[]>('data:organizations', env),
    getKV<Record<string, string>>('data:settings', env),
  ]);

  return json({
    success: true,
    categories: categories?.length ?? 0,
    organizations: organizations?.length ?? 0,
    settings: settings ? Object.keys(settings).length : 0,
  });
}

// ==================== Action: organizations ====================

async function handleOrganizations(
  env: Env,
  request: Request,
  url: URL,
): Promise<Response> {
  const method = request.method;

  // GET: query organizations
  if (method === 'GET') {
    const all = (await getKV<Organization[]>('data:organizations', env)) ?? [];
    let result = all;

    const level = url.searchParams.get('level');
    if (level) {
      result = result.filter((o) => o.level === level);
    }

    const parentId = url.searchParams.get('parentId');
    if (parentId) {
      result = result.filter((o) => o.parentId === parentId);
    }

    return json(result);
  }

  // POST: create organization
  if (method === 'POST') {
    const body = await request.json() as Partial<Organization>;
    if (!body.name || !body.level) {
      return json({ error: 'name and level are required' }, 400);
    }

    const now = Date.now();
    const org: Organization = {
      id: crypto.randomUUID(),
      name: body.name,
      level: body.level,
      code: body.code,
      parentId: body.parentId,
      contactPerson: body.contactPerson,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,
      createdAt: now,
      updatedAt: now,
    };

    const all = (await getKV<Organization[]>('data:organizations', env)) ?? [];
    all.push(org);
    await putKV('data:organizations', all, env);

    return json(org, 201);
  }

  // DELETE: remove organization(s)
  if (method === 'DELETE') {
    const id = url.searchParams.get('id');
    const recursive = url.searchParams.get('recursive') === 'true';

    if (!id) {
      return json({ error: 'id is required for DELETE' }, 400);
    }

    let all = (await getKV<Organization[]>('data:organizations', env)) ?? [];

    if (recursive) {
      // Recursively collect IDs to remove
      const idsToRemove = new Set<string>();
      const collectChildren = (parentId: string) => {
        idsToRemove.add(parentId);
        for (const org of all) {
          if (org.parentId === parentId) {
            collectChildren(org.id);
          }
        }
      };
      collectChildren(id);
      all = all.filter((o) => !idsToRemove.has(o.id));
    } else {
      all = all.filter((o) => o.id !== id);
    }

    await putKV('data:organizations', all, env);
    return json({ success: true });
  }

  return json({ error: `Method ${method} not allowed for organizations` }, 405);
}

// ==================== Action: notices ====================

async function handleNotices(
  env: Env,
  request: Request,
  url: URL,
): Promise<Response> {
  const method = request.method;

  // GET: query notices
  if (method === 'GET') {
    const all = (await getKV<SavedNotice[]>('data:notices', env)) ?? [];
    let filtered = all;

    // Sort by createdAt descending
    filtered = [...filtered].sort((a, b) => b.createdAt - a.createdAt);

    // Filter by status
    const status = url.searchParams.get('status');
    if (status) {
      filtered = filtered.filter((n) => n.status === status);
    }

    // Filter by organizationId
    const organizationId = url.searchParams.get('organizationId');
    if (organizationId) {
      filtered = filtered.filter((n) => n.organizationId === organizationId);
    }

    // Filter by date range
    const startDate = url.searchParams.get('startDate');
    if (startDate) {
      const start = parseInt(startDate, 10);
      if (!isNaN(start)) {
        filtered = filtered.filter((n) => n.createdAt >= start);
      }
    }

    const endDate = url.searchParams.get('endDate');
    if (endDate) {
      const end = parseInt(endDate, 10);
      if (!isNaN(end)) {
        filtered = filtered.filter((n) => n.createdAt <= end);
      }
    }

    const total = filtered.length;

    // Pagination
    const offsetParam = url.searchParams.get('offset');
    const limitParam = url.searchParams.get('limit');
    const offset = offsetParam ? parseInt(offsetParam, 10) : 0;
    const limit = limitParam ? parseInt(limitParam, 10) : 50;

    const paginated = filtered.slice(offset, offset + limit);

    return json({ data: paginated, total });
  }

  // POST: create or update notice
  if (method === 'POST') {
    const body = await request.json() as Partial<SavedNotice>;

    if (!body.basicInfo || !body.categories) {
      return json({ error: 'basicInfo and categories are required' }, 400);
    }

    const all = (await getKV<SavedNotice[]>('data:notices', env)) ?? [];

    if (body.id) {
      // Update existing notice
      const idx = all.findIndex((n) => n.id === body.id);
      if (idx !== -1) {
        all[idx] = {
          ...all[idx],
          ...body,
          updatedAt: Date.now(),
        } as SavedNotice;
        await putKV('data:notices', all, env);
        return json(all[idx]);
      }
      // If id not found, fall through to create (shouldn't normally happen)
    }

    // Create new notice
    const now = Date.now();
    const notice: SavedNotice = {
      id: body.id || crypto.randomUUID(),
      basicInfo: body.basicInfo,
      categories: body.categories,
      organizationId: body.organizationId,
      projectName: body.projectName,
      divisionName: body.divisionName,
      companyName: body.companyName,
      subProjectCategory: body.subProjectCategory,
      status: body.status || 'draft',
      sentAt: body.sentAt,
      sentTo: body.sentTo,
      createdAt: body.createdAt || now,
      updatedAt: now,
    };

    all.push(notice);
    await putKV('data:notices', all, env);

    return json(notice, 201);
  }

  // DELETE: remove notice(s)
  if (method === 'DELETE') {
    const clearAll = url.searchParams.get('clearAll') === 'true';
    const id = url.searchParams.get('id');

    if (clearAll) {
      await putKV('data:notices', [], env);
      return json({ success: true });
    }

    if (!id) {
      return json({ error: 'id or clearAll=true is required for DELETE' }, 400);
    }

    const all = (await getKV<SavedNotice[]>('data:notices', env)) ?? [];
    const filtered = all.filter((n) => n.id !== id);

    if (filtered.length === all.length) {
      return json({ error: 'Notice not found' }, 404);
    }

    await putKV('data:notices', filtered, env);
    return json({ success: true });
  }

  return json({ error: `Method ${method} not allowed for notices` }, 405);
}

// ==================== Action: categories ====================

async function handleCategories(
  env: Env,
  request: Request,
  url: URL,
): Promise<Response> {
  const method = request.method;

  if (method !== 'GET') {
    return json({ error: `Method ${method} not allowed for categories` }, 405);
  }

  const all = (await getKV<SubProjectCategory[]>('data:categories', env)) ?? [];
  let result = all;

  const level = url.searchParams.get('level');
  if (level !== null) {
    const levelNum = parseInt(level, 10);
    if (!isNaN(levelNum)) {
      result = result.filter((c) => c.level === levelNum);
    }
  }

  const parentId = url.searchParams.get('parentId');
  if (parentId) {
    result = result.filter((c) => c.parentId === parentId);
  }

  // Sort by sortOrder
  result = [...result].sort((a, b) => a.sortOrder - b.sortOrder);

  return json(result);
}

// ==================== Action: settings ====================

async function handleSettings(
  env: Env,
  request: Request,
): Promise<Response> {
  const method = request.method;

  // GET: read all settings
  if (method === 'GET') {
    const settings = (await getKV<Record<string, string>>('data:settings', env)) ?? {};
    return json(settings);
  }

  // PUT: update settings
  if (method === 'PUT') {
    const body = await request.json() as
      | { key: string; value: string }
      | { settings: Record<string, string> };

    const current = (await getKV<Record<string, string>>('data:settings', env)) ?? {};

    if ('key' in body && 'value' in body) {
      // Single key update
      current[body.key] = body.value;
    } else if ('settings' in body && body.settings) {
      // Bulk merge
      Object.assign(current, body.settings);
    } else {
      return json({ error: 'Request body must have { key, value } or { settings: { ... } }' }, 400);
    }

    await putKV('data:settings', current, env);
    return json({ success: true, settings: current });
  }

  return json({ error: `Method ${method} not allowed for settings` }, 405);
}

// ==================== Action: email-logs ====================

async function handleEmailLogs(
  env: Env,
  request: Request,
  url: URL,
): Promise<Response> {
  const method = request.method;

  // GET: query email logs
  if (method === 'GET') {
    const all = (await getKV<EmailLog[]>('data:email_logs', env)) ?? [];
    let result = all;

    const noticeId = url.searchParams.get('noticeId');
    if (noticeId) {
      result = result.filter((l) => l.noticeId === noticeId);
    }

    // Sort by sentAt descending
    result = [...result].sort((a, b) => b.sentAt - a.sentAt);

    return json(result);
  }

  // POST: create email log
  if (method === 'POST') {
    const body = await request.json() as Omit<EmailLog, 'id'>;

    if (!body.noticeId || !body.recipients || !body.subject || !body.status) {
      return json({ error: 'noticeId, recipients, subject, and status are required' }, 400);
    }

    const log: EmailLog = {
      id: crypto.randomUUID(),
      noticeId: body.noticeId,
      recipients: body.recipients,
      subject: body.subject,
      status: body.status,
      error: body.error,
      sentAt: body.sentAt || Date.now(),
    };

    const all = (await getKV<EmailLog[]>('data:email_logs', env)) ?? [];
    all.push(log);
    await putKV('data:email_logs', all, env);

    return json(log, 201);
  }

  // DELETE: clear all email logs
  if (method === 'DELETE') {
    const clearAll = url.searchParams.get('clearAll') === 'true';

    if (!clearAll) {
      return json({ error: 'Only clearAll=true is supported for DELETE email-logs' }, 400);
    }

    await putKV('data:email_logs', [], env);
    return json({ success: true });
  }

  return json({ error: `Method ${method} not allowed for email-logs` }, 405);
}

// ==================== Action: analysis ====================

async function handleAnalysis(env: Env, url: URL): Promise<Response> {
  const yearParam = url.searchParams.get('year');
  const monthParam = url.searchParams.get('month');

  if (!yearParam || !monthParam) {
    return json({ error: 'year and month query parameters are required' }, 400);
  }

  const year = parseInt(yearParam, 10);
  const month = parseInt(monthParam, 10);

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return json({ error: 'Invalid year or month' }, 400);
  }

  // Compute date range for the month
  const startDate = new Date(year, month - 1, 1).getTime();
  const endDate = new Date(year, month, 0, 23, 59, 59, 999).getTime();

  const allNotices = (await getKV<SavedNotice[]>('data:notices', env)) ?? [];
  const notices = allNotices.filter(
    (n) => n.createdAt >= startDate && n.createdAt <= endDate,
  );

  const divisionStats: Record<string, { name: string; count: number; issues: number }> = {};
  const categoryStats: Record<string, { name: string; code: string; count: number }> = {};
  const projectStats: Record<string, { name: string; division: string; count: number; issues: number }> = {};
  const natureStats: Record<string, number> = {};

  let totalIssues = 0;

  for (const notice of notices) {
    const divKey = notice.divisionName || '未分类';
    if (!divisionStats[divKey]) {
      divisionStats[divKey] = { name: divKey, count: 0, issues: 0 };
    }
    divisionStats[divKey].count += 1;

    const catKey = notice.subProjectCategory || '未分类';
    const catCode = notice.subProjectCategory || '';
    if (!categoryStats[catKey]) {
      categoryStats[catKey] = { name: catKey, code: catCode, count: 0 };
    }

    const projKey = notice.projectName || '未分类';
    if (!projectStats[projKey]) {
      projectStats[projKey] = {
        name: projKey,
        division: notice.divisionName || '未分类',
        count: 0,
        issues: 0,
      };
    }
    projectStats[projKey].count += 1;

    // Count issues across all categories
    if (Array.isArray(notice.categories)) {
      for (const category of notice.categories) {
        if (Array.isArray(category.issues)) {
          for (const issue of category.issues) {
            totalIssues += 1;
            divisionStats[divKey].issues += 1;
            projectStats[projKey].issues += 1;
            categoryStats[catKey].count += 1;

            if (issue.problemNature) {
              const nature = issue.problemNature.trim();
              if (nature) {
                natureStats[nature] = (natureStats[nature] || 0) + 1;
              }
            }
          }
        }
      }
    }
  }

  return json({
    period: `${year}年${month}月`,
    totalNotices: notices.length,
    totalIssues,
    divisionStats: Object.values(divisionStats),
    categoryStats: Object.values(categoryStats),
    projectStats: Object.values(projectStats),
    natureStats: Object.entries(natureStats).map(([name, count]) => ({ name, count })),
    notices,
  });
}

// ==================== Action: data (export/import) ====================

async function handleData(env: Env, request: Request): Promise<Response> {
  const method = request.method;

  // GET: export all data
  if (method === 'GET') {
    const [organizations, notices, settings, categories] = await Promise.all([
      getKV<Organization[]>('data:organizations', env),
      getKV<SavedNotice[]>('data:notices', env),
      getKV<Record<string, string>>('data:settings', env),
      getKV<SubProjectCategory[]>('data:categories', env),
    ]);

    return json({
      version: 2,
      exportDate: new Date().toISOString(),
      organizations: organizations ?? [],
      notices: notices ?? [],
      settings: settings ?? {},
      categories: categories ?? [],
    });
  }

  // POST: import data
  if (method === 'POST') {
    const body = await request.json() as {
      organizations?: Organization[];
      notices?: SavedNotice[];
      settings?: Record<string, string>;
      categories?: SubProjectCategory[];
    };

    if (body.organizations) {
      await putKV('data:organizations', body.organizations, env);
    }
    if (body.notices) {
      await putKV('data:notices', body.notices, env);
    }
    if (body.settings) {
      await putKV('data:settings', body.settings, env);
    }
    if (body.categories) {
      await putKV('data:categories', body.categories, env);
    }

    return json({ success: true });
  }

  return json({ error: `Method ${method} not allowed for data` }, 405);
}

// ==================== Main Request Handler ====================

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const action = url.searchParams.get('action');

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  // If no action specified, return help
  if (!action) {
    return json(
      {
        message: 'DB API — specify an action via query parameter',
        usage: '/api/db?action=<action>',
        availableActions: [
          'init       — POST: check initialization status',
          'organizations — GET/POST/DELETE: manage organizations',
          'notices    — GET/POST/DELETE: manage notices',
          'categories — GET: query sub-project categories',
          'settings   — GET/PUT: manage system settings',
          'email-logs — GET/POST/DELETE: manage email logs',
          'analysis   — GET: monthly analysis (?year=2026&month=4)',
          'data       — GET/POST: export/import all data',
        ],
      },
      200,
    );
  }

  // Route to the appropriate handler based on action
  try {
    switch (action) {
      case 'init':
        return handleInit(env);

      case 'organizations':
        return handleOrganizations(env, request, url);

      case 'notices':
        return handleNotices(env, request, url);

      case 'categories':
        return handleCategories(env, request, url);

      case 'settings':
        return handleSettings(env, request);

      case 'email-logs':
        return handleEmailLogs(env, request, url);

      case 'analysis':
        return handleAnalysis(env, url);

      case 'data':
        return handleData(env, request);

      default:
        return json(
          {
            error: `Unknown action: "${action}"`,
            availableActions: [
              'init',
              'organizations',
              'notices',
              'categories',
              'settings',
              'email-logs',
              'analysis',
              'data',
            ],
          },
          400,
        );
    }
  } catch (err) {
    console.error(`[api/db] Error handling action="${action}":`, err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return json({ error: message }, 500);
  }
};
