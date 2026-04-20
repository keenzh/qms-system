// Organizations API - Cloudflare Pages Function
// Uses standalone qns_org_nodes table (self-referencing, not dependent on QMS)
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { authenticateRequest, canManageSettings, type AuthUser } from './_auth';

const TABLE = 'qns_org_nodes';

// Auth middleware
async function requireAuth(request: Request): Promise<AuthUser | Response> {
  const user = await authenticateRequest(request);
  if (!user) return errorResponse('未登录，请先登录', 401);
  return user;
}

async function requireAdmin(request: Request): Promise<AuthUser | Response> {
  const user = await requireAuth(request);
  if (user instanceof Response) return user;
  if (!canManageSettings(user)) return errorResponse('无权操作，仅公司管理层和科技与设计管理部可管理组织架构', 403);
  return user;
}

// ==================== POST: Create org node (admin/tech only) ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const body = await request.json() as Record<string, unknown>;
    const { name, code, level, parent_id, description, manager, phone, location, sort_order } = body;

    if (!name || !level) {
      return errorResponse('name and level are required');
    }
    if (!['company', 'division', 'project'].includes(level as string)) {
      return errorResponse('level must be: company, division, or project');
    }

    // Validate parent for division and project
    if (level === 'division') {
      if (parent_id) {
        const parentUrl = new URL(supabaseUrl(env, TABLE));
        parentUrl.searchParams.set('id', `eq.${parent_id}`);
        parentUrl.searchParams.set('select', 'id,level');
        const parentResp = await fetch(parentUrl.toString(), { headers: supabaseHeaders(env) });
        if (parentResp.ok) {
          const parentData = await parentResp.json() as Array<{ id: string; level: string }>;
          if (parentData.length === 0) {
            return errorResponse('父节点不存在');
          }
        }
      }
    } else if (level === 'project') {
      if (!parent_id) {
        return errorResponse('project 必须指定所属事业部 (parent_id)');
      }
      const parentUrl = new URL(supabaseUrl(env, TABLE));
      parentUrl.searchParams.set('id', `eq.${parent_id}`);
      parentUrl.searchParams.set('select', 'id,level');
      const parentResp = await fetch(parentUrl.toString(), { headers: supabaseHeaders(env) });
      if (parentResp.ok) {
        const parentData = await parentResp.json() as Array<{ id: string; level: string }>;
        if (parentData.length === 0) {
          return errorResponse('所属事业部不存在');
        }
        if (parentData[0].level !== 'division' && parentData[0].level !== 'company') {
          return errorResponse('项目的父节点必须是事业部或公司');
        }
      }
    }

    const payload: Record<string, unknown> = {
      name: name as string,
      code: (code as string) || null,
      level: level as string,
      parent_id: parent_id || null,
      description: (description as string) || null,
      manager: (manager as string) || null,
      phone: (phone as string) || null,
      location: (location as string) || null,
      sort_order: sort_order ?? 0,
      is_active: true,
    };

    const url = supabaseUrl(env, TABLE);
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      const msg = (errorData as Record<string, unknown>).message || (errorData as Record<string, unknown>).msg || response.statusText;
      return errorResponse(`创建失败: ${msg}`, response.status);
    }

    const created = await response.json() as Record<string, unknown>[];
    return jsonResponse({ success: true, data: created[0], message: '创建成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Organizations POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update org node (admin/tech only) ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const body = await request.json() as Record<string, unknown>;
    const { id, ...data } = body;

    if (!id) return errorResponse('Missing id');

    const url = new URL(supabaseUrl(env, TABLE));
    url.searchParams.set('id', `eq.${id as string}`);

    const payload: Record<string, unknown> = {};
    const allowedFields = ['name', 'code', 'description', 'manager', 'phone', 'location', 'sort_order', 'is_active', 'parent_id'];

    for (const field of allowedFields) {
      if (data[field] !== undefined) {
        payload[field] = data[field];
      }
    }

    const response = await fetch(url.toString(), {
      method: 'PATCH',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      const msg = (errorData as Record<string, unknown>).message || (errorData as Record<string, unknown>).msg || response.statusText;
      return errorResponse(`更新失败: ${msg}`, response.status);
    }

    const updated = await response.json() as Record<string, unknown>[];
    return jsonResponse({ success: true, data: updated[0] || null, message: '更新成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Organizations PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete org node (admin/tech only) ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);
    let deleteId = params.id;
    let body: Record<string, unknown> | null = null;

    try {
      body = await request.json() as Record<string, unknown>;
    } catch {
      // no body
    }

    deleteId = deleteId || (body?.id as string) || '';

    if (!deleteId) return errorResponse('Missing id');

    const url = new URL(supabaseUrl(env, TABLE));
    url.searchParams.set('id', `eq.${deleteId}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      const msg = (errorData as Record<string, unknown>).message || (errorData as Record<string, unknown>).msg || response.statusText;
      return errorResponse(`删除失败: ${msg}`, response.status);
    }

    return jsonResponse({ success: true, message: '删除成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Organizations DELETE error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== GET: List org nodes (all authenticated users) ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);

    const url = new URL(supabaseUrl(env, TABLE));
    url.searchParams.set('select', '*');
    url.searchParams.set('is_active', 'eq.true');
    url.searchParams.set('order', 'sort_order.asc,name.asc');

    // Optional filters
    if (params.level) {
      url.searchParams.set('level', `eq.${params.level}`);
    }
    // Support division_id as alias for parent_id when filtering projects
    const effectiveParentId = params.parent_id || params.division_id;
    if (effectiveParentId) {
      url.searchParams.set('parent_id', `eq.${effectiveParentId}`);
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    let nodes: Array<Record<string, unknown>> = [];
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const errMsg = (errData as Record<string, unknown>).message as string || '';
      if (errMsg.includes('does not exist') || errMsg.includes('relation')) {
        return jsonResponse({ data: { organizations: [], divisions: [], projects: [] } });
      }
      return errorResponse('查询组织架构失败', response.status);
    }

    nodes = await response.json();

    // Categorize into organizations, divisions, projects for backward compat
    const organizations = nodes.filter(n => n.level === 'company').map(n => ({
      id: n.id,
      name: n.name,
      code: n.code,
      level: 'company' as const,
      parentId: null,
      logoUrl: null,
      description: n.description,
      manager: n.manager,
      phone: n.phone,
      location: n.location,
    }));

    const divisions = nodes.filter(n => n.level === 'division').map(n => ({
      id: n.id,
      name: n.name,
      code: n.code,
      level: 'division' as const,
      parentId: n.parent_id,
      organizationId: n.parent_id,
      description: n.description,
      manager: n.manager,
      phone: n.phone,
    }));

    const projects = nodes.filter(n => n.level === 'project').map(n => ({
      id: n.id,
      name: n.name,
      code: n.code,
      level: 'project' as const,
      parentId: n.parent_id,
      divisionId: n.parent_id,
      organizationId: null,
      location: n.location,
      manager: n.manager,
      phone: n.phone,
      status: n.is_active ? 'active' : 'inactive',
      description: n.description,
    }));

    // Backward compat: return by type if requested
    if (params.type === 'organizations' || params.type === 'company') {
      return jsonResponse({ data: organizations });
    }
    if (params.type === 'divisions') {
      return jsonResponse({ data: divisions });
    }
    if (params.type === 'projects') {
      return jsonResponse({ data: projects });
    }

    return jsonResponse({ data: { organizations, divisions, projects } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Organizations GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== OPTIONS: CORS preflight ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
