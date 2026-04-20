// Quality Notices CRUD - Cloudflare Pages Function
// Uses quality_notices + quality_notice_issues tables
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { authenticateRequest, hasRole, canManageNotices, canSubmitRectification, canVerifyRectification, type AuthUser } from './_auth';

// ==================== Auth middleware wrapper ====================
async function withAuth(request: Request): Promise<{ user: AuthUser } | Response> {
  const user = await authenticateRequest(request);
  if (!user) {
    return errorResponse('未登录，请先登录', 401);
  }
  return { user };
}

// ==================== Notification helper (fire-and-forget) ====================
async function triggerNoticeNotification(env: Env, payload: {
  notice_id?: string;
  event_type: string;
  title: string;
  message_data?: Record<string, unknown>;
}) {
  try {
    const settingUrl = new URL(supabaseUrl(env, 'system_configs'));
    settingUrl.searchParams.set('key', 'in.(wecom_enabled,wecom_webhook_url)');
    settingUrl.searchParams.set('select', 'key,value');

    const settingResp = await fetch(settingUrl.toString(), { headers: supabaseHeaders(env) });
    if (!settingResp.ok) return;

    const settings = await settingResp.json() as Array<{ key: string; value: string }>;
    const settingsMap: Record<string, string> = {};
    for (const s of settings) settingsMap[s.key] = s.value;

    if (settingsMap.wecom_enabled !== 'true') return;
    if (!settingsMap.wecom_webhook_url) return;

    const data = payload.message_data || {};
    const content = [
      '## 质量整改通知单',
      `> **项目：** ${data.projectName || '未指定'}`,
      `> **接收人：** ${data.receiver || '未指定'}`,
      `> **检查人：** ${data.inspector || '未指定'}`,
      `> **问题数量：** ${data.issueCount || 0} 项`,
      `> **完成期限：** ${data.completionDeadline || '未指定'}`,
      '',
      '**请注意及时处理整改事项。**',
    ].join('\n');

    const webhookResp = await fetch(settingsMap.wecom_webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'markdown', markdown: { content } }),
    });

    const respText = await webhookResp.text();
    const respData = JSON.parse(respText);

    await fetch(supabaseUrl(env, 'notification_logs'), {
      method: 'POST',
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        notice_id: payload.notice_id || null,
        channel: 'wecom',
        event_type: payload.event_type,
        title: payload.title,
        content,
        status: respData.errcode === 0 ? 'sent' : 'failed',
        error: respData.errcode === 0 ? null : respText,
        sent_at: respData.errcode === 0 ? new Date().toISOString() : null,
      }),
    });
  } catch (err) {
    console.error('triggerNoticeNotification error:', err);
  }
}

// ==================== GET: List notices or get single notice ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const authResult = await withAuth(request);
    if (authResult instanceof Response) return authResult;
    const { user } = authResult;

    const params = parseQueryParams(request);

    // If id param provided, get single notice with issues
    if (params.id) {
      return getSingleNotice(env, params.id, user);
    }

    return listNotices(env, params, user);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Notices GET error:', error);
    return errorResponse(message, 500);
  }
};

async function listNotices(env: Env, params: Record<string, string>, user: AuthUser) {
  const url = new URL(supabaseUrl(env, 'quality_notices'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'created_at.desc');

  // Role-based data filtering
  if (user.role === 'division_user' && user.division_id) {
    url.searchParams.set('division_id', `eq.${user.division_id}`);
  } else if (user.role === 'project_user' && user.project_id) {
    url.searchParams.set('project_id', `eq.${user.project_id}`);
  }

  // Explicit filters (only allow if user has view_all permission, or they match their scope)
  if (params.project_id) {
    if (user.role === 'company_admin' || user.role === 'tech_dept') {
      url.searchParams.set('project_id', `eq.${params.project_id}`);
    } else if (user.role === 'project_user' && params.project_id !== user.project_id) {
      return errorResponse('无权查看其他项目的数据', 403);
    }
  }
  if (params.division_id) {
    if (user.role === 'company_admin' || user.role === 'tech_dept') {
      url.searchParams.set('division_id', `eq.${params.division_id}`);
    } else if (user.role === 'division_user' && params.division_id !== user.division_id) {
      return errorResponse('无权查看其他事业部的数据', 403);
    }
  }
  if (params.status) {
    url.searchParams.set('status', `eq.${params.status}`);
  }
  if (params.start_date) {
    url.searchParams.set('created_at', `gte.${params.start_date}`);
  }
  if (params.end_date) {
    url.searchParams.set('created_at', `lte.${params.end_date}`);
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
    return errorResponse('查询通知单失败', response.status);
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

async function getSingleNotice(env: Env, id: string, user: AuthUser) {
  // Get the notice
  const noticeUrl = new URL(supabaseUrl(env, 'quality_notices'));
  noticeUrl.searchParams.set('id', `eq.${id}`);
  noticeUrl.searchParams.set('select', '*');
  noticeUrl.searchParams.set('limit', '1');

  const headers = supabaseHeaders(env);

  const noticeResponse = await fetch(noticeUrl.toString(), {
    method: 'GET',
    headers,
  });

  if (!noticeResponse.ok) {
    return errorResponse('查询通知单失败', noticeResponse.status);
  }

  const notices = await noticeResponse.json() as Record<string, unknown>[];
  if (notices.length === 0) {
    return errorResponse('通知单不存在', 404);
  }

  const notice = notices[0];

  // Permission check: verify user can access this notice
  if (user.role === 'division_user' && user.division_id && notice.division_id !== user.division_id) {
    return errorResponse('无权查看其他事业部的通知单', 403);
  }
  if (user.role === 'project_user' && user.project_id && notice.project_id !== user.project_id) {
    return errorResponse('无权查看其他项目的通知单', 403);
  }

  // Get associated issues
  const issuesUrl = new URL(supabaseUrl(env, 'quality_notice_issues'));
  issuesUrl.searchParams.set('notice_id', `eq.${id}`);
  issuesUrl.searchParams.set('select', '*');
  issuesUrl.searchParams.set('order', 'issue_number.asc,sort_order.asc');

  const issuesResponse = await fetch(issuesUrl.toString(), {
    method: 'GET',
    headers,
  });

  let issues: Record<string, unknown>[] = [];
  if (issuesResponse.ok) {
    issues = await issuesResponse.json();
  }

  return jsonResponse({
    data: {
      ...notice,
      issues,
    },
  });
}

// ==================== POST: Create notice + issues (admin/tech only) ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const authResult = await withAuth(request);
    if (authResult instanceof Response) return authResult;
    const { user } = authResult;

    // Permission check: only admin/tech/division can create notices
    if (!canManageNotices(user)) {
      return errorResponse('无权创建通知单，仅公司总部、事业部工程技术部可开具整改单', 403);
    }

    const body = await request.json() as {
      id?: string;
      basic_info: Record<string, unknown>;
      issues?: Array<Record<string, unknown>>;
      project_id?: string | null;
      project_name?: string | null;
      division_id?: string | null;
      division_name?: string | null;
      organization_id?: string | null;
      sub_project_category_id?: string | null;
      sub_project_category_name?: string | null;
      status?: string;
      issue_count?: number;
    };

    if (!body.basic_info) {
      return errorResponse('缺少必要字段: basic_info');
    }

    // Build the notice row
    const row: Record<string, unknown> = {
      basic_info: body.basic_info,
      project_id: body.project_id || null,
      project_name: body.project_name || null,
      division_id: body.division_id || null,
      division_name: body.division_name || null,
      organization_id: body.organization_id || null,
      sub_project_category_id: body.sub_project_category_id || null,
      sub_project_category_name: body.sub_project_category_name || null,
      status: body.status || 'draft',
      issue_count: body.issue_count || (body.issues?.length || 0),
      created_by: user.id,
    };

    if (body.id) {
      row.id = body.id;
    }

    // Create the notice
    const createResponse = await fetch(supabaseUrl(env, 'quality_notices'), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(row),
    });

    if (!createResponse.ok) {
      const errorText = await createResponse.text();
      console.error('Supabase create notice error:', errorText);
      return errorResponse('创建通知单失败', createResponse.status);
    }

    const createdNotices = await createResponse.json() as Record<string, unknown>[];
    const createdNotice = Array.isArray(createdNotices) ? createdNotices[0] : createdNotices;
    const noticeId = createdNotice.id as string;

    // Create issues if provided
    let createdIssues: Record<string, unknown>[] = [];
    if (body.issues && body.issues.length > 0) {
      const issueRows = body.issues.map((issue, index) => ({
        notice_id: noticeId,
        issue_number: issue.issue_number || (index + 1),
        description: issue.description || '',
        category_id: issue.category_id || null,
        category_name: issue.category_name || null,
        sub_category_id: issue.sub_category_id || null,
        sub_category_name: issue.sub_category_name || null,
        rectification_requirement: issue.rectification_requirement || null,
        deadline: issue.deadline || null,
        photo_urls: issue.photo_urls || [],
        sort_order: issue.sort_order || index,
      }));

      const issuesResponse = await fetch(supabaseUrl(env, 'quality_notice_issues'), {
        method: 'POST',
        headers: supabaseHeaders(env, 'return=representation'),
        body: JSON.stringify(issueRows),
      });

      if (issuesResponse.ok) {
        createdIssues = await issuesResponse.json() as Record<string, unknown>[];
      } else {
        console.error('Failed to create issues (non-fatal):', await issuesResponse.text());
      }
    }

    const result = jsonResponse({
      data: {
        ...createdNotice,
        issues: createdIssues,
      },
    }, 201);

    // ==================== Async: Trigger WeCom notification ====================
    // If status is 'sent', notify recipients
    const finalStatus = body.status || 'draft';
    if (finalStatus === 'sent') {
      context.waitUntil((async () => {
        try {
          const basicInfo = body.basic_info as Record<string, unknown> | undefined;
          const innerBasicInfo = basicInfo?.basicInfo as Record<string, unknown> | undefined;

          await triggerNoticeNotification(env, {
            notice_id: noticeId,
            event_type: 'notice_sent',
            title: '质量整改通知单已发送',
            message_data: {
              projectName: body.project_name || innerBasicInfo?.projectName || null,
              receiver: innerBasicInfo?.receiver || body.basic_info?.receivingUnit || null,
              inspector: innerBasicInfo?.inspector || null,
              issueCount: body.issues?.length || 0,
              completionDeadline: innerBasicInfo?.completionDeadline || null,
            },
          });
        } catch (err) {
          console.error('Notice notification trigger failed:', err);
        }
      })());
    }

    return result;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Notices POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update notice + upsert issues ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const authResult = await withAuth(request);
    if (authResult instanceof Response) return authResult;
    const { user } = authResult;

    const body = await request.json() as {
      id: string;
      basic_info?: Record<string, unknown>;
      issues?: Array<Record<string, unknown>>;
      project_id?: string | null;
      project_name?: string | null;
      division_id?: string | null;
      division_name?: string | null;
      organization_id?: string | null;
      sub_project_category_id?: string | null;
      sub_project_category_name?: string | null;
      status?: string;
      sent_at?: string | null;
      sent_to?: string[] | null;
      issue_count?: number;
    };

    if (!body.id) {
      return errorResponse('缺少必要字段: id');
    }

    // Permission check: only admin/tech can edit notice details
    // But allow project_user to update status (for rectification submission)
    // And allow division_user to update status (for rectification verification)
    const isStatusOnlyUpdate = Object.keys(body).length === 2 && 'id' in body && 'status' in body;
    if (isStatusOnlyUpdate) {
      // Check permission based on role
      if (user.role === 'project_user' && !canSubmitRectification(user)) {
        return errorResponse('无权更新通知单状态', 403);
      }
    } else if (!canManageNotices(user)) {
      return errorResponse('无权修改通知单，仅公司总部、事业部工程技术部可操作', 403);
    }

    // Build update fields for the notice
    const updates: Record<string, unknown> = {};
    if (body.basic_info !== undefined) updates.basic_info = body.basic_info;
    if (body.project_id !== undefined) updates.project_id = body.project_id;
    if (body.project_name !== undefined) updates.project_name = body.project_name;
    if (body.division_id !== undefined) updates.division_id = body.division_id;
    if (body.division_name !== undefined) updates.division_name = body.division_name;
    if (body.organization_id !== undefined) updates.organization_id = body.organization_id;
    if (body.sub_project_category_id !== undefined) updates.sub_project_category_id = body.sub_project_category_id;
    if (body.sub_project_category_name !== undefined) updates.sub_project_category_name = body.sub_project_category_name;
    if (body.status !== undefined) updates.status = body.status;
    if (body.sent_at !== undefined) updates.sent_at = body.sent_at;
    if (body.sent_to !== undefined) updates.sent_to = body.sent_to;
    if (body.issue_count !== undefined) updates.issue_count = body.issue_count;

    if (Object.keys(updates).length > 0) {
      const url = new URL(supabaseUrl(env, 'quality_notices'));
      url.searchParams.set('id', `eq.${body.id}`);

      const response = await fetch(url.toString(), {
        method: 'PATCH',
        headers: supabaseHeaders(env, 'return=representation'),
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('Supabase update error:', errorText);
        return errorResponse('更新通知单失败', response.status);
      }
    }

    // Upsert issues if provided (only admin/tech)
    if (body.issues && canManageNotices(user)) {
      // Delete existing issues for this notice
      const deleteUrl = new URL(supabaseUrl(env, 'quality_notice_issues'));
      deleteUrl.searchParams.set('notice_id', `eq.${body.id}`);

      await fetch(deleteUrl.toString(), {
        method: 'DELETE',
        headers: supabaseHeaders(env),
      });

      // Re-create all issues
      if (body.issues.length > 0) {
        const issueRows = body.issues.map((issue, index) => ({
          notice_id: body.id,
          issue_number: issue.issue_number || (index + 1),
          description: issue.description || '',
          category_id: issue.category_id || null,
          category_name: issue.category_name || null,
          sub_category_id: issue.sub_category_id || null,
          sub_category_name: issue.sub_category_name || null,
          rectification_requirement: issue.rectification_requirement || null,
          deadline: issue.deadline || null,
          photo_urls: issue.photo_urls || [],
          sort_order: issue.sort_order || index,
        }));

        await fetch(supabaseUrl(env, 'quality_notice_issues'), {
          method: 'POST',
          headers: supabaseHeaders(env),
          body: JSON.stringify(issueRows),
        });
      }
    }

    // Return the updated notice with issues
    return getSingleNotice(env, body.id, user);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Notices PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete notice (admin/tech only) ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const authResult = await withAuth(request);
    if (authResult instanceof Response) return authResult;
    const { user } = authResult;

    // Permission check
    if (!canManageNotices(user)) {
      return errorResponse('无权删除通知单，仅公司总部、事业部工程技术部可操作', 403);
    }

    const params = parseQueryParams(request);

    let noticeId = params.id;
    if (!noticeId) {
      try {
        const body = await request.json() as { id?: string };
        noticeId = body.id;
      } catch {
        // No body
      }
    }

    if (!noticeId) {
      return errorResponse('缺少必要参数: id');
    }

    // Delete issues first (in case cascade isn't set up)
    const deleteIssuesUrl = new URL(supabaseUrl(env, 'quality_notice_issues'));
    deleteIssuesUrl.searchParams.set('notice_id', `eq.${noticeId}`);
    await fetch(deleteIssuesUrl.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    // Delete the notice
    const url = new URL(supabaseUrl(env, 'quality_notices'));
    url.searchParams.set('id', `eq.${noticeId}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('删除通知单失败', response.status);
    }

    return jsonResponse({ success: true, message: '通知单已删除' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Notices DELETE error:', error);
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
