// Staff / Personnel Management API - Cloudflare Pages Function
// CRUD for the staff table
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { authenticateRequest, canManageSettings, type AuthUser } from './_auth';

// Auth middleware
async function requireAuth(request: Request): Promise<AuthUser | Response> {
  const user = await authenticateRequest(request);
  if (!user) return errorResponse('未登录，请先登录', 401);
  return user;
}

async function requireAdmin(request: Request): Promise<AuthUser | Response> {
  const user = await requireAuth(request);
  if (user instanceof Response) return user;
  if (!canManageSettings(user)) return errorResponse('无权操作，仅公司管理层和科技与设计管理部可管理人员', 403);
  return user;
}

// ==================== GET: List staff members ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);

    const url = new URL(supabaseUrl(env, 'staff'));
    url.searchParams.set('select', '*');
    url.searchParams.set('order', 'name.asc');

    // Role-based data filtering: non-admin users can only see staff in their scope
    if (user.role === 'division_user' && user.division_id) {
      // If no explicit filter, default to their division
      if (!params.project_id && !params.division_id) {
        params.division_id = user.division_id;
      }
    } else if (user.role === 'project_user' && user.project_id) {
      if (!params.project_id) {
        params.project_id = user.project_id;
      }
    }

    // Apply filters
    if (params.division_id) {
      // Non-admin can't override to other divisions
      if (user.role === 'division_user' && params.division_id !== user.division_id) {
        return errorResponse('无权查看其他事业部的人员', 403);
      }
      url.searchParams.set('division_id', `eq.${params.division_id}`);
    }
    if (params.project_id) {
      if (user.role === 'project_user' && params.project_id !== user.project_id) {
        return errorResponse('无权查看其他项目的人员', 403);
      }
      url.searchParams.set('project_id', `eq.${params.project_id}`);
    }
    if (params.organization_id) {
      url.searchParams.set('organization_id', `eq.${params.organization_id}`);
    }
    if (params.role) {
      url.searchParams.set('role', `eq.${params.role}`);
    }
    if (params.is_active !== undefined) {
      url.searchParams.set('is_active', `eq.${params.is_active}`);
    }
    if (params.id) {
      url.searchParams.set('id', `eq.${params.id}`);
    }
    if (params.search) {
      url.searchParams.set('name', `ilike.*${params.search}*`);
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      if (response.status === 404 || response.status === 400) {
        const errData = await response.json().catch(() => ({}));
        const errMsg = (errData as Record<string, unknown>).message as string || '';
        if (errMsg.includes('does not exist') || errMsg.includes('relation')) {
          return jsonResponse({ data: [], total: 0 });
        }
      }
      return errorResponse('查询人员失败', response.status);
    }

    // Get total count
    const countUrl = new URL(supabaseUrl(env, 'staff'));
    countUrl.searchParams.set('select', 'id');
    if (params.division_id) countUrl.searchParams.set('division_id', `eq.${params.division_id}`);
    if (params.project_id) countUrl.searchParams.set('project_id', `eq.${params.project_id}`);
    if (params.organization_id) countUrl.searchParams.set('organization_id', `eq.${params.organization_id}`);
    if (params.role) countUrl.searchParams.set('role', `eq.${params.role}`);
    if (params.is_active !== undefined) countUrl.searchParams.set('is_active', `eq.${params.is_active}`);
    if (params.id) countUrl.searchParams.set('id', `eq.${params.id}`);

    countUrl.headers = supabaseHeaders(env);
    const countHeader = supabaseHeaders(env);
    countHeader['Prefer'] = 'count=exact';
    countUrl.searchParams.set('limit', '1');

    const countResponse = await fetch(countUrl.toString(), {
      method: 'HEAD',
      headers: countHeader,
    });
    const total = parseInt(countResponse.headers.get('Content-Range')?.split('/')[1] || '0', 10);

    const staff = await response.json() as Record<string, unknown>[];

    // For single ID query, return first item
    if (params.id && staff.length > 0) {
      return jsonResponse({ data: staff[0], total: staff.length });
    }

    return jsonResponse({ data: staff, total });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Staff GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== POST: Create staff member (admin/tech only) ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const body = await request.json() as Record<string, unknown>;

    // Support sync action
    if (body.action === 'sync') {
      return jsonResponse({ success: true, imported: 0, message: '同步功能需要从QMS系统导入人员数据' });
    }

    if (!body.name) {
      return errorResponse('姓名为必填项');
    }

    const url = supabaseUrl(env, 'staff');
    const payload: Record<string, unknown> = {
      name: body.name,
      employee_id: body.employee_id || null,
      position: body.position || null,
      title: body.title || null,
      department: body.department || null,
      division_id: body.division_id || null,
      project_id: body.project_id || null,
      organization_id: body.organization_id || null,
      phone: body.phone || null,
      email: body.email || null,
      role: body.role || null,
      is_active: body.is_active !== false,
    };

    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      const msg = (errorData as Record<string, unknown>).message || (errorData as Record<string, unknown>).msg || response.statusText;
      return errorResponse(`创建人员失败: ${msg}`, response.status);
    }

    const created = await response.json() as Record<string, unknown>[];
    return jsonResponse({ success: true, data: created[0], message: '人员创建成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Staff POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update staff member (admin/tech only) ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const body = await request.json() as Record<string, unknown>;
    const { id, ...data } = body;

    if (!id) return errorResponse('Missing id');

    const url = new URL(supabaseUrl(env, 'staff'));
    url.searchParams.set('id', `eq.${id}`);

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const allowedFields = ['name', 'employee_id', 'position', 'title', 'department', 'division_id', 'project_id', 'organization_id', 'phone', 'email', 'role', 'is_active'];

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
      return errorResponse(`更新人员失败: ${msg}`, response.status);
    }

    const updated = await response.json() as Record<string, unknown>[];
    return jsonResponse({ success: true, data: updated[0] || null, message: '人员更新成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Staff PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete staff member (admin/tech only) ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);

    if (!params.id) return errorResponse('Missing id');

    const url = new URL(supabaseUrl(env, 'staff'));
    url.searchParams.set('id', `eq.${params.id}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      const msg = (errorData as Record<string, unknown>).message || (errorData as Record<string, unknown>).msg || response.statusText;
      return errorResponse(`删除人员失败: ${msg}`, response.status);
    }

    return jsonResponse({ success: true, message: '人员删除成功' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Staff DELETE error:', error);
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
