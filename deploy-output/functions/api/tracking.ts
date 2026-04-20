// Improvement Tracking CRUD - Cloudflare Pages Function
// Uses improvement_tracking table for 整改闭环跟踪
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { authenticateRequest, canManageNotices, canCreateNotice, canSubmitRectification, canVerifyRectification, type AuthUser } from './_auth';

// ==================== Valid status transitions ====================
const VALID_TRANSITIONS: Record<string, string[]> = {
  pending: ['in_progress', 'submitted'],
  in_progress: ['submitted'],
  submitted: ['verified', 'rejected'],
  rejected: ['submitted', 'in_progress'],
  verified: ['closed'],
  closed: [],
};

function isValidTransition(from: string, to: string): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

// Auth middleware
async function requireAuth(request: Request): Promise<AuthUser | Response> {
  const user = await authenticateRequest(request);
  if (!user) return errorResponse('未登录，请先登录', 401);
  return user;
}

// ==================== Notification helper (fire-and-forget) ====================
async function triggerNotification(env: Env, payload: {
  notice_id?: string;
  tracking_id?: string;
  event_type: string;
  title: string;
  message_data?: Record<string, unknown>;
}) {
  try {
    // Check if WeCom is enabled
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

    // Build WeCom markdown message based on event type
    let content = '';
    const data = payload.message_data || {};

    if (payload.event_type === 'rectification_submitted') {
      content = [
        '## 整改反馈已提交',
        `> **项目：** ${data.projectName || '未指定'}`,
        `> **提交人：** ${data.submitter || '未指定'}`,
        '',
        '**请及时验证整改结果。**',
      ].join('\n');
    } else if (payload.event_type === 'rectification_verified') {
      const passOrFail = data.result === 'pass' ? '通过' : '未通过';
      content = [
        '## 整改验证结果通知',
        `> **项目：** ${data.projectName || '未指定'}`,
        `> **验证人：** ${data.verifier || '未指定'}`,
        `> **验证结果：** ${passOrFail}`,
        '',
        data.result === 'pass' ? '**整改事项已闭环。**' : '**请按验证意见重新整改。**',
      ].join('\n');
    } else if (payload.event_type === 'notice_sent') {
      content = [
        '## 质量整改通知单',
        `> **项目：** ${data.projectName || '未指定'}`,
        `> **接收人：** ${data.receiver || '未指定'}`,
        `> **问题数量：** ${data.issueCount || 0} 项`,
        `> **完成期限：** ${data.completionDeadline || '未指定'}`,
        '',
        '**请注意及时处理整改事项。**',
      ].join('\n');
    } else if (payload.event_type === 'deadline_reminder') {
      content = [
        `## 整改到期提醒`,
        `> **项目：** ${data.projectName || '未指定'}`,
        `> **接收人：** ${data.receiver || '未指定'}`,
        `> **待整改问题：** ${data.pendingCount || 0} 项`,
        '',
        '**请尽快完成整改并提交反馈。**',
      ].join('\n');
    }

    if (!content) return;

    // Send to WeCom webhook
    const webhookResp = await fetch(settingsMap.wecom_webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'markdown',
        markdown: { content },
      }),
    });

    const respText = await webhookResp.text();

    // Log to notification_logs
    const respData = JSON.parse(respText);
    await fetch(supabaseUrl(env, 'notification_logs'), {
      method: 'POST',
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        notice_id: payload.notice_id || null,
        tracking_id: payload.tracking_id || null,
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
    console.error('triggerNotification error:', err);
  }
}

// ==================== GET: List tracking records ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    const params = parseQueryParams(request);

    if (params.id) {
      return getSingleTracking(env, params.id, user);
    }

    return listTracking(env, params, user);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Tracking GET error:', error);
    return errorResponse(message, 500);
  }
};

async function listTracking(env: Env, params: Record<string, string>, user: AuthUser) {
  const url = new URL(supabaseUrl(env, 'improvement_tracking'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'created_at.desc');

  // Filters
  if (params.notice_id) {
    url.searchParams.set('notice_id', `eq.${params.notice_id}`);
  }
  if (params.issue_id) {
    url.searchParams.set('issue_id', `eq.${params.issue_id}`);
  }
  if (params.status) {
    const statuses = params.status.split(',');
    if (statuses.length === 1) {
      url.searchParams.set('status', `eq.${statuses[0]}`);
    } else {
      url.searchParams.set('status', `in.(${statuses.join(',')})`);
    }
  }
  if (params.assigned_to) {
    url.searchParams.set('assigned_to', `eq.${params.assigned_to}`);
  }
  if (params.overdue === 'true') {
    url.searchParams.set('status', 'in.(pending,in_progress)');
    url.searchParams.set('deadline', `lt.${new Date().toISOString().split('T')[0]}`);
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
    return errorResponse('查询跟踪记录失败', response.status);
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

async function getSingleTracking(env: Env, id: string, user: AuthUser) {
  const url = new URL(supabaseUrl(env, 'improvement_tracking'));
  url.searchParams.set('id', `eq.${id}`);
  url.searchParams.set('select', '*');
  url.searchParams.set('limit', '1');

  const headers = supabaseHeaders(env);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    return errorResponse('查询跟踪记录失败', response.status);
  }

  const records = await response.json() as Record<string, unknown>[];
  if (records.length === 0) {
    return errorResponse('跟踪记录不存在', 404);
  }

  return jsonResponse({ data: records[0] });
}

// ==================== POST: Create tracking record (admin/tech only) ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    // division_user can also create tracking records (first assignment)
    if (!canCreateNotice(user)) {
      return errorResponse('无权创建跟踪记录', 403);
    }

    const body = await request.json() as {
      id?: string;
      notice_id: string;
      issue_id: string;
      assigned_to?: string;
      deadline?: string | null;
      status?: string;
    };

    if (!body.notice_id) {
      return errorResponse('缺少必要字段: notice_id');
    }
    if (!body.issue_id) {
      return errorResponse('缺少必要字段: issue_id');
    }

    const row: Record<string, unknown> = {
      notice_id: body.notice_id,
      issue_id: body.issue_id,
      status: body.status || 'pending',
      assigned_to: body.assigned_to || null,
      deadline: body.deadline || null,
    };

    if (body.id) {
      row.id = body.id;
    }

    const response = await fetch(supabaseUrl(env, 'improvement_tracking'), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(row),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase create error:', errorText);
      if (response.status === 409) {
        return errorResponse('该问题已存在跟踪记录', 409);
      }
      return errorResponse('创建跟踪记录失败', response.status);
    }

    const created = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(created) ? created[0] : created;

    return jsonResponse({ data: record }, 201);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Tracking POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Update tracking record ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    const body = await request.json() as {
      id: string;
      status?: string;
      assigned_to?: string;
      deadline?: string | null;
      // Submission fields (project_user)
      submitted_by?: string;
      submission_description?: string;
      submission_photos?: string[] | null;
      // Verification fields (division_user)
      verified_by?: string;
      verification_result?: 'pass' | 'fail';
      verification_notes?: string;
    };

    if (!body.id) {
      return errorResponse('缺少必要字段: id');
    }

    // Permission checks based on action type
    if (body.status === 'submitted' || body.submission_description || body.submission_photos) {
      // Submitting rectification feedback - project_user, admin, tech
      if (!canSubmitRectification(user)) {
        return errorResponse('无权提交整改反馈，仅项目部可填写', 403);
      }
    }
    if (body.verification_result || body.verification_notes || body.status === 'verified' || body.status === 'rejected') {
      // Verifying rectification - division_user, admin, tech
      if (!canVerifyRectification(user)) {
        return errorResponse('无权验证整改反馈，仅事业部可验证', 403);
      }
    }

    // Fetch current record to validate status transition
    const currentUrl = new URL(supabaseUrl(env, 'improvement_tracking'));
    currentUrl.searchParams.set('id', `eq.${body.id}`);
    currentUrl.searchParams.set('select', 'id,status');
    currentUrl.searchParams.set('limit', '1');

    const currentResponse = await fetch(currentUrl.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    if (!currentResponse.ok) {
      return errorResponse('查询跟踪记录失败', currentResponse.status);
    }

    const currentRecords = await currentResponse.json() as { id: string; status: string }[];
    if (currentRecords.length === 0) {
      return errorResponse('跟踪记录不存在', 404);
    }
    const currentStatus = currentRecords[0].status;

    // Validate status transition
    if (body.status && body.status !== currentStatus) {
      if (!isValidTransition(currentStatus, body.status)) {
        return errorResponse(
          `无效的状态转换: ${currentStatus} → ${body.status}。允许的转换: ${VALID_TRANSITIONS[currentStatus].join(', ') || '无'}`
        );
      }
    }

    // Build update fields
    const updates: Record<string, unknown> = {};

    if (body.status !== undefined) updates.status = body.status;
    if (body.assigned_to !== undefined) updates.assigned_to = body.assigned_to;
    if (body.deadline !== undefined) updates.deadline = body.deadline;

    // Auto-set submission fields when status is 'submitted'
    if (body.status === 'submitted') {
      updates.submitted_at = new Date().toISOString();
      updates.submitted_by = body.submitted_by || user.display_name || null;
      updates.submission_description = body.submission_description || null;
      updates.submission_photos = body.submission_photos || null;
    }

    // Handle verification
    if (body.status === 'submitted' && body.verification_result) {
      updates.verified_at = new Date().toISOString();
      updates.verified_by = body.verified_by || user.display_name || null;
      updates.verification_result = body.verification_result;
      updates.verification_notes = body.verification_notes || null;

      if (body.verification_result === 'pass') {
        updates.status = 'verified';
      } else if (body.verification_result === 'fail') {
        updates.status = 'rejected';
      }
    }

    if (currentStatus === 'submitted' && body.verification_result) {
      updates.verified_at = new Date().toISOString();
      updates.verified_by = body.verified_by || user.display_name || null;
      updates.verification_result = body.verification_result;
      updates.verification_notes = body.verification_notes || null;

      if (body.verification_result === 'pass') {
        updates.status = 'verified';
      } else if (body.verification_result === 'fail') {
        updates.status = 'rejected';
      }
    }

    const url = new URL(supabaseUrl(env, 'improvement_tracking'));
    url.searchParams.set('id', `eq.${body.id}`);

    const response = await fetch(url.toString(), {
      method: 'PATCH',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase update error:', errorText);
      return errorResponse('更新跟踪记录失败', response.status);
    }

    const updated = await response.json() as Record<string, unknown>[];
    const record = Array.isArray(updated) ? updated[0] : updated;

    // ==================== Async: Trigger WeCom notifications ====================
    // Fire-and-forget: don't block the response
    context.waitUntil((async () => {
      try {
        const newStatus = updates.status as string;
        const trackingRecord = record as Record<string, unknown>;

        // Notify on rectification submission
        if (newStatus === 'submitted') {
          await triggerNotification(env, {
            notice_id: trackingRecord.notice_id as string,
            tracking_id: trackingRecord.id as string,
            event_type: 'rectification_submitted',
            title: '整改反馈已提交',
            message_data: {
              projectName: trackingRecord.project_name || null,
              submitter: user.display_name,
            },
          });
        }

        // Notify on verification result
        if (newStatus === 'verified' || newStatus === 'rejected') {
          await triggerNotification(env, {
            notice_id: trackingRecord.notice_id as string,
            tracking_id: trackingRecord.id as string,
            event_type: 'rectification_verified',
            title: '整改验证结果通知',
            message_data: {
              projectName: trackingRecord.project_name || null,
              verifier: user.display_name,
              result: newStatus === 'verified' ? 'pass' : 'fail',
            },
          });
        }
      } catch (notifyErr) {
        console.error('Notification trigger failed:', notifyErr);
      }
    })());

    return jsonResponse({ data: record });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Tracking PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== DELETE: Delete tracking record (admin/tech only) ====================
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await requireAuth(request);
    if (user instanceof Response) return user;

    if (!canCreateNotice(user)) {
      return errorResponse('无权删除跟踪记录', 403);
    }

    const params = parseQueryParams(request);

    let trackingId = params.id;
    if (!trackingId) {
      try {
        const body = await request.json() as { id?: string };
        trackingId = body.id;
      } catch {
        // No body
      }
    }

    if (!trackingId) {
      return errorResponse('缺少必要参数: id');
    }

    const url = new URL(supabaseUrl(env, 'improvement_tracking'));
    url.searchParams.set('id', `eq.${trackingId}`);

    const response = await fetch(url.toString(), {
      method: 'DELETE',
      headers: supabaseHeaders(env),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', errorText);
      return errorResponse('删除跟踪记录失败', response.status);
    }

    return jsonResponse({ success: true, message: '跟踪记录已删除' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Tracking DELETE error:', error);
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
