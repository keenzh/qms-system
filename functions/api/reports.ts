// Analysis Reports CRUD - Cloudflare Pages Function
// Uses analysis_reports table for 分析报告存档
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';

// ==================== GET: List reports ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const params = parseQueryParams(request);

    // If id param provided, get single report
    if (params.id) {
      return getSingleReport(env, params.id);
    }

    return listReports(env, params);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Reports GET error:', error);
    return errorResponse(message, 500);
  }
};

async function listReports(env: Env, params: Record<string, string>) {
  const url = new URL(supabaseUrl(env, 'analysis_reports'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'created_at.desc');

  // Filters
  if (params.period) {
    url.searchParams.set('period', `eq.${params.period}`);
  }
  if (params.report_type) {
    url.searchParams.set('report_type', `eq.${params.report_type}`);
  }
  if (params.published !== undefined) {
    url.searchParams.set('published', `eq.${params.published}`);
  }
  if (params.generated_by) {
    url.searchParams.set('generated_by', `eq.${params.generated_by}`);
  }
  if (params.search) {
    url.searchParams.set('title', `ilike.%${params.search}%`);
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
    return errorResponse('查询分析报告失败', response.status);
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

async function getSingleReport(env: Env, id: string) {
  const url = new URL(supabaseUrl(env, 'analysis_reports'));
  url.searchParams.set('id', `eq.${id}`);
  url.searchParams.set('select', '*');
  url.searchParams.set('limit', '1');

  const headers = supabaseHeaders(env);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    return errorResponse('查询分析报告失败', response.status);
  }

  const records = await response.json() as Record<string, unknown>[];
  if (records.length === 0) {
    return errorResponse('分析报告不存在', 404);
  }

  return jsonResponse({ data: records[0] });
}

// ==================== POST: Create report ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as {
      id?: string;
      period: string;
      report_type: string;
      title: string;
      content?: string;
      summary_data?: Record<string, unknown>;
      charts_data?: Record<string, unknown>;
      generated_by?: string;
      published?: boolean;
    };

    if (!body.period) {
      return errorResponse('缺少必要字段: period');
    }
    if (!body.report_type) {
      return errorResponse('缺少必要字段: report_type');
    }
    if (!body.title) {
      return errorResponse('缺少必要字段: title');
    }

    const row: Record<string, unknown> = {
      period: body.period,
      report_type: body.report_type,
      title: body.title,
      content: body.content || '',
      summary_data: body.summary_data || {},
      charts_data: body.charts_data || {},
      generated_by: body.generated_by || null,
      published: body.published || false,
    };

    if (body.id) {
      row.id = body.id;
    }

    const response = await fetch(supabaseUrl(env, 'analysis_reports'), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(row),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase create error:', errorText);
      return errorResponse('创建分析报告失败', response.status);
    }

    const created = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(created) ? created[0] : created;

    return jsonResponse({ data: record }, 201);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Reports POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update report ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as {
      id: string;
      period?: string;
      report_type?: string;
      title?: string;
      content?: string;
      summary_data?: Record<string, unknown>;
      charts_data?: Record<string, unknown>;
      generated_by?: string;
      published?: boolean;
    };

    if (!body.id) {
      return errorResponse('缺少必要字段: id');
    }

    const updates: Record<string, unknown> = {};
    if (body.period !== undefined) updates.period = body.period;
    if (body.report_type !== undefined) updates.report_type = body.report_type;
    if (body.title !== undefined) updates.title = body.title;
    if (body.content !== undefined) updates.content = body.content;
    if (body.summary_data !== undefined) updates.summary_data = body.summary_data;
    if (body.charts_data !== undefined) updates.charts_data = body.charts_data;
    if (body.generated_by !== undefined) updates.generated_by = body.generated_by;
    if (body.published !== undefined) updates.published = body.published;

    const url = new URL(supabaseUrl(env, 'analysis_reports'));
    url.searchParams.set('id', `eq.${body.id}`);

    const response = await fetch(url.toString(), {
      method: 'PATCH',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase update error:', errorText);
      return errorResponse('更新分析报告失败', response.status);
    }

    const updated = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(updated) ? updated[0] : updated;

    return jsonResponse({ data: record });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Reports PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete report ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const params = parseQueryParams(request);

    let reportId = params.id;
    if (!reportId) {
      try {
        const body = await request.json() as { id?: string };
        reportId = body.id;
      } catch {
        // No body
      }
    }

    if (!reportId) {
      return errorResponse('缺少必要参数: id');
    }

    const url = new URL(supabaseUrl(env, 'analysis_reports'));
    url.searchParams.set('id', `eq.${reportId}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('删除分析报告失败', response.status);
    }

    return jsonResponse({ success: true, message: '分析报告已删除' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Reports DELETE error:', error);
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
