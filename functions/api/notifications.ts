// WeCom (企业微信) Notification API - Cloudflare Pages Function
// Send messages via WeCom Group Robot Webhook
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders } from './_utils';
import { authenticateRequest, canPushNotification, canViewNotificationLogs, canConfigurePush } from './_auth';

interface WeComMessage {
  msgtype: 'markdown' | 'text';
  markdown?: { content: string };
  text?: { content: string; mentioned_list?: string[] };
}

interface NotificationEvent {
  notice_id?: string;
  tracking_id?: string;
  event_type: 'notice_sent' | 'rectification_submitted' | 'rectification_verified' | 'deadline_reminder';
  recipient_name?: string;
  title: string;
  content: string;
  webhook_url?: string;
}

// Log notification to database
async function logNotification(
  env: Env,
  event: NotificationEvent,
  status: 'sent' | 'failed',
  error?: string,
  response?: string
) {
  try {
    await fetch(supabaseUrl(env, 'notification_logs'), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation'),
      body: JSON.stringify({
        notice_id: event.notice_id || null,
        tracking_id: event.tracking_id || null,
        channel: 'wecom',
        event_type: event.event_type,
        recipient: event.recipient_name || null,
        title: event.title,
        content: event.content,
        status,
        error: error || null,
        webhook_response: response ? response.slice(0, 1000) : null,
        sent_at: status === 'sent' ? new Date().toISOString() : null,
      }),
    });
  } catch (logErr) {
    console.error('Failed to log notification:', logErr);
  }
}

// Send WeCom webhook message
async function sendWeComMessage(webhookUrl: string, message: WeComMessage): Promise<{ success: boolean; response: string }> {
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });

  const text = await response.text();
  const data = JSON.parse(text);

  if (data.errcode !== 0) {
    return { success: false, response: JSON.stringify(data) };
  }

  return { success: true, response: text };
}

// Fetch setting from database
async function getSetting(env: Env, key: string): Promise<string> {
  const url = new URL(supabaseUrl(env, 'system_configs'));
  url.searchParams.set('key', `eq.${key}`);
  url.searchParams.set('select', 'value');
  url.searchParams.set('limit', '1');

  const resp = await fetch(url.toString(), { headers: supabaseHeaders(env) });
  if (!resp.ok) return '';

  const rows = await resp.json() as Array<{ value: string }>;
  return rows.length > 0 ? rows[0].value : '';
}

// Check if a specific notification type is enabled
async function isNotificationEnabled(env: Env, settingKey: string): Promise<boolean> {
  const val = await getSetting(env, settingKey);
  return val === 'true';
}

// Build markdown message for notice sent event
function buildNoticeSentMessage(data: {
  projectName?: string;
  divisionName?: string;
  issueCount?: number;
  receiver?: string;
  inspector?: string;
  completionDeadline?: string;
  noticeId?: string;
}): string {
  // Build detail page link
  const siteUrl = 'https://q-notice.csci-sd.site';
  const detailLink = data.noticeId ? `[👉 点击查看完整通知单详情](${siteUrl}/#/notice/${data.noticeId})` : '';

  const lines = [
    `## 质量整改通知单`,
    `> **项目：** ${data.projectName || '未指定'}`,
    `> **事业部：** ${data.divisionName || '未指定'}`,
    `> **接收人：** ${data.receiver || '未指定'}`,
    `> **检查人：** ${data.inspector || '未指定'}`,
    `> **问题数量：** ${data.issueCount || 0} 项`,
    `> **完成期限：** ${data.completionDeadline || '未指定'}`,
    '',
    detailLink,
    '',
    `**请注意及时处理整改事项。**`,
  ];
  return lines.join('\n');
}

// Build markdown message for rectification submitted
function buildRectificationSubmittedMessage(data: {
  projectName?: string;
  submitter?: string;
  issueCount?: number;
}): string {
  const lines = [
    `## 整改反馈已提交`,
    `> **项目：** ${data.projectName || '未指定'}`,
    `> **提交人：** ${data.submitter || '未指定'}`,
    `> **问题数量：** ${data.issueCount || 0} 项`,
    '',
    `**请及时验证整改结果。**`,
  ];
  return lines.join('\n');
}

// Build markdown message for rectification verified
function buildRectificationVerifiedMessage(data: {
  projectName?: string;
  verifier?: string;
  result?: string;
}): string {
  const resultText = data.result === 'pass' ? '✅ 验证通过' : '❌ 验证未通过，需重新整改';
  const lines = [
    `## 整改验证结果通知`,
    `> **项目：** ${data.projectName || '未指定'}`,
    `> **验证人：** ${data.verifier || '未指定'}`,
    `> **验证结果：** ${resultText}`,
    '',
    data.result === 'pass'
      ? '**整改事项已闭环。**'
      : '**请按验证意见重新整改并提交。**',
  ];
  return lines.join('\n');
}

// Build markdown message for deadline reminder
function buildDeadlineReminderMessage(data: {
  projectName?: string;
  receiver?: string;
  daysLeft?: number;
  pendingCount?: number;
}): string {
  const urgency = (data.daysLeft || 0) <= 1 ? '🔴 **即将到期！**' : `⏰ 还剩 **${data.daysLeft}** 天`;
  const lines = [
    `## 整改到期提醒 ${urgency}`,
    `> **项目：** ${data.projectName || '未指定'}`,
    `> **接收人：** ${data.receiver || '未指定'}`,
    `> **待整改问题：** ${data.pendingCount || 0} 项`,
    '',
    `**请尽快完成整改并提交反馈。**`,
  ];
  return lines.join('\n');
}

// ==================== POST: Send notification ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录，请先登录', 401);
    }

    // All authenticated users can send push notifications
    // (canPushNotification now returns true for all roles)

    const body = await request.json() as NotificationEvent & {
      message_data?: Record<string, unknown>;
    };

    if (!body.event_type || !body.title) {
      return errorResponse('缺少必要参数: event_type, title');
    }

    // Check if WeCom is enabled
    const wecomEnabled = await isNotificationEnabled(env, 'wecom_enabled');
    if (!wecomEnabled) {
      return jsonResponse({
        success: false,
        message: '企业微信通知未启用',
        skipped: true,
      });
    }

    // Check if this specific event type notification is enabled
    const eventSettingMap: Record<string, string> = {
      notice_sent: 'wecom_notify_on_send',
      rectification_submitted: 'wecom_notify_on_submit',
      rectification_verified: 'wecom_notify_on_verify',
      deadline_reminder: 'wecom_notify_on_send', // Use same setting
    };
    const settingKey = eventSettingMap[body.event_type];
    if (settingKey) {
      const eventEnabled = await isNotificationEnabled(env, settingKey);
      if (!eventEnabled) {
        return jsonResponse({
          success: false,
          message: `${body.event_type} 通知未启用`,
          skipped: true,
        });
      }
    }

    // Get webhook URL
    const webhookUrl = body.webhook_url || await getSetting(env, 'wecom_webhook_url');
    if (!webhookUrl) {
      return errorResponse('未配置企业微信Webhook地址，请在系统设置中配置');
    }

    // Build message based on event type
    let markdownContent = body.content;
    const data = body.message_data || {};

    switch (body.event_type) {
      case 'notice_sent':
        markdownContent = buildNoticeSentMessage(data as Parameters<typeof buildNoticeSentMessage>[0]);
        break;
      case 'rectification_submitted':
        markdownContent = buildRectificationSubmittedMessage(data as Parameters<typeof buildRectificationSubmittedMessage>[0]);
        break;
      case 'rectification_verified':
        markdownContent = buildRectificationVerifiedMessage(data as Parameters<typeof buildRectificationVerifiedMessage>[0]);
        break;
      case 'deadline_reminder':
        markdownContent = buildDeadlineReminderMessage(data as Parameters<typeof buildDeadlineReminderMessage>[0]);
        break;
    }

    // Send the message
    const message: WeComMessage = {
      msgtype: 'markdown',
      markdown: { content: markdownContent },
    };

    const result = await sendWeComMessage(webhookUrl, message);

    // Log the notification
    await logNotification(env, body, result.success ? 'sent' : 'failed',
      result.success ? undefined : result.response,
      result.response
    );

    if (!result.success) {
      return errorResponse(`企业微信发送失败：${result.response}`, 500);
    }

    return jsonResponse({
      success: true,
      message: '通知发送成功',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '发送失败';
    console.error('WeCom notification error:', error);
    return errorResponse(`通知发送失败：${message}`, 500);
  }
};

// ==================== GET: List notification logs ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录', 401);
    }

    // Only admin can view all logs
    if (!canViewNotificationLogs(user)) {
      return errorResponse('仅系统管理员可查看通知日志', 403);
    }

    const url = new URL(request.url);
    const limit = parseInt(url.searchParams.get('limit') || '50', 10);
    const offset = parseInt(url.searchParams.get('offset') || '0', 10);

    const listUrl = new URL(supabaseUrl(env, 'notification_logs'));
    listUrl.searchParams.set('select', '*');
    listUrl.searchParams.set('order', 'created_at.desc');
    listUrl.searchParams.set('limit', String(limit));
    listUrl.searchParams.set('offset', String(offset));

    const resp = await fetch(listUrl.toString(), {
      headers: supabaseHeaders(env, 'count=exact'),
    });

    if (!resp.ok) {
      return errorResponse('查询通知日志失败', resp.status);
    }

    const contentRange = resp.headers.get('content-range');
    let total = 0;
    if (contentRange) {
      const parts = contentRange.split('/');
      if (parts[1] && parts[1] !== '*') {
        total = parseInt(parts[1], 10);
      }
    }

    const data = await resp.json();

    return jsonResponse({ data, total, limit, offset });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '查询失败';
    return errorResponse(message, 500);
  }
};

// ==================== PUT: Test webhook ====================
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录', 401);
    }

    if (!canConfigurePush(user)) {
      return errorResponse('仅系统管理员可操作', 403);
    }

    const body = await request.json() as { webhook_url?: string };

    const webhookUrl = body.webhook_url || await getSetting(env, 'wecom_webhook_url');
    if (!webhookUrl) {
      return errorResponse('请先配置Webhook地址');
    }

    // Send test message
    const testMessage: WeComMessage = {
      msgtype: 'markdown',
      markdown: {
        content: `## 测试消息\n> 发送时间：${new Date().toLocaleString('zh-CN')}\n> 发送人：${user.display_name}\n\n**企业微信通知配置正常，连接成功。**`,
      },
    };

    const result = await sendWeComMessage(webhookUrl, testMessage);

    if (!result.success) {
      return errorResponse(`测试发送失败：${result.response}`, 500);
    }

    return jsonResponse({
      success: true,
      message: '测试消息发送成功，请检查企业微信群是否收到',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '测试失败';
    return errorResponse(message, 500);
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
