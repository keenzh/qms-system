// Quality Alerts API - Cloudflare Pages Function
// CRUD for quality alerts, alert configs, and manual alert checking
import type { Env } from '../_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from '../_utils';

// ==================== GET: List alerts or get configs ====================
// Routes:
//   /api/alerts          - List alerts (with filters)
//   /api/alerts/config   - Get all alert configs
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const url = new URL(request.url);
    const pathParts = url.pathname.replace(/^\/api\/alerts\/?/, '').split('/').filter(Boolean);

    if (pathParts[0] === 'config') {
      return getAlertConfigs(env);
    }

    return listAlerts(env, parseQueryParams(request));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Alerts GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== List alerts with filters ====================
async function listAlerts(env: Env, params: Record<string, string>) {
  const url = new URL(supabaseUrl(env, 'quality_alerts'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'created_at.desc');

  // Filters
  if (params.is_resolved !== undefined) {
    url.searchParams.set('is_resolved', `eq.${params.is_resolved}`);
  }
  if (params.severity) {
    url.searchParams.set('severity', `eq.${params.severity}`);
  }
  if (params.alert_type) {
    url.searchParams.set('alert_type', `eq.${params.alert_type}`);
  }
  if (params.project_id) {
    url.searchParams.set('project_id', `eq.${params.project_id}`);
  }
  if (params.division_id) {
    url.searchParams.set('division_id', `eq.${params.division_id}`);
  }

  // Pagination
  const limit = params.limit ? parseInt(params.limit, 10) : 50;
  const offset = params.offset ? parseInt(params.offset, 10) : 0;
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env, 'count=exact'),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Supabase error:', errorText);
    return errorResponse('查询预警列表失败', response.status);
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

// ==================== Get alert configs ====================
async function getAlertConfigs(env: Env) {
  const url = new URL(supabaseUrl(env, 'quality_alert_configs'));
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'alert_type.asc');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env),
  });

  // If table doesn't exist or other error, return defaults
  if (!response.ok) {
    console.warn('Alert configs table not available, returning defaults');
    return jsonResponse({
      data: getDefaultConfigs(),
    });
  }

  let data: unknown[];
  try {
    data = await response.json();
  } catch {
    return jsonResponse({ data: getDefaultConfigs() });
  }

  // If no configs exist yet, return defaults
  if (!Array.isArray(data) || data.length === 0) {
    return jsonResponse({
      data: getDefaultConfigs(),
    });
  }

  return jsonResponse({ data });
}

/** Default alert configurations */
function getDefaultConfigs() {
  return [
    {
      alert_type: 'issue_spike',
      enabled: true,
      config: {
        label: '问题数量激增',
        description: '当通知单问题数量超过历史平均值的指定倍数时触发',
        threshold: 2.0,
        window_days: 30,
        min_sample_size: 5,
      },
    },
    {
      alert_type: 'overdue',
      enabled: true,
      config: {
        label: '整改逾期',
        description: '当整改问题超过截止日期仍未完成时触发',
        grace_days: 0,
        check_frequency: 'daily',
      },
    },
    {
      alert_type: 'recurring',
      enabled: true,
      config: {
        label: '重复发生问题',
        description: '同一项目相同分类问题在短期内重复出现',
        recurrence_window_days: 30,
        min_recurrence_count: 3,
      },
    },
    {
      alert_type: 'efficiency_decline',
      enabled: true,
      config: {
        label: '整改效率下降',
        description: '整改完成率或及时率低于历史平均水平',
        decline_threshold: 20,
        comparison_periods: 2,
      },
    },
    {
      alert_type: 'category_concentration',
      enabled: true,
      config: {
        label: '分类集中',
        description: '某一问题分类占比超过总量的指定百分比',
        concentration_threshold: 40,
        min_total_issues: 10,
      },
    },
    {
      alert_type: 'no_inspection',
      enabled: true,
      config: {
        label: '长时间未检查',
        description: '项目超过指定天数未发出整改通知单',
        no_inspection_days: 30,
      },
    },
  ];
}

// ==================== POST: Create alert or check alerts ====================
// Routes:
//   /api/alerts          - Create a new alert
//   /api/alerts/check    - Manually trigger alert check
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const url = new URL(request.url);
    const pathParts = url.pathname.replace(/^\/api\/alerts\/?/, '').split('/').filter(Boolean);

    if (pathParts[0] === 'check') {
      return checkAlerts(env);
    }

    return createAlert(env, await request.json());
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Alerts POST error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== Create a new alert ====================
async function createAlert(env: Env, body: Record<string, unknown>) {
  const validTypes = ['issue_spike', 'overdue', 'recurring', 'efficiency_decline', 'category_concentration', 'no_inspection'];
  const validSeverities = ['red', 'orange', 'yellow'];

  if (!body.alert_type || !validTypes.includes(body.alert_type as string)) {
    return errorResponse(`无效的预警类型: ${body.alert_type}。有效值: ${validTypes.join(', ')}`);
  }

  if (!body.severity || !validSeverities.includes(body.severity as string)) {
    return errorResponse(`无效的严重程度: ${body.severity}。有效值: ${validSeverities.join(', ')}`);
  }

  const row: Record<string, unknown> = {
    alert_type: body.alert_type,
    severity: body.severity,
    project_id: body.project_id || null,
    project_name: body.project_name || null,
    division_id: body.division_id || null,
    division_name: body.division_name || null,
    trigger_value: body.trigger_value || {},
    is_resolved: body.is_resolved !== undefined ? body.is_resolved : false,
  };

  const response = await fetch(supabaseUrl(env, 'quality_alerts'), {
    method: 'POST',
    headers: supabaseHeaders(env, 'return=representation'),
    body: JSON.stringify(row),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Supabase create alert error:', errorText);
    return errorResponse('创建预警失败', response.status);
  }

  const data = await response.json() as Record<string, unknown>[];
  const created = Array.isArray(data) ? data[0] : data;

  return jsonResponse({ data: created }, 201);
}

// ==================== Check alerts (manual trigger) ====================
async function checkAlerts(env: Env) {
  const results: Array<Record<string, unknown>> = [];

  try {
    // 1. Fetch all enabled alert configs
    const configsUrl = new URL(supabaseUrl(env, 'quality_alert_configs'));
    configsUrl.searchParams.set('select', '*');
    configsUrl.searchParams.set('enabled', 'eq.true');

    const configsResponse = await fetch(configsUrl.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    let configs: Array<Record<string, unknown>> = [];
    if (configsResponse.ok) {
      configs = await configsResponse.json();
    }

    // If no configs in DB, use defaults
    const effectiveConfigs = configs.length > 0 ? configs : getDefaultConfigs();

    // 2. Fetch recent notices (last 60 days)
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

    const noticesUrl = new URL(supabaseUrl(env, 'quality_notices'));
    noticesUrl.searchParams.set('select', 'id,status,issue_count,created_at,sent_at,completed_at,project_id,project_name,division_id,division_name');
    noticesUrl.searchParams.set('status', 'not.eq.draft');
    noticesUrl.searchParams.set('created_at', `gte.${sixtyDaysAgo.toISOString()}`);
    noticesUrl.searchParams.set('order', 'created_at.desc');
    noticesUrl.searchParams.set('limit', '500');

    const noticesResponse = await fetch(noticesUrl.toString(), {
      method: 'GET',
      headers: supabaseHeaders(env),
    });

    let notices: Array<Record<string, unknown>> = [];
    if (noticesResponse.ok) {
      notices = await noticesResponse.json();
    }

    // 3. Fetch related issues
    const noticeIds = notices.map(n => n.id as string);
    let allIssues: Array<Record<string, unknown>> = [];
    if (noticeIds.length > 0) {
      const issuesUrl = new URL(supabaseUrl(env, 'quality_notice_issues'));
      issuesUrl.searchParams.set('select', 'id,notice_id,category_name,deadline,verification_status');
      issuesUrl.searchParams.set('notice_id', `in.(${noticeIds.join(',')})`);
      issuesUrl.searchParams.set('limit', '5000');

      const issuesResponse = await fetch(issuesUrl.toString(), {
        method: 'GET',
        headers: supabaseHeaders(env),
      });

      if (issuesResponse.ok) {
        allIssues = await issuesResponse.json();
      }
    }

    // 4. Run each alert check
    for (const config of effectiveConfigs) {
      const alertType = config.alert_type as string;
      const alertConfig = (config.config as Record<string, unknown>) || {};

      try {
        switch (alertType) {
          case 'overdue': {
            const graceDays = (alertConfig.grace_days as number) || 0;
            const today = new Date();
            const overdueIssues = allIssues.filter(issue => {
              if (!issue.deadline) return false;
              const deadline = new Date(issue.deadline as string);
              deadline.setDate(deadline.getDate() + graceDays);
              if (deadline >= today) return false;
              // Check if the notice is not yet completed
              const relatedNotice = notices.find(n => n.id === issue.notice_id);
              return relatedNotice && relatedNotice.status !== 'completed';
            });

            if (overdueIssues.length > 0) {
              // Group by project
              const byProject = new Map<string, { issues: typeof overdueIssues; notice: Record<string, unknown> }>();
              for (const issue of overdueIssues) {
                const notice = notices.find(n => n.id === issue.notice_id)!;
                const key = (notice.project_name as string) || 'unknown';
                if (!byProject.has(key)) {
                  byProject.set(key, { issues: [], notice });
                }
                byProject.get(key)!.issues.push(issue);
              }

              for (const [projectName, { issues: pIssues, notice }] of byProject) {
                await createAlert(env, {
                  alert_type: 'overdue',
                  severity: pIssues.length >= 5 ? 'red' : pIssues.length >= 3 ? 'orange' : 'yellow',
                  project_id: notice.project_id,
                  project_name: projectName,
                  division_id: notice.division_id,
                  division_name: notice.division_name,
                  trigger_value: {
                    overdue_count: pIssues.length,
                    sample_issues: pIssues.slice(0, 3).map(i => ({
                      id: i.id,
                      category_name: i.category_name,
                      deadline: i.deadline,
                    })),
                  },
                });
                results.push({ alert_type: 'overdue', project: projectName, count: pIssues.length });
              }
            }
            break;
          }

          case 'no_inspection': {
            const noInspectionDays = (alertConfig.no_inspection_days as number) || 30;
            const cutoff = new Date();
            cutoff.setDate(cutoff.getDate() - noInspectionDays);

            // Group notices by project, find latest notice date per project
            const latestByProject = new Map<string, { date: Date; project_name: string; project_id: string; division_id: string; division_name: string }>();
            for (const notice of notices) {
              const projectName = (notice.project_name as string) || 'unknown';
              const noticeDate = new Date(notice.created_at as string);
              const existing = latestByProject.get(projectName);
              if (!existing || noticeDate > existing.date) {
                latestByProject.set(projectName, {
                  date: noticeDate,
                  project_name: projectName,
                  project_id: notice.project_id as string,
                  division_id: notice.division_id as string,
                  division_name: notice.division_name as string,
                });
              }
            }

            for (const [, info] of latestByProject) {
              if (info.date < cutoff) {
                const daysSince = Math.floor((Date.now() - info.date.getTime()) / (1000 * 60 * 60 * 24));
                await createAlert(env, {
                  alert_type: 'no_inspection',
                  severity: daysSince >= 60 ? 'red' : daysSince >= noInspectionDays ? 'orange' : 'yellow',
                  project_id: info.project_id,
                  project_name: info.project_name,
                  division_id: info.division_id,
                  division_name: info.division_name,
                  trigger_value: {
                    days_since_last_inspection: daysSince,
                    last_inspection_date: info.date.toISOString(),
                  },
                });
                results.push({ alert_type: 'no_inspection', project: info.project_name, days_since: daysSince });
              }
            }
            break;
          }

          case 'issue_spike': {
            const threshold = (alertConfig.threshold as number) || 2.0;
            const windowDays = (alertConfig.window_days as number) || 30;
            const minSampleSize = (alertConfig.min_sample_size as number) || 5;

            const windowStart = new Date();
            windowStart.setDate(windowStart.getDate() - windowDays);
            const recentNotices = notices.filter(n => new Date(n.created_at as string) >= windowStart);
            const olderNotices = notices.filter(n => new Date(n.created_at as string) < windowStart);

            if (olderNotices.length >= minSampleSize) {
              const recentAvg = recentNotices.length > 0
                ? recentNotices.reduce((s, n) => s + (n.issue_count as number || 0), 0) / recentNotices.length
                : 0;
              const olderAvg = olderNotices.reduce((s, n) => s + (n.issue_count as number || 0), 0) / olderNotices.length;

              if (recentAvg > olderAvg * threshold) {
                // Group by project
                const byProject = new Map<string, { recent: number; older: number; recentNotices: typeof recentNotices; olderNotices: typeof olderNotices }>();
                for (const n of recentNotices) {
                  const key = (n.project_name as string) || 'unknown';
                  if (!byProject.has(key)) byProject.set(key, { recent: 0, older: 0, recentNotices: [], olderNotices: [] });
                  byProject.get(key)!.recent += (n.issue_count as number || 0);
                  byProject.get(key)!.recentNotices.push(n);
                }
                for (const n of olderNotices) {
                  const key = (n.project_name as string) || 'unknown';
                  if (!byProject.has(key)) byProject.set(key, { recent: 0, older: 0, recentNotices: [], olderNotices: [] });
                  byProject.get(key)!.older += (n.issue_count as number || 0);
                  byProject.get(key)!.olderNotices.push(n);
                }

                for (const [projectName, stats] of byProject) {
                  if (stats.older > 0 && stats.recent > stats.older * threshold) {
                    const sampleNotice = stats.recentNotices[0];
                    await createAlert(env, {
                      alert_type: 'issue_spike',
                      severity: stats.recent > stats.older * 3 ? 'red' : stats.recent > stats.older * 2 ? 'orange' : 'yellow',
                      project_id: sampleNotice?.project_id,
                      project_name: projectName,
                      division_id: sampleNotice?.division_id,
                      division_name: sampleNotice?.division_name,
                      trigger_value: {
                        recent_avg_issues: Math.round(recentAvg * 10) / 10,
                        historical_avg_issues: Math.round(olderAvg * 10) / 10,
                        spike_ratio: Math.round((stats.recent / stats.older) * 10) / 10,
                        threshold,
                      },
                    });
                    results.push({ alert_type: 'issue_spike', project: projectName, spike_ratio: stats.recent / stats.older });
                  }
                }
              }
            }
            break;
          }

          case 'category_concentration': {
            const concentrationThreshold = (alertConfig.concentration_threshold as number) || 40;
            const minTotalIssues = (alertConfig.min_total_issues as number) || 10;

            const totalIssues = allIssues.length;
            if (totalIssues >= minTotalIssues) {
              const categoryCounts = new Map<string, number>();
              for (const issue of allIssues) {
                const cat = (issue.category_name as string) || '未分类';
                categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
              }

              for (const [category, count] of categoryCounts) {
                const percentage = Math.round((count / totalIssues) * 100);
                if (percentage >= concentrationThreshold) {
                  await createAlert(env, {
                    alert_type: 'category_concentration',
                    severity: percentage >= 60 ? 'red' : percentage >= 50 ? 'orange' : 'yellow',
                    trigger_value: {
                      category,
                      count,
                      total_issues: totalIssues,
                      percentage,
                      threshold: concentrationThreshold,
                    },
                  });
                  results.push({ alert_type: 'category_concentration', category, percentage });
                }
              }
            }
            break;
          }

          case 'efficiency_decline': {
            const declineThreshold = (alertConfig.decline_threshold as number) || 20;
            const halfPoint = notices.length > 0 ? Math.floor(notices.length / 2) : 0;

            if (halfPoint > 3) {
              const recent = notices.slice(0, halfPoint);
              const older = notices.slice(halfPoint);

              const recentCompletion = recent.length > 0
                ? (recent.filter(n => n.status === 'completed').length / recent.length) * 100
                : 0;
              const olderCompletion = older.length > 0
                ? (older.filter(n => n.status === 'completed').length / older.length) * 100
                : 0;

              const decline = olderCompletion - recentCompletion;
              if (decline >= declineThreshold) {
                await createAlert(env, {
                  alert_type: 'efficiency_decline',
                  severity: decline >= 40 ? 'red' : decline >= 30 ? 'orange' : 'yellow',
                  trigger_value: {
                    recent_completion_rate: Math.round(recentCompletion),
                    historical_completion_rate: Math.round(olderCompletion),
                    decline_percentage: Math.round(decline),
                    threshold: declineThreshold,
                  },
                });
                results.push({ alert_type: 'efficiency_decline', decline: Math.round(decline) });
              }
            }
            break;
          }

          case 'recurring': {
            const recurrenceWindow = (alertConfig.recurrence_window_days as number) || 30;
            const minRecurrence = (alertConfig.min_recurrence_count as number) || 3;
            const windowStart = new Date();
            windowStart.setDate(windowStart.getDate() - recurrenceWindow);
            const recentIssues = allIssues.filter(i => {
              const notice = notices.find(n => n.id === i.notice_id);
              return notice && new Date(notice.created_at as string) >= windowStart;
            });

            // Group by category + project
            const groupCounts = new Map<string, { count: number; project_name: string; project_id: string; division_id: string; division_name: string; category_name: string }>();
            for (const issue of recentIssues) {
              const notice = notices.find(n => n.id === issue.notice_id)!;
              const catName = (issue.category_name as string) || '未分类';
              const key = `${catName}-${notice.project_name}`;
              const existing = groupCounts.get(key);
              if (!existing) {
                groupCounts.set(key, { count: 0, project_name: (notice.project_name as string) || '', project_id: (notice.project_id as string) || '', division_id: (notice.division_id as string) || '', division_name: (notice.division_name as string) || '', category_name: catName });
              }
              groupCounts.get(key)!.count++;
            }

            for (const [, info] of groupCounts) {
              if (info.count >= minRecurrence) {
                await createAlert(env, {
                  alert_type: 'recurring',
                  severity: info.count >= 6 ? 'red' : info.count >= 4 ? 'orange' : 'yellow',
                  project_id: info.project_id,
                  project_name: info.project_name,
                  division_id: info.division_id,
                  division_name: info.division_name,
                  trigger_value: {
                    category_name: info.category_name,
                    recurrence_count: info.count,
                    window_days: recurrenceWindow,
                    threshold: minRecurrence,
                  },
                });
                results.push({ alert_type: 'recurring', project: info.project_name, category: info.category_name, count: info.count });
              }
            }
            break;
          }

          default:
            results.push({ alert_type: alertType, skipped: true, reason: '未知的预警类型' });
        }
      } catch (checkError) {
        console.error(`Alert check error for ${alertType}:`, checkError);
        results.push({ alert_type: alertType, error: checkError instanceof Error ? checkError.message : '未知错误' });
      }
    }

    return jsonResponse({
      data: {
        checked_at: new Date().toISOString(),
        alerts_found: results.length,
        results,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '预警检查失败';
    return errorResponse(message, 500);
  }
}

// ==================== PUT: Resolve alert or update config ====================
// Routes:
//   /api/alerts          - Resolve an alert
//   /api/alerts/config   - Update alert config
export const onRequestPut: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const url = new URL(request.url);
    const pathParts = url.pathname.replace(/^\/api\/alerts\/?/, '').split('/').filter(Boolean);
    const body = await request.json() as Record<string, unknown>;

    if (pathParts[0] === 'config') {
      return updateAlertConfig(env, body);
    }

    return resolveAlert(env, body);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Alerts PUT error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== Resolve an alert ====================
async function resolveAlert(env: Env, body: Record<string, unknown>) {
  if (!body.id) {
    return errorResponse('缺少必要字段: id');
  }

  const updates: Record<string, unknown> = {
    is_resolved: true,
    resolved_by: body.resolved_by || null,
    resolved_at: new Date().toISOString(),
    resolution_note: body.resolution_note || null,
  };

  const url = new URL(supabaseUrl(env, 'quality_alerts'));
  url.searchParams.set('id', `eq.${body.id}`);

  const response = await fetch(url.toString(), {
    method: 'PATCH',
    headers: supabaseHeaders(env, 'return=representation'),
    body: JSON.stringify(updates),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Supabase error:', errorText);
    return errorResponse('处理预警失败', response.status);
  }

  const data = await response.json() as Record<string, unknown>[];
  return jsonResponse({ data: Array.isArray(data) ? data[0] : data });
}

// ==================== Update alert config ====================
async function updateAlertConfig(env: Env, body: Record<string, unknown>) {
  if (!body.alert_type) {
    return errorResponse('缺少必要字段: alert_type');
  }

  // Check if config exists
  const checkUrl = new URL(supabaseUrl(env, 'quality_alert_configs'));
  checkUrl.searchParams.set('alert_type', `eq.${body.alert_type}`);
  checkUrl.searchParams.set('select', 'id');

  const checkResponse = await fetch(checkUrl.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env),
  });

  let response: Response;

  if (checkResponse.ok) {
    const existing = await checkResponse.json() as Array<{ id: string }>;
    if (existing.length > 0) {
      // Update existing
      const updateUrl = new URL(supabaseUrl(env, 'quality_alert_configs'));
      updateUrl.searchParams.set('id', `eq.${existing[0].id}`);

      const updateBody: Record<string, unknown> = {};
      if (body.enabled !== undefined) updateBody.enabled = body.enabled;
      if (body.config !== undefined) updateBody.config = body.config;

      response = await fetch(updateUrl.toString(), {
        method: 'PATCH',
        headers: supabaseHeaders(env, 'return=representation'),
        body: JSON.stringify(updateBody),
      });
    } else {
      // Create new
      response = await fetch(supabaseUrl(env, 'quality_alert_configs'), {
        method: 'POST',
        headers: supabaseHeaders(env, 'return=representation'),
        body: JSON.stringify({
          alert_type: body.alert_type,
          enabled: body.enabled !== undefined ? body.enabled : true,
          config: body.config || {},
        }),
      });
    }
  } else {
    return errorResponse('检查配置是否存在时出错', 500);
  }

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Supabase error:', errorText);
    return errorResponse('更新预警配置失败', response.status);
  }

  const data = await response.json() as Record<string, unknown>[];
  return jsonResponse({ data: Array.isArray(data) ? data[0] : data });
}

// ==================== OPTIONS: CORS preflight ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
