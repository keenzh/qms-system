// Quality Indicators CRUD - Cloudflare Pages Function
// Uses quality_indicators table for 质量指标追踪
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';

// ==================== GET: List indicators ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const params = parseQueryParams(request);

    // If id param provided, get single indicator
    if (params.id) {
      return getSingleIndicator(env, params.id);
    }

    return listIndicators(env, params);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Indicators GET error:', error);
    return errorResponse(message, 500);
  }
};

async function listIndicators(env: Env, params: Record<string, string>) {
  const url = new URL(supabaseUrl(env, 'quality_indicators'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'period.desc,indicator_type.asc');

  // Filters
  if (params.period) {
    url.searchParams.set('period', `eq.${params.period}`);
  }
  if (params.division_id) {
    url.searchParams.set('division_id', `eq.${params.division_id}`);
  }
  if (params.project_id) {
    url.searchParams.set('project_id', `eq.${params.project_id}`);
  }
  if (params.indicator_type) {
    // Support comma-separated types
    const types = params.indicator_type.split(',');
    if (types.length === 1) {
      url.searchParams.set('indicator_type', `eq.${types[0]}`);
    } else {
      url.searchParams.set('indicator_type', `in.(${types.join(',')})`);
    }
  }
  if (params.trend) {
    url.searchParams.set('trend', `eq.${params.trend}`);
  }

  // Period range filter
  if (params.period_from) {
    url.searchParams.set('period', `gte.${params.period_from}`);
  }
  if (params.period_to) {
    // Supabase REST: combine range filters via & operator
    if (params.period_from) {
      url.searchParams.set('period', `gte.${params.period_from}&lte.${params.period_to}`);
    } else {
      url.searchParams.set('period', `lte.${params.period_to}`);
    }
  }

  // Pagination
  const limit = params.limit ? parseInt(params.limit, 10) : 50;
  const offset = params.offset ? parseInt(params.offset, 10) : 0;
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));

  const headers = supabaseHeaders(env, 'count=exact');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Supabase error:', errorText);
    return errorResponse('查询质量指标失败', response.status);
  }

  const contentRange = response.headers.get('content-range');
  let total = 0;
  if (contentRange) {
    const parts = contentRange.split('/');
    if (parts[1] && parts[1] !== '*') {
      total = parseInt(parts[1], 10);
    }
  }

  const data = await response.json();

  return jsonResponse({
    data,
    total,
    limit,
    offset,
  });
}

async function getSingleIndicator(env: Env, id: string) {
  const url = new URL(supabaseUrl(env, 'quality_indicators'));
  url.searchParams.set('id', `eq.${id}`);
  url.searchParams.set('select', '*');
  url.searchParams.set('limit', '1');

  const headers = supabaseHeaders(env);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    return errorResponse('查询质量指标失败', response.status);
  }

  const records = await response.json() as Record<string, unknown>[];
  if (records.length === 0) {
    return errorResponse('质量指标不存在', 404);
  }

  return jsonResponse({ data: records[0] });
}

// ==================== POST: Create indicator (upsert semantics) ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as {
      id?: string;
      period: string;
      indicator_type: string;
      indicator_value: number;
      target_value?: number | null;
      unit?: string;
      trend?: string;
      trend_change?: number | null;
      division_id?: string | null;
      division_name?: string | null;
      project_id?: string | null;
      project_name?: string | null;
    };

    if (!body.period) {
      return errorResponse('缺少必要字段: period');
    }
    if (!body.indicator_type) {
      return errorResponse('缺少必要字段: indicator_type');
    }
    if (body.indicator_value === undefined || body.indicator_value === null) {
      return errorResponse('缺少必要字段: indicator_value');
    }

    const row: Record<string, unknown> = {
      period: body.period,
      indicator_type: body.indicator_type,
      indicator_value: body.indicator_value,
      target_value: body.target_value ?? null,
      unit: body.unit || '份',
      trend: body.trend || 'stable',
      trend_change: body.trend_change ?? null,
      division_id: body.division_id ?? null,
      division_name: body.division_name ?? null,
      project_id: body.project_id ?? null,
      project_name: body.project_name ?? null,
      calculated_at: new Date().toISOString(),
    };

    if (body.id) {
      row.id = body.id;
    }

    // Use POST with Prefer: resolution=merge-duplicate for upsert
    const headers = supabaseHeaders(env, 'return=representation,resolution=merge-duplicates');

    const response = await fetch(supabaseUrl(env, 'quality_indicators'), {
      method: 'POST',
      headers,
      body: JSON.stringify(row),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase create/upsert error:', errorText);
      return errorResponse('创建/更新质量指标失败', response.status);
    }

    const created = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(created) ? created[0] : created;

    return jsonResponse({ data: record }, 201);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Indicators POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update indicator ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as {
      id: string;
      indicator_value?: number;
      target_value?: number | null;
      unit?: string;
      trend?: string;
      trend_change?: number | null;
    };

    if (!body.id) {
      return errorResponse('缺少必要字段: id');
    }

    const updates: Record<string, unknown> = {};
    if (body.indicator_value !== undefined) updates.indicator_value = body.indicator_value;
    if (body.target_value !== undefined) updates.target_value = body.target_value;
    if (body.unit !== undefined) updates.unit = body.unit;
    if (body.trend !== undefined) updates.trend = body.trend;
    if (body.trend_change !== undefined) updates.trend_change = body.trend_change;
    updates.calculated_at = new Date().toISOString();

    const url = new URL(supabaseUrl(env, 'quality_indicators'));
    url.searchParams.set('id', `eq.${body.id}`);

    const response = await fetch(url.toString(), {
      method: 'PATCH',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase update error:', errorText);
      return errorResponse('更新质量指标失败', response.status);
    }

    const updated = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(updated) ? updated[0] : updated;

    return jsonResponse({ data: record });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Indicators PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete indicator ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const params = parseQueryParams(request);

    let indicatorId = params.id;
    if (!indicatorId) {
      try {
        const body = await request.json() as { id?: string };
        indicatorId = body.id;
      } catch {
        // No body
      }
    }

    if (!indicatorId) {
      return errorResponse('缺少必要参数: id');
    }

    const url = new URL(supabaseUrl(env, 'quality_indicators'));
    url.searchParams.set('id', `eq.${indicatorId}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('删除质量指标失败', response.status);
    }

    return jsonResponse({ success: true, message: '质量指标已删除' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Indicators DELETE error:', error);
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
