/**
 * Frontend API Client Layer
 * Wraps fetch calls to Cloudflare Pages Functions endpoints.
 * Matches the new Supabase table structure (quality_notices, quality_notice_issues, etc.)
 */

// ==================== Types ====================

/** Quality notice row from API (quality_notices table) */
export interface ApiNotice {
  id: string;
  basic_info: Record<string, unknown>;
  project_id: string | null;
  project_name: string | null;
  division_id: string | null;
  division_name: string | null;
  organization_id: string | null;
  sub_project_category_id: string | null;
  sub_project_category_name: string | null;
  status: 'draft' | 'sent' | 'acknowledged' | 'completed' | 'archived';
  sent_at: string | null;
  sent_to: string[] | null;
  issue_count: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // Populated when fetching single notice
  issues?: ApiIssue[];
}

/** Quality notice issue row from API (quality_notice_issues table) */
export interface ApiIssue {
  id: string;
  notice_id: string;
  issue_number: number;
  description: string;
  category_id: string | null;
  category_name: string | null;
  sub_category_id: string | null;
  sub_category_name: string | null;
  rectification_requirement: string | null;
  deadline: string | null;
  photo_urls: string[] | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Organization item from API (organizations table) */
export interface ApiOrganization {
  id: string;
  name: string;
  code: string | null;
  level: 'company' | 'division' | 'project';
  parentId: string | null;
  organizationId?: string | null;
  divisionId?: string | null;
  logoUrl?: string | null;
  description?: string | null;
  location?: string | null;
  manager?: string | null;
  phone?: string | null;
  status?: string | null;
}

/** Organization response from API */
export interface OrgApiResponse {
  data: {
    organizations: ApiOrganization[];
    divisions: ApiOrganization[];
    projects: ApiOrganization[];
  };
}

/** Sub-project category row */
export interface ApiCategory {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  level: number;
  sort_order: number;
}

/** Setting row from system_configs */
export interface ApiSetting {
  id: string;
  key: string;
  value: string;
  description?: string;
}

/** Tracking record row from API (improvement_tracking table) */
export interface ApiTrackingRecord {
  id: string;
  notice_id: string;
  issue_id: string;
  status: 'pending' | 'in_progress' | 'submitted' | 'verified' | 'rejected' | 'closed';
  assigned_to: string | null;
  deadline: string | null;
  submitted_at: string | null;
  submitted_by: string | null;
  submission_description: string | null;
  submission_photos: string[] | null;
  verified_at: string | null;
  verified_by: string | null;
  verification_result: 'pass' | 'fail' | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
}

/** Create tracking record payload */
export interface ApiTrackingRecordCreate {
  id?: string;
  notice_id: string;
  issue_id: string;
  assigned_to?: string;
  deadline?: string | null;
  status?: string;
}

/** Update tracking record payload */
export interface ApiTrackingRecordUpdate {
  id: string;
  status?: string;
  assigned_to?: string;
  deadline?: string | null;
  submitted_by?: string;
  submission_description?: string;
  submission_photos?: string[] | null;
  verified_by?: string;
  verification_result?: 'pass' | 'fail';
  verification_notes?: string;
}

/** Quality indicator row from API (quality_indicators table) */
export interface ApiIndicator {
  id: string;
  period: string;
  indicator_type: string;
  indicator_value: number;
  target_value: number | null;
  unit: string;
  trend: string;
  trend_change: number | null;
  division_id: string | null;
  division_name: string | null;
  project_id: string | null;
  project_name: string | null;
  calculated_at: string;
  created_at: string;
  updated_at: string;
}

/** Create/upsert indicator payload */
export interface ApiIndicatorCreate {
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
}

/** Update indicator payload */
export interface ApiIndicatorUpdate {
  id: string;
  indicator_value?: number;
  target_value?: number | null;
  unit?: string;
  trend?: string;
  trend_change?: number | null;
}

/** Analysis report row from API (analysis_reports table) */
export interface ApiReport {
  id: string;
  period: string;
  report_type: string;
  title: string;
  content: string;
  summary_data: Record<string, unknown>;
  charts_data: Record<string, unknown>;
  generated_by: string | null;
  published: boolean;
  created_at: string;
  updated_at: string;
}

/** Create report payload */
export interface ApiReportCreate {
  id?: string;
  period: string;
  report_type: string;
  title: string;
  content?: string;
  summary_data?: Record<string, unknown>;
  charts_data?: Record<string, unknown>;
  generated_by?: string;
  published?: boolean;
}

/** Update report payload */
export interface ApiReportUpdate {
  id: string;
  period?: string;
  report_type?: string;
  title?: string;
  content?: string;
  summary_data?: Record<string, unknown>;
  charts_data?: Record<string, unknown>;
  generated_by?: string;
  published?: boolean;
}

/** API response wrapper */
export interface ApiResponse<T> {
  data: T;
  total?: number;
  limit?: number;
  offset?: number;
}

/** Staff/Personnel member from API (staff table) */
export interface ApiStaff {
  id: string;
  name: string;
  employee_id: string | null;
  position: string | null;
  title: string | null;
  department: string | null;
  division_id: string | null;
  project_id: string | null;
  organization_id: string | null;
  phone: string | null;
  email: string | null;
  role: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Create staff payload */
export interface ApiStaffCreate {
  id?: string;
  name: string;
  employee_id?: string;
  position?: string;
  title?: string;
  department?: string;
  division_id?: string | null;
  project_id?: string | null;
  organization_id?: string | null;
  phone?: string;
  email?: string;
  role?: string;
}

/** Update staff payload */
export interface ApiStaffUpdate {
  id: string;
  name?: string;
  employee_id?: string;
  position?: string;
  title?: string;
  department?: string;
  division_id?: string | null;
  project_id?: string | null;
  organization_id?: string | null;
  phone?: string;
  email?: string;
  role?: string;
  is_active?: boolean;
}

/** Paginated list options */
export interface ListOptions {
  project_id?: string;
  division_id?: string;
  organization_id?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
  offset?: number;
  level?: number;
  parent_id?: string;
  root?: boolean;
  key?: string;
  code_prefix?: string;
  type?: string;
}

// ==================== API Error ====================

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// ==================== Base fetch wrapper ====================

/** Get the base URL for API calls. Uses current origin in production. */
function getBaseUrl(): string {
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
}

/** Get stored auth token */
function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('qms_auth_token');
  } catch {
    return null;
  }
}

/** Make an API request */
async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    params?: Record<string, string>;
    skipAuth?: boolean;
  } = {}
): Promise<T> {
  const { method = 'GET', body, params, skipAuth } = options;
  const baseUrl = getBaseUrl();
  let url = `${baseUrl}/api/${path}`;

  if (params && Object.keys(params).length > 0) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, value);
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  const headers: Record<string, string> = {};

  // If body is FormData, don't set Content-Type (browser sets it with boundary)
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  // Attach auth token if available
  if (!skipAuth) {
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const fetchOptions: RequestInit = {
    method,
    headers,
  };

  if (body && method !== 'GET') {
    fetchOptions.body = isFormData ? body as BodyInit : JSON.stringify(body);
  }

  const response = await fetch(url, fetchOptions);

  if (!response.ok) {
    let message = `API Error: ${response.status} ${response.statusText}`;
    try {
      const errorData = await response.json() as { error?: string };
      if (errorData.error) {
        message = errorData.error;
      }
    } catch {
      // Use default message
    }

    // If 401, clear auth state and notify the app
    if (response.status === 401 && !skipAuth) {
      try {
        localStorage.removeItem('qms_auth_token');
        localStorage.removeItem('qms_auth_user');
        // Dispatch custom event so AuthProvider can react immediately
        window.dispatchEvent(new CustomEvent('qms:auth-expired'));
      } catch { /* ignore */ }
    }

    throw new ApiError(message, response.status);
  }

  return response.json() as Promise<T>;
}

// ==================== Notices API ====================

export const notices = {
  /** List notices with pagination and filters */
  async list(options: ListOptions = {}): Promise<ApiResponse<ApiNotice[]>> {
    const params: Record<string, string> = {};
    if (options.project_id) params.project_id = options.project_id;
    if (options.division_id) params.division_id = options.division_id;
    if (options.status) params.status = options.status;
    if (options.start_date) params.start_date = options.start_date;
    if (options.end_date) params.end_date = options.end_date;
    if (options.limit) params.limit = String(options.limit);
    if (options.offset) params.offset = String(options.offset);

    return apiRequest<ApiResponse<ApiNotice[]>>('notices', { params });
  },

  /** Get a single notice by ID with its issues */
  async get(id: string): Promise<ApiResponse<ApiNotice>> {
    return apiRequest<ApiResponse<ApiNotice>>('notices', {
      params: { id },
    });
  },

  /** Create a new notice with optional issues */
  async create(data: {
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
  }): Promise<ApiResponse<ApiNotice>> {
    return apiRequest<ApiResponse<ApiNotice>>('notices', {
      method: 'POST',
      body: data,
    });
  },

  /** Update an existing notice and upsert its issues */
  async update(id: string, data: {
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
  }): Promise<ApiResponse<ApiNotice>> {
    return apiRequest<ApiResponse<ApiNotice>>('notices', {
      method: 'PUT',
      body: { id, ...data },
    });
  },

  /** Delete a notice */
  async delete(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest<{ success: boolean; message: string }>('notices', {
      method: 'DELETE',
      params: { id },
    });
  },
};

// ==================== Organizations API ====================

export const organizations = {
  /** Get all organizations, divisions, and projects */
  async getAll(): Promise<OrgApiResponse> {
    return apiRequest<OrgApiResponse>('organizations');
  },

  /** Get just organizations (companies) */
  async listOrganizations(): Promise<ApiResponse<ApiOrganization[]>> {
    return apiRequest<ApiResponse<ApiOrganization[]>>('organizations', {
      params: { type: 'company' },
    });
  },

  /** Get divisions, optionally filtered by organization_id */
  async listDivisions(organizationId?: string): Promise<ApiResponse<ApiOrganization[]>> {
    const params: Record<string, string> = { type: 'divisions' };
    if (organizationId) params.organization_id = organizationId;
    return apiRequest<ApiResponse<ApiOrganization[]>>('organizations', { params });
  },

  /** Get projects, optionally filtered by division_id */
  async listProjects(divisionId?: string): Promise<ApiResponse<ApiOrganization[]>> {
    const params: Record<string, string> = { type: 'projects' };
    if (divisionId) params.division_id = divisionId;
    return apiRequest<ApiResponse<ApiOrganization[]>>('organizations', { params });
  },

  /** Create a new organization, division, or project */
  async create(data: {
    type?: 'organization' | 'division' | 'project';
    name: string;
    code?: string;
    level?: 'company' | 'division' | 'project';
    parent_id?: string;
    organization_id?: string;
    division_id?: string;
    description?: string;
    location?: string;
    manager?: string;
    phone?: string;
    status?: string;
    logo_url?: string;
    contact_person?: string;
    contact_email?: string;
    contact_phone?: string;
    sort_order?: number;
  }): Promise<{ success: boolean; data: Record<string, unknown>; message: string }> {
    return apiRequest('organizations', { method: 'POST', body: data });
  },

  /** Update an organization, division, or project */
  async update(type: 'organization' | 'division' | 'project', id: string, data: Record<string, unknown>): Promise<{ success: boolean; data: Record<string, unknown>; message: string }> {
    return apiRequest('organizations', { method: 'PUT', body: { id, ...data } });
  },

  /** Delete an organization, division, or project (cascade) */
  async delete(type: 'organization' | 'division' | 'project', id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest('organizations', { method: 'DELETE', body: { id } });
  },
};

// ==================== Categories API ====================

export const categories = {
  /** List sub-project categories with optional filters */
  async list(options: ListOptions = {}): Promise<ApiResponse<ApiCategory[]>> {
    const params: Record<string, string> = {};
    if (options.level) params.level = String(options.level);
    if (options.parent_id) params.parent_id = options.parent_id;
    if (options.root) params.root = 'true';
    if (options.code_prefix) params.code_prefix = options.code_prefix;

    return apiRequest<ApiResponse<ApiCategory[]>>('categories', { params });
  },
};

// ==================== Settings API ====================

export const settings = {
  /** Get all settings */
  async list(): Promise<ApiResponse<ApiSetting[]>> {
    return apiRequest<ApiResponse<ApiSetting[]>>('settings');
  },

  /** Get a specific setting by key */
  async get(key: string): Promise<{ key: string; value: string }> {
    return apiRequest<{ key: string; value: string }>('settings', {
      params: { key },
    });
  },

  /** Upsert a setting */
  async set(key: string, value: string): Promise<ApiResponse<ApiSetting>> {
    return apiRequest<ApiResponse<ApiSetting>>('settings', {
      method: 'PUT',
      body: { key, value },
    });
  },
};

// ==================== Tracking API ====================

export const tracking = {
  /** List tracking records with optional filters */
  async list(options?: { notice_id?: string; issue_id?: string; status?: string; assigned_to?: string; overdue?: string }): Promise<ApiResponse<ApiTrackingRecord[]>> {
    const params: Record<string, string> = {};
    if (options?.notice_id) params.notice_id = options.notice_id;
    if (options?.issue_id) params.issue_id = options.issue_id;
    if (options?.status) params.status = options.status;
    if (options?.assigned_to) params.assigned_to = options.assigned_to;
    if (options?.overdue) params.overdue = options.overdue;
    return apiRequest<ApiResponse<ApiTrackingRecord[]>>('tracking', { params });
  },

  /** Get a single tracking record by ID */
  async get(id: string): Promise<ApiResponse<ApiTrackingRecord>> {
    return apiRequest<ApiResponse<ApiTrackingRecord>>('tracking', { params: { id } });
  },

  /** Create a tracking record */
  async create(data: ApiTrackingRecordCreate): Promise<ApiResponse<ApiTrackingRecord>> {
    return apiRequest<ApiResponse<ApiTrackingRecord>>('tracking', { method: 'POST', body: data });
  },

  /** Update a tracking record */
  async update(id: string, data: Omit<ApiTrackingRecordUpdate, 'id'>): Promise<ApiResponse<ApiTrackingRecord>> {
    return apiRequest<ApiResponse<ApiTrackingRecord>>('tracking', { method: 'PUT', body: { id, ...data } });
  },

  /** Delete a tracking record */
  async delete(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest<{ success: boolean; message: string }>('tracking', { method: 'DELETE', params: { id } });
  },
};

// ==================== Indicators API ====================

export const indicators = {
  /** List quality indicators with optional filters */
  async list(options?: { period?: string; division_id?: string; project_id?: string; indicator_type?: string; trend?: string; period_from?: string; period_to?: string }): Promise<ApiResponse<ApiIndicator[]>> {
    const params: Record<string, string> = {};
    if (options?.period) params.period = options.period;
    if (options?.division_id) params.division_id = options.division_id;
    if (options?.project_id) params.project_id = options.project_id;
    if (options?.indicator_type) params.indicator_type = options.indicator_type;
    if (options?.trend) params.trend = options.trend;
    if (options?.period_from) params.period_from = options.period_from;
    if (options?.period_to) params.period_to = options.period_to;
    return apiRequest<ApiResponse<ApiIndicator[]>>('indicators', { params });
  },

  /** Get a single indicator by ID */
  async get(id: string): Promise<ApiResponse<ApiIndicator>> {
    return apiRequest<ApiResponse<ApiIndicator>>('indicators', { params: { id } });
  },

  /** Create or upsert an indicator */
  async create(data: ApiIndicatorCreate): Promise<ApiResponse<ApiIndicator>> {
    return apiRequest<ApiResponse<ApiIndicator>>('indicators', { method: 'POST', body: data });
  },

  /** Update an indicator */
  async update(id: string, data: Omit<ApiIndicatorUpdate, 'id'>): Promise<ApiResponse<ApiIndicator>> {
    return apiRequest<ApiResponse<ApiIndicator>>('indicators', { method: 'PUT', body: { id, ...data } });
  },

  /** Delete an indicator */
  async delete(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest<{ success: boolean; message: string }>('indicators', { method: 'DELETE', params: { id } });
  },
};

// ==================== Reports API ====================

export const reports = {
  /** List analysis reports with optional filters */
  async list(options?: { period?: string; report_type?: string; published?: string; generated_by?: string; search?: string }): Promise<ApiResponse<ApiReport[]>> {
    const params: Record<string, string> = {};
    if (options?.period) params.period = options.period;
    if (options?.report_type) params.report_type = options.report_type;
    if (options?.published) params.published = options.published;
    if (options?.generated_by) params.generated_by = options.generated_by;
    if (options?.search) params.search = options.search;
    return apiRequest<ApiResponse<ApiReport[]>>('reports', { params });
  },

  /** Get a single report by ID */
  async get(id: string): Promise<ApiResponse<ApiReport>> {
    return apiRequest<ApiResponse<ApiReport>>('reports', { params: { id } });
  },

  /** Create a report */
  async create(data: ApiReportCreate): Promise<ApiResponse<ApiReport>> {
    return apiRequest<ApiResponse<ApiReport>>('reports', { method: 'POST', body: data });
  },

  /** Update a report */
  async update(id: string, data: Omit<ApiReportUpdate, 'id'>): Promise<ApiResponse<ApiReport>> {
    return apiRequest<ApiResponse<ApiReport>>('reports', { method: 'PUT', body: { id, ...data } });
  },

  /** Delete a report */
  async delete(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest<{ success: boolean; message: string }>('reports', { method: 'DELETE', params: { id } });
  },
};

// ==================== Seed API ====================

export const seed = {
  /** Seed initial data */
  async run(options: {
    force?: boolean;
    skip_categories?: boolean;
    skip_settings?: boolean;
    skip_company?: boolean;
    org_data?: any;
  } = {}): Promise<{
    success: boolean;
    message: string;
    results: Record<string, unknown>;
  }> {
    return apiRequest('seed', {
      method: 'POST',
      body: options,
    });
  },
};

// ==================== Staff API ====================

export const staff = {
  /** List staff with optional filters */
  async list(options?: {
    division_id?: string;
    project_id?: string;
    organization_id?: string;
    role?: string;
    search?: string;
    is_active?: string;
  }): Promise<ApiResponse<ApiStaff[]>> {
    const params: Record<string, string> = {};
    if (options?.division_id) params.division_id = options.division_id;
    if (options?.project_id) params.project_id = options.project_id;
    if (options?.organization_id) params.organization_id = options.organization_id;
    if (options?.role) params.role = options.role;
    if (options?.search) params.search = options.search;
    if (options?.is_active !== undefined) params.is_active = options.is_active;
    return apiRequest<ApiResponse<ApiStaff[]>>('staff', { params });
  },

  /** Get a single staff member by ID */
  async get(id: string): Promise<ApiResponse<ApiStaff>> {
    return apiRequest<ApiResponse<ApiStaff>>('staff', { params: { id } });
  },

  /** Create a new staff member */
  async create(data: ApiStaffCreate): Promise<{ success: boolean; data: ApiStaff; message: string }> {
    return apiRequest('staff', { method: 'POST', body: data });
  },

  /** Update a staff member */
  async update(id: string, data: Omit<ApiStaffUpdate, 'id'>): Promise<{ success: boolean; data: ApiStaff; message: string }> {
    return apiRequest('staff', { method: 'PUT', body: { id, ...data } });
  },

  /** Delete a staff member */
  async delete(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest('staff', { method: 'DELETE', params: { id } });
  },

  /** Sync staff from QMS (fetch from existing staff table) */
  async sync(): Promise<{ success: boolean; imported: number; message: string }> {
    return apiRequest('staff', { method: 'POST', body: { action: 'sync' } });
  },
};

// ==================== Upload API ====================

export const upload = {
  /** Upload photos to Supabase Storage */
  async uploadPhotos(files: File[], prefix?: string): Promise<{
    success: boolean;
    data: Array<{ fileName: string; url: string; size: number }>;
    message: string;
  }> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    if (prefix) formData.append('prefix', prefix);

    return apiRequest('upload', {
      method: 'POST',
      body: formData,
    });
  },

  /** Delete photos from Supabase Storage */
  async deletePhotos(paths: string[]): Promise<{
    success: boolean;
    deleted: number;
    total: number;
    message: string;
  }> {
    return apiRequest('upload', {
      method: 'DELETE',
      body: { paths },
    });
  },
};

// ==================== Notifications API ====================

export const notifications = {
  /** Send a WeCom notification */
  async send(data: {
    notice_id?: string;
    tracking_id?: string;
    event_type: 'notice_sent' | 'rectification_submitted' | 'rectification_verified' | 'deadline_reminder';
    recipient_name?: string;
    title: string;
    content?: string;
    message_data?: Record<string, unknown>;
    webhook_url?: string;
  }): Promise<{ success: boolean; message: string; skipped?: boolean }> {
    return apiRequest('notifications', {
      method: 'POST',
      body: data,
    });
  },

  /** Get notification logs */
  async list(options?: { limit?: number; offset?: number }): Promise<{
    data: Array<{
      id: string;
      channel: string;
      event_type: string;
      recipient: string;
      title: string;
      status: string;
      sent_at: string;
      created_at: string;
    }>;
    total: number;
  }> {
    const params: Record<string, string> = {};
    if (options?.limit) params.limit = String(options.limit);
    if (options?.offset) params.offset = String(options.offset);
    return apiRequest('notifications', { params });
  },

  /** Test WeCom webhook */
  async test(webhookUrl?: string): Promise<{ success: boolean; message: string }> {
    return apiRequest('notifications', {
      method: 'PUT',
      body: { webhook_url: webhookUrl },
    });
  },
};

// ==================== Default Export ====================

const api = {
  notices,
  organizations,
  categories,
  settings,
  tracking,
  indicators,
  reports,
  staff,
  seed,
  upload,
  notifications,
};

export default api;
