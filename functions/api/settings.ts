// Settings CRUD - Cloudflare Pages Function
// Uses the existing QMS system_configs table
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
  if (!canManageSettings(user)) return errorResponse('无权操作，仅公司管理层和科技与设计管理部可管理系统设置', 403);
  return user;
}

// ==================== GET: Get settings (all authenticated users can read) ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);

    const url = new URL(supabaseUrl(env, 'system_configs'));
    url.searchParams.set('select', '*');

    // Get a specific setting by key
    if (params.key) {
      url.searchParams.set('key', `eq.${params.key}`);
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('查询设置失败', response.status);
    }

    const data = await response.json();

    if (params.key) {
      if (data.length > 0) {
        return jsonResponse({ key: data[0].key, value: data[0].value });
      }
      return jsonResponse({ key: params.key, value: '' });
    }

    return jsonResponse({ data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Settings GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Upsert setting (admin/tech only) ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAdmin(request);
    if (user instanceof Response) return user;

    const body = await request.json() as {
      key: string;
      value: string;
      description?: string;
    };

    if (!body.key) {
      return errorResponse('缺少必要字段: key');
    }

    const checkUrl = new URL(supabaseUrl(env, 'system_configs'));
    checkUrl.searchParams.set('key', `eq.${body.key}`);
    checkUrl.searchParams.set('select', 'id');

    const checkResponse = await fetch(checkUrl.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    let response: Response;

    if (checkResponse.ok) {
      const existing = await checkResponse.json() as Array<{ id: string }>;
      if (existing.length > 0) {
        const updateUrl = new URL(supabaseUrl(env, 'system_configs'));
        updateUrl.searchParams.set('id', `eq.${existing[0].id}`);

        const updateBody: Record<string, unknown> = { value: body.value };
        if (body.description !== undefined) updateBody.description = body.description;
        if (body.key !== undefined) updateBody.key = body.key;

        response = await fetch(updateUrl.toString(), {
          method: 'PATCH',
          headers: supabaseHeaders(env, 'return=representation'),
          body: JSON.stringify(updateBody),
        });
      } else {
        const createBody: Record<string, unknown> = { key: body.key, value: body.value };
        if (body.description) createBody.description = body.description;

        response = await fetch(supabaseUrl(env, 'system_configs'), {
          method: 'POST',
          headers: supabaseHeaders(env, 'return=representation'),
          body: JSON.stringify(createBody),
        });
      }
    } else {
      return errorResponse('检查设置是否存在时出错', 500);
    }

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('更新设置失败', response.status);
    }

    const data = await response.json();
    return jsonResponse({ data: Array.isArray(data) ? data[0] : data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Settings PUT error:', error);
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
