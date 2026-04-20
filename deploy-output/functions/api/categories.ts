// Sub-project categories (read-only) - Cloudflare Pages Function
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { authenticateRequest, type AuthUser } from './_auth';

// ==================== GET: List categories (all authenticated users) ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录，请先登录', 401);
    }

    const params = parseQueryParams(request);

    const url = new URL(supabaseUrl(env, 'sub_project_categories'));
    url.searchParams.set('select', '*');
    url.searchParams.set('order', 'sort_order.asc,code.asc');

    // Filter by level
    if (params.level) {
      const levelNum = parseInt(params.level, 10);
      if ([1, 2, 3].includes(levelNum)) {
        url.searchParams.set('level', `eq.${levelNum}`);
      } else {
        return errorResponse('无效的 level 参数，必须是 1, 2 或 3');
      }
    }

    // Filter by parent_id
    if (params.parent_id) {
      url.searchParams.set('parent_id', `eq.${params.parent_id}`);
    }

    // Filter by root (no parent)
    if (params.root === 'true') {
      url.searchParams.set('parent_id', 'is.null');
    }

    // Filter by code prefix (for getting all items under a top-level category)
    if (params.code_prefix) {
      url.searchParams.set('code', `like.${params.code_prefix}*`);
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('查询分部分项分类失败', response.status);
    }

    const data = await response.json();
    return jsonResponse({ data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Categories GET error:', error);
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
