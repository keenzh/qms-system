// Quality Analysis API - Cloudflare Pages Function
// Provides summary, trend, comparison, and efficiency metrics
import type { Env } from '../_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from '../_utils';

// ==================== GET: Analysis endpoints ====================
// Routes:
//   /api/analysis/summary   - Period summary with comparison
//   /api/analysis/trend     - Time series trend data
//   /api/analysis/comparison - Cross-dimension comparison
//   /api/analysis/efficiency - Efficiency metrics
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const url = new URL(request.url);
    const pathParts = url.pathname.replace(/^\/api\/analysis\/?/, '').split('/').filter(Boolean);
    const action = pathParts[0] || 'summary';
    const params = parseQueryParams(request);

    switch (action) {
      case 'summary':
        return getSummary(env, params);
      case 'trend':
        return getTrend(env, params);
      case 'comparison':
        return getComparison(env, params);
      case 'efficiency':
        return getEfficiency(env, params);
      default:
        return errorResponse(`未知的分析端点: ${action}`, 404);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Analysis GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== Helper: Fetch notices with filters ====================
async function fetchNotices(env: Env, params: Record<string, string>, dateField = 'created_at') {
  const url = new URL(supabaseUrl(env, 'quality_notices'));
  url.searchParams.set('select', 'id,status,issue_count,sent_at,created_at,updated_at,project_id,project_name,division_id,division_name,basic_info');
  url.searchParams.set('order', `${dateField}.desc`);

  // Exclude drafts from analysis
  url.searchParams.set('status', 'not.eq.draft');

  if (params.start_date) {
    url.searchParams.set(dateField, `gte.${params.start_date}`);
  }
  if (params.end_date) {
    url.searchParams.set(dateField, `lte.${params.end_date}`);
  }
  if (params.project_id) {
    url.searchParams.set('project_id', `eq.${params.project_id}`);
  }
  if (params.division_id) {
    url.searchParams.set('division_id', `eq.${params.division_id}`);
  }

  const limit = params.limit ? parseInt(params.limit, 10) : 1000;
  url.searchParams.set('limit', String(limit));

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env, 'count=exact'),
  });

  if (!response.ok) {
    throw new Error(`查询通知单失败: ${response.status}`);
  }

  const contentRange = response.headers.get('content-range');
  let total = 0;
  if (contentRange) {
    const parts = contentRange.split('/');
    if (parts[1] && parts[1] !== '*') {
      total = parseInt(parts[1], 10);
    }
  }

  const data = await response.json() as Array<Record<string, unknown>>;
  return { notices: data, total };
}

// ==================== Helper: Fetch issues for a set of notice IDs ====================
async function fetchIssuesByNoticeIds(env: Env, noticeIds: string[]) {
  if (noticeIds.length === 0) return [];

  // Supabase REST API supports IN filter with comma-separated values
  const url = new URL(supabaseUrl(env, 'quality_notice_issues'));
  url.searchParams.set('select', 'id,notice_id,issue_number,deadline,created_at,category_name');
  url.searchParams.set('notice_id', `in.(${noticeIds.join(',')})`);
  url.searchParams.set('limit', '5000');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env),
  });

  if (!response.ok) {
    console.error('Failed to fetch issues for analysis:', await response.text());
    return [];
  }

  return await response.json() as Array<Record<string, unknown>>;
}

// ==================== Helper: Calculate date range for previous period ====================
function getPreviousPeriodRange(startDate: string, endDate: string) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const diffMs = end.getTime() - start.getTime();
  const prevEnd = new Date(start.getTime() - 1); // day before current start
  const prevStart = new Date(prevEnd.getTime() - diffMs);
  return {
    start_date: prevStart.toISOString(),
    end_date: prevEnd.toISOString(),
  };
}

// ==================== GET /api/analysis/summary ====================
async function getSummary(env: Env, params: Record<string, string>) {
  const today = new Date();
  const periodType = params.period_type || 'month';
  let startDate = params.start_date;
  let endDate = params.end_date;

  // Default to current period
  if (!endDate) {
    endDate = today.toISOString();
  }
  if (!startDate) {
    const start = new Date(today);
    if (periodType === 'month') {
      start.setMonth(start.getMonth() - 1);
    } else if (periodType === 'quarter') {
      start.setMonth(start.getMonth() - 3);
    } else {
      start.setFullYear(start.getFullYear() - 1);
    }
    startDate = start.toISOString();
  }

  // Fetch current period notices
  const { notices, total } = await fetchNotices(env, { ...params, start_date: startDate, end_date: endDate });

  // Fetch issues
  const noticeIds = notices.map(n => n.id as string);
  const issues = await fetchIssuesByNoticeIds(env, noticeIds);

  // Calculate metrics
  const totalNotices = total;
  const totalIssues = notices.reduce((sum, n) => sum + (n.issue_count as number || 0), 0);
  const completedNotices = notices.filter(n => n.status === 'completed').length;
  const completionRate = totalNotices > 0 ? Math.round((completedNotices / totalNotices) * 100) : 0;

  // On-time rate: issues completed before deadline
  // NOTE: uses updated_at as fallback when completed_at column is not yet available
  const issuesWithDeadline = issues.filter(i => i.deadline);
  const onTimeIssues = issuesWithDeadline.filter(i => {
    const deadline = new Date(i.deadline as string);
    const relatedNotice = notices.find(n => n.id === i.notice_id);
    const completedAt = (relatedNotice as Record<string, unknown>)?.completed_at
      ? new Date((relatedNotice as Record<string, unknown>).completed_at as string)
      : today;
    return completedAt <= deadline;
  });
  const onTimeRate = issuesWithDeadline.length > 0
    ? Math.round((onTimeIssues.length / issuesWithDeadline.length) * 100)
    : 0;

  // Average rectification days
  const completedWithDates = notices.filter(
    n => n.status === 'completed' && n.sent_at && ((n as Record<string, unknown>).completed_at || n.updated_at)
  );
  const avgRectificationDays = completedWithDates.length > 0
    ? Math.round(
        completedWithDates.reduce((sum, n) => {
          const sent = new Date(n.sent_at as string);
          const completed = (n as Record<string, unknown>).completed_at
            ? new Date((n as Record<string, unknown>).completed_at as string)
            : new Date(n.updated_at as string);
          return sum + (completed.getTime() - sent.getTime()) / (1000 * 60 * 60 * 24);
        }, 0) / completedWithDates.length * 10
      ) / 10
    : 0;

  // Issue density: issues per notice
  const issueDensity = totalNotices > 0
    ? Math.round((totalIssues / totalNotices) * 10) / 10
    : 0;

  // Period label
  const startLabel = new Date(startDate).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  const endLabel = new Date(endDate).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  const periodLabel = `${startLabel} - ${endLabel}`;

  // Fetch previous period for comparison
  const prevRange = getPreviousPeriodRange(startDate, endDate);
  let comparison: Record<string, unknown> | null = null;
  try {
    const { notices: prevNotices } = await fetchNotices(env, {
      ...params,
      start_date: prevRange.start_date,
      end_date: prevRange.end_date,
    });

    const prevTotal = prevNotices.length;
    const prevCompleted = prevNotices.filter(n => n.status === 'completed').length;
    const prevCompletionRate = prevTotal > 0 ? Math.round((prevCompleted / prevTotal) * 100) : 0;
    const prevTotalIssues = prevNotices.reduce((sum, n) => sum + (n.issue_count as number || 0), 0);

    comparison = {
      periodLabel: `${new Date(prevRange.start_date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })} - ${new Date(prevRange.end_date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}`,
      totalNotices: prevTotal,
      totalIssues: prevTotalIssues,
      completionRate: prevCompletionRate,
      noticesChange: prevTotal > 0 ? Math.round(((totalNotices - prevTotal) / prevTotal) * 100) : 0,
      issuesChange: prevTotalIssues > 0 ? Math.round(((totalIssues - prevTotalIssues) / prevTotalIssues) * 100) : 0,
      completionRateChange: prevCompletionRate > 0 ? completionRate - prevCompletionRate : 0,
    };
  } catch {
    // Previous period data may not exist, skip comparison
    comparison = null;
  }

  return jsonResponse({
    data: {
      totalNotices,
      totalIssues,
      completionRate,
      onTimeRate,
      avgRectificationDays,
      issueDensity,
      periodLabel,
      comparison,
    },
  });
}

// ==================== GET /api/analysis/trend ====================
async function getTrend(env: Env, params: Record<string, string>) {
  const months = params.months ? parseInt(params.months, 10) : 12;
  const trendData: Array<Record<string, unknown>> = [];

  for (let i = months - 1; i >= 0; i--) {
    const periodStart = new Date();
    periodStart.setMonth(periodStart.getMonth() - i);
    periodStart.setDate(1);
    periodStart.setHours(0, 0, 0, 0);

    const periodEnd = new Date(periodStart);
    periodEnd.setMonth(periodEnd.getMonth() + 1);
    periodEnd.setDate(0);
    periodEnd.setHours(23, 59, 59, 999);

    const filterParams: Record<string, string> = {
      start_date: periodStart.toISOString(),
      end_date: periodEnd.toISOString(),
      limit: '500',
    };

    if (params.division_id) filterParams.division_id = params.division_id;
    if (params.project_id) filterParams.project_id = params.project_id;

    try {
      const { notices } = await fetchNotices(env, filterParams);

      const periodIssues = notices.reduce((sum, n) => sum + (n.issue_count as number || 0), 0);
      const completedCount = notices.filter(n => n.status === 'completed').length;
      const completionRate = notices.length > 0
        ? Math.round((completedCount / notices.length) * 100)
        : 0;

      trendData.push({
        period: `${periodStart.getFullYear()}-${String(periodStart.getMonth() + 1).padStart(2, '0')}`,
        periodLabel: `${periodStart.getMonth() + 1}月`,
        notices: notices.length,
        issues: periodIssues,
        completionRate,
      });
    } catch {
      trendData.push({
        period: `${periodStart.getFullYear()}-${String(periodStart.getMonth() + 1).padStart(2, '0')}`,
        periodLabel: `${periodStart.getMonth() + 1}月`,
        notices: 0,
        issues: 0,
        completionRate: 0,
      });
    }
  }

  return jsonResponse({ data: trendData });
}

// ==================== GET /api/analysis/comparison ====================
async function getComparison(env: Env, params: Record<string, string>) {
  const dimension = params.dimension || 'division';
  const today = new Date();
  const defaultStartDate = new Date(today);
  defaultStartDate.setMonth(defaultStartDate.getMonth() - 3);

  const startDate = params.start_date || defaultStartDate.toISOString();
  const endDate = params.end_date || today.toISOString();

  const filterParams: Record<string, string> = {
    start_date: startDate,
    end_date: endDate,
    limit: '1000',
  };

  try {
    const { notices } = await fetchNotices(env, filterParams);
    const noticeIds = notices.map(n => n.id as string);
    const issues = await fetchIssuesByNoticeIds(env, noticeIds);

    // Group by dimension
    const grouped = new Map<string, {
      notices: Array<Record<string, unknown>>;
      issues: Array<Record<string, unknown>>;
    }>();

    for (const notice of notices) {
      let key: string;
      if (dimension === 'division') {
        key = (notice.division_name as string) || '未分配事业部';
      } else if (dimension === 'project') {
        key = (notice.project_name as string) || '未分配项目';
      } else {
        // category dimension — group issues by category_name
        continue; // handled below
      }

      if (!grouped.has(key)) {
        grouped.set(key, { notices: [], issues: [] });
      }
      grouped.get(key)!.notices.push(notice);
    }

    // For category dimension, group issues
    if (dimension === 'category') {
      const categoryGrouped = new Map<string, number>();
      for (const issue of issues) {
        const catName = (issue.category_name as string) || '未分类';
        categoryGrouped.set(catName, (categoryGrouped.get(catName) || 0) + 1);
      }

      const categoryData = Array.from(categoryGrouped.entries())
        .map(([name, count]) => ({
          name,
          notices: 0,
          issues: count,
          completionRate: 0,
        }))
        .sort((a, b) => b.issues - a.issues);

      return jsonResponse({ data: categoryData, dimension });
    }

    const comparisonData = Array.from(grouped.entries())
      .map(([name, group]) => {
        const completedCount = group.notices.filter(n => n.status === 'completed').length;
        const completionRate = group.notices.length > 0
          ? Math.round((completedCount / group.notices.length) * 100)
          : 0;
        const totalIssues = group.notices.reduce((sum, n) => sum + (n.issue_count as number || 0), 0);

        return {
          name,
          notices: group.notices.length,
          issues: totalIssues,
          completionRate,
        };
      })
      .sort((a, b) => b.notices - a.notices);

    return jsonResponse({ data: comparisonData, dimension });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '对比分析失败';
    return errorResponse(message, 500);
  }
}

// ==================== GET /api/analysis/efficiency ====================
async function getEfficiency(env: Env, params: Record<string, string>) {
  const today = new Date();
  const defaultStartDate = new Date(today);
  defaultStartDate.setMonth(defaultStartDate.getMonth() - 3);

  const filterParams: Record<string, string> = {
    start_date: params.start_date || defaultStartDate.toISOString(),
    end_date: params.end_date || today.toISOString(),
    limit: '1000',
  };

  if (params.division_id) filterParams.division_id = params.division_id;
  if (params.project_id) filterParams.project_id = params.project_id;

  try {
    const { notices } = await fetchNotices(env, filterParams);
    const noticeIds = notices.map(n => n.id as string);
    const issues = await fetchIssuesByNoticeIds(env, noticeIds);

    // Completion rate
    const totalNotices = notices.length;
    const completedNotices = notices.filter(n => n.status === 'completed').length;
    const completionRate = totalNotices > 0
      ? Math.round((completedNotices / totalNotices) * 100)
      : 0;

    // On-time rate
    const issuesWithDeadline = issues.filter(i => i.deadline);
    const onTimeIssues = issuesWithDeadline.filter(i => {
      const deadline = new Date(i.deadline as string);
      const relatedNotice = notices.find(n => n.id === i.notice_id);
      const completedAt = (relatedNotice as Record<string, unknown>)?.completed_at
        ? new Date((relatedNotice as Record<string, unknown>).completed_at as string)
        : today;
      return completedAt <= deadline;
    });
    const onTimeRate = issuesWithDeadline.length > 0
      ? Math.round((onTimeIssues.length / issuesWithDeadline.length) * 100)
      : 0;

    // Average rectification days
    const completedWithDates = notices.filter(
      n => n.status === 'completed' && n.sent_at && ((n as Record<string, unknown>).completed_at || n.updated_at)
    );
    const avgDays = completedWithDates.length > 0
      ? Math.round(
          completedWithDates.reduce((sum, n) => {
            const sent = new Date(n.sent_at as string);
            const completed = (n as Record<string, unknown>).completed_at
              ? new Date((n as Record<string, unknown>).completed_at as string)
              : new Date(n.updated_at as string);
            return sum + (completed.getTime() - sent.getTime()) / (1000 * 60 * 60 * 24);
          }, 0) / completedWithDates.length * 10
        ) / 10
      : 0;

    // First pass rate (issues verified as 'passed')
    // NOTE: defaults to 0 when verification_status column is not yet available
    const firstPassRate = 0;

    // Acknowledged rate
    const sentNotices = notices.filter(n => n.status !== 'draft');
    const acknowledgedNotices = notices.filter(n => n.status === 'acknowledged' || n.status === 'completed');
    const acknowledgedRate = sentNotices.length > 0
      ? Math.round((acknowledgedNotices.length / sentNotices.length) * 100)
      : 0;

    return jsonResponse({
      data: {
        completionRate,
        onTimeRate,
        avgDays,
        firstPassRate,
        acknowledgedRate,
        totalNotices,
        totalIssues: notices.reduce((sum, n) => sum + (n.issue_count as number || 0), 0),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '效率分析失败';
    return errorResponse(message, 500);
  }
}

// ==================== OPTIONS: CORS preflight ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
