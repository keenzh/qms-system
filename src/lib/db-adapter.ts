/**
 * Database Adapter Layer
 *
 * Routes data operations through either:
 * - Supabase API (via Pages Functions) - DEFAULT when deployed to Cloudflare Pages
 * - IndexedDB (Dexie.js) - fallback for local development
 *
 * The adapter converts between the API types and the local app types.
 */

import { db } from './db';
import type { SavedNotice, Organization, SubProjectCategory, SystemSettings, EmailLog } from './db';
import type { BasicInfo, IssueCategory, IssueItem, IssuePhoto } from './types';
import { notices as apiNotices, organizations as apiOrgs, categories as apiCategories, settings as apiSettings, tracking as apiTracking, indicators as apiIndicators, reports as apiReports, seed as apiSeed, upload as apiUpload } from './api';
import type { ApiNotice, ApiIssue, ApiOrganization, ApiCategory, ApiTrackingRecord, ApiTrackingRecordUpdate, ApiIndicator, ApiReport } from './api';

// ==================== Feature Flag ====================

/** Check if Supabase backend should be used */
function isSupabaseEnabled(): boolean {
  if (typeof window !== 'undefined') {
    if ((window as Record<string, unknown>).__USE_SUPABASE__ === true) {
      return true;
    }
    try {
      const stored = localStorage.getItem('USE_SUPABASE');
      if (stored === 'true') return true;
      // Default to true if not explicitly set (production deployment)
      if (stored === null) return true;
    } catch {
      // localStorage not available
    }
  }
  return false;
}

// ==================== Type Conversion Utilities ====================

/** Convert API notice to local SavedNotice format */
function apiNoticeToSaved(api: ApiNotice): SavedNotice {
  // basic_info contains the full form data: { basicInfo, categories }
  // or it might be the raw BasicInfo object depending on how it was saved
  const basicInfo = api.basic_info as Record<string, unknown>;

  // Check if basic_info has the full form structure or just BasicInfo
  let savedBasicInfo: BasicInfo;
  let savedCategories: IssueCategory[];

  if (basicInfo && 'basicInfo' in basicInfo && 'categories' in basicInfo) {
    // Full form structure stored
    savedBasicInfo = basicInfo.basicInfo as unknown as BasicInfo;
    savedCategories = basicInfo.categories as unknown as IssueCategory[];
  } else if (basicInfo && ('projectName' in basicInfo || 'receivingUnit' in basicInfo)) {
    // Just BasicInfo stored (old format or direct basicInfo)
    savedBasicInfo = basicInfo as unknown as BasicInfo;
    savedCategories = [];
  } else {
    savedBasicInfo = {
      projectName: api.project_name || '',
      projectSituation: '',
      receivingUnit: '',
      receiver: '',
      inspector: '',
      inspectionDate: '',
      completionDeadline: '',
      verifier: '',
      contentPrefix: '在____年____月检查中，发现如下问题：',
    };
    savedCategories = [];
  }

  // CRITICAL FIX: Always prefer API-returned issues (with correct DB IDs) over basic_info categories
  // which may contain temporary frontend UUIDs that don't match the database.
  // This ensures tracking records can correctly correlate issue_id with DB issue IDs.
  if (api.issues && api.issues.length > 0) {
    savedCategories = reconstructCategoriesFromIssues(api.issues);
  }

  return {
    id: api.id,
    basicInfo: savedBasicInfo,
    categories: savedCategories,
    organizationId: api.project_id || undefined,
    projectName: api.project_name || undefined,
    divisionId: (api.division_id as string) || undefined,
    divisionName: api.division_name || undefined,
    companyName: undefined, // Not stored in quality_notices
    subProjectCategoryId: api.sub_project_category_id || undefined,
    subProjectCategory: api.sub_project_category_name || undefined,
    status: api.status,
    sentAt: api.sent_at ? new Date(api.sent_at).getTime() : undefined,
    sentTo: api.sent_to || undefined,
    createdAt: new Date(api.created_at).getTime(),
    updatedAt: new Date(api.updated_at).getTime(),
  };
}

/** Reconstruct IssueCategory[] from flat issue list */
function reconstructCategoriesFromIssues(issues: ApiIssue[]): IssueCategory[] {
  const categories: IssueCategory[] = [];
  const chineseNumbers = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

  issues.forEach((issue, index) => {
    const catIndex = Math.floor(index / 10); // roughly group by 10
    if (catIndex >= categories.length) {
      const num = chineseNumbers[catIndex] || String(catIndex + 1);
      categories.push({
        id: crypto.randomUUID(),
        name: `${num}、`,
        issues: [],
      });
    }
    categories[catIndex].issues.push(apiIssueToIssueItem(issue));
  });

  if (categories.length === 0) {
    categories.push({
      id: crypto.randomUUID(),
      name: '一、',
      issues: [],
    });
  }

  return categories;
}

/** Convert API issue to local IssueItem */
function apiIssueToIssueItem(api: ApiIssue): IssueItem {
  return {
    id: api.id,
    description: api.description || '',
    problemNature: '', // Not in table, will be empty
    responsiblePerson: '', // Not in table
    completionDate: api.deadline || '',
    photos: (api.photo_urls || []).map((url, i) => ({
      id: `${api.id}-photo-${i}`,
      dataUrl: url,
      fileName: `photo-${i + 1}.jpg`,
    })),
    rectificationMeasures: api.rectification_requirement || '',
    similarProblemCount: '',
    subProjectCategory: api.category_id || undefined,
    subProjectSubCategory: api.sub_category_id || undefined,
  };
}

/** Convert IssueItem to API issue row */
function issueItemToApiIssue(item: IssueItem, noticeId: string, index: number): Record<string, unknown> {
  // photo_urls: extract URLs from photos (support both base64 dataUrl and storage URL)
  const photoUrls = item.photos.map(p => {
    // If it's already a storage URL (not base64), use directly
    if (p.dataUrl && !p.dataUrl.startsWith('data:')) {
      return p.dataUrl;
    }
    // For base64, still store but mark as legacy (will be migrated on save)
    return p.dataUrl || '';
  });

  return {
    notice_id: noticeId,
    issue_number: index + 1,
    description: item.description,
    category_id: item.subProjectCategory || null,
    category_name: '', // Will be resolved server-side or passed separately
    sub_category_id: item.subProjectSubCategory || null,
    sub_category_name: '', // Will be resolved server-side
    rectification_requirement: item.rectificationMeasures || null,
    deadline: item.completionDate || null,
    photo_urls: photoUrls,
    sort_order: index,
  };
}

/**
 * Upload base64 photos to cloud storage (R2/Supabase Storage) and replace dataUrl with cloud URL
 * This is called before saving to avoid storing large base64 strings in the database.
 */
async function migrateBase64Photos(notice: SavedNotice): Promise<SavedNotice> {
  let hasBase64 = false;

  // Check if any photo is base64
  for (const cat of notice.categories) {
    for (const issue of cat.issues) {
      for (const photo of issue.photos) {
        if (photo.dataUrl && photo.dataUrl.startsWith('data:')) {
          hasBase64 = true;
          break;
        }
      }
      if (hasBase64) break;
    }
    if (hasBase64) break;
  }

  if (!hasBase64) return notice;

  console.log('[DB-Adapter] Found base64 photos, migrating to cloud storage...');

  const migratedCategories = await Promise.all(
    notice.categories.map(async (cat) => {
      const migratedIssues = await Promise.all(
        cat.issues.map(async (issue) => {
          const migratedPhotos = await Promise.all(
            issue.photos.map(async (photo) => {
              if (!photo.dataUrl || !photo.dataUrl.startsWith('data:')) {
                return photo; // Already a URL, skip
              }

              try {
                // Convert base64 to File
                const res = await fetch(photo.dataUrl);
                const blob = await res.blob();
                const ext = photo.fileName?.split('.').pop() || 'jpg';
                const file = new File([blob], photo.fileName || `photo_${Date.now()}.${ext}`, {
                  type: blob.type || 'image/jpeg',
                });

                // Upload to cloud storage
                const result = await apiUpload.uploadPhotos([file], 'notices');

                if (result.success && result.data && result.data.length > 0) {
                  return {
                    ...photo,
                    dataUrl: result.data[0].url,
                  };
                }
              } catch (err) {
                console.error('[DB-Adapter] Photo migration failed:', err);
              }

              return photo; // Keep base64 if upload failed
            })
          );
          return { ...issue, photos: migratedPhotos };
        })
      );
      return { ...cat, issues: migratedIssues };
    })
  );

  return { ...notice, categories: migratedCategories };
}

/** Convert local SavedNotice to API create/update format */
function savedNoticeToApi(notice: SavedNotice): Record<string, unknown> {
  // Flatten all issues from categories into a single list
  const allIssues: IssueItem[] = [];
  for (const cat of notice.categories) {
    for (const issue of cat.issues) {
      allIssues.push(issue);
    }
  }

  return {
    id: notice.id,
    basic_info: {
      basicInfo: notice.basicInfo,
      categories: notice.categories,
    } as Record<string, unknown>,
    issues: allIssues.map((item, index) => issueItemToApiIssue(item, notice.id, index)),
    project_id: notice.organizationId || null,
    project_name: notice.projectName || null,
    division_id: notice.divisionId || null,
    division_name: notice.divisionName || null,
    organization_id: null, // Not used directly
    sub_project_category_id: notice.subProjectCategoryId || null,
    sub_project_category_name: notice.subProjectCategory || null,
    status: notice.status,
    issue_count: allIssues.length,
    sent_at: notice.sentAt ? new Date(notice.sentAt).toISOString() : null,
    sent_to: notice.sentTo || null,
  };
}

/** Convert API organization to local Organization format */
function apiOrgToOrganization(api: ApiOrganization): Organization {
  return {
    id: api.id,
    name: api.name,
    code: api.code || undefined,
    level: api.level,
    parentId: api.parentId || api.divisionId || api.organizationId || undefined,
    contactPerson: (api as Record<string, unknown>).manager as string | undefined || undefined,
    contactEmail: undefined,
    contactPhone: api.phone || undefined,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Convert API category to local SubProjectCategory format */
function apiCategoryToSubProject(api: ApiCategory): SubProjectCategory {
  return {
    id: api.id,
    code: api.code,
    name: api.name,
    parentId: api.parent_id || undefined,
    level: api.level,
    sortOrder: api.sort_order,
  };
}

// ==================== Adapter Functions ====================

/** Initialize database */
export async function initDatabase(): Promise<boolean> {
  if (!isSupabaseEnabled()) {
    return db.initDatabase();
  }

  try {
    // Try to seed initial data via API
    const result = await apiSeed.run({ force: false, skip_company: true });
    console.log('[DB-Adapter] Supabase seed result:', result);
    return result.success;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] Supabase initialization failed:', message);
    console.warn('[DB-Adapter] Falling back to IndexedDB');
    return db.initDatabase();
  }
}

/** Get organization tree (companies with divisions and projects) */
export async function getOrganizationTree() {
  if (!isSupabaseEnabled()) {
    return db.getOrganizationTree();
  }

  try {
    const result = await apiOrgs.getAll();
    const companies = result.data.organizations.map(apiOrgToOrganization);

    // Build divisions map by organization_id
    const divisionsByOrg = new Map<string, Organization[]>();
    for (const div of result.data.divisions) {
      const orgId = div.organizationId || div.parentId;
      if (orgId) {
        if (!divisionsByOrg.has(orgId)) {
          divisionsByOrg.set(orgId, []);
        }
        divisionsByOrg.get(orgId)!.push(apiOrgToOrganization(div));
      }
    }

    // Build projects map by division_id
    const projectsByDiv = new Map<string, Organization[]>();
    for (const proj of result.data.projects) {
      const divId = proj.divisionId || proj.parentId;
      if (divId) {
        if (!projectsByDiv.has(divId)) {
          projectsByDiv.set(divId, []);
        }
        projectsByDiv.get(divId)!.push(apiOrgToOrganization(proj));
      }
    }

    return companies.map(c => ({
      ...c,
      divisions: (divisionsByOrg.get(c.id) || []).map(div => ({
        ...div,
        projects: projectsByDiv.get(div.id) || [],
      })),
    }));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getOrganizationTree failed:', message);
    return db.getOrganizationTree();
  }
}

/** Get divisions */
export async function getDivisions(organizationId?: string) {
  if (!isSupabaseEnabled()) {
    return db.getDivisions(organizationId);
  }

  try {
    const result = await apiOrgs.listDivisions(organizationId);
    return result.data.map(apiOrgToOrganization);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getDivisions failed:', message);
    return db.getDivisions(organizationId);
  }
}

/** Get projects */
export async function getProjects(divisionId?: string) {
  if (!isSupabaseEnabled()) {
    return db.getProjects(divisionId);
  }

  try {
    const result = await apiOrgs.listProjects(divisionId);
    return result.data.map(apiOrgToOrganization);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getProjects failed:', message);
    return db.getProjects(divisionId);
  }
}

/** Save notice (create or update) */
export async function saveNotice(notice: SavedNotice) {
  if (!isSupabaseEnabled()) {
    return db.saveNotice(notice);
  }

  try {
    // Migrate base64 photos to cloud storage before saving
    const migratedNotice = await migrateBase64Photos(notice);
    const apiData = savedNoticeToApi(migratedNotice);

    // Try to check if notice exists by fetching it first
    let existingNotice: ApiNotice | null = null;
    try {
      const getResult = await apiNotices.get(notice.id);
      existingNotice = getResult.data;
    } catch (getError: unknown) {
      // If it's an auth error, don't fall back to IndexedDB - re-throw
      const errMsg = getError instanceof Error ? getError.message : '';
      if (errMsg.includes('401') || errMsg.includes('未登录')) {
        throw getError;
      }
      // 404 or other errors: not found, will create
    }

    if (existingNotice) {
      // Update existing notice
      const result = await apiNotices.update(notice.id, apiData as Parameters<typeof apiNotices.update>[1]);
      return apiNoticeToSaved(result.data as unknown as ApiNotice);
    } else {
      // Create new notice
      const result = await apiNotices.create(apiData as Parameters<typeof apiNotices.create>[0]);
      return apiNoticeToSaved(result.data as unknown as ApiNotice);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] saveNotice failed:', message);
    // Auth errors (401/403) should propagate to UI, not fall back silently
    if (message.includes('401') || message.includes('未登录') || message.includes('403') || message.includes('无权')) {
      throw error;
    }
    // Other errors (network, etc.) fall back to IndexedDB
    return db.saveNotice(notice);
  }
}

/** Update notice status */
export async function updateNoticeStatus(id: string, status: SavedNotice['status'], extra?: Partial<SavedNotice>) {
  if (!isSupabaseEnabled()) {
    return db.updateNoticeStatus(id, status, extra);
  }

  try {
    const updateData: Parameters<typeof apiNotices.update>[1] = { status };

    if (extra) {
      if (extra.sentAt !== undefined) {
        updateData.sent_at = extra.sentAt ? new Date(extra.sentAt).toISOString() : null;
      }
      if (extra.sentTo !== undefined) {
        updateData.sent_to = extra.sentTo;
      }
      if (extra.projectName !== undefined) {
        updateData.project_name = extra.projectName;
      }
      if (extra.divisionName !== undefined) {
        updateData.division_name = extra.divisionName;
      }
    }

    const result = await apiNotices.update(id, updateData);
    return result.data as unknown as ApiNotice;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] updateNoticeStatus failed:', message);
    return db.updateNoticeStatus(id, status, extra);
  }
}

/** Get notices with pagination and filters */
export async function getNotices(options?: {
  organizationId?: string;
  status?: string;
  startDate?: number;
  endDate?: number;
  limit?: number;
  offset?: number;
}) {
  if (!isSupabaseEnabled()) {
    return db.getNotices(options);
  }

  try {
    const apiOptions: Parameters<typeof apiNotices.list>[0] = {};

    if (options?.organizationId) {
      apiOptions.project_id = options.organizationId;
    }
    if (options?.status) {
      apiOptions.status = options.status;
    }
    if (options?.startDate) {
      apiOptions.start_date = new Date(options.startDate).toISOString();
    }
    if (options?.endDate) {
      apiOptions.end_date = new Date(options.endDate).toISOString();
    }
    if (options?.limit) {
      apiOptions.limit = options.limit;
    }
    if (options?.offset) {
      apiOptions.offset = options.offset;
    }

    const result = await apiNotices.list(apiOptions);
    return {
      data: result.data.map(apiNoticeToSaved),
      total: result.total || result.data.length,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getNotices failed:', message);
    return db.getNotices(options);
  }
}

/** Get monthly analysis data */
export async function getMonthlyAnalysis(year: number, month: number) {
  if (!isSupabaseEnabled()) {
    return db.getMonthlyAnalysis(year, month);
  }

  try {
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0, 23, 59, 59, 999);

    const result = await apiNotices.list({
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      limit: 1000,
    });

    const allNotices = result.data.map(apiNoticeToSaved);

    const divisionStats: Record<string, { name: string; count: number; issues: number }> = {};
    const categoryStats: Record<string, { name: string; code: string; count: number }> = {};
    const projectStats: Record<string, { name: string; division: string; count: number; issues: number }> = {};
    const natureStats: Record<string, number> = {};

    let totalIssues = 0;

    for (const notice of allNotices) {
      const divKey = notice.divisionName || '未分类';
      if (!divisionStats[divKey]) {
        divisionStats[divKey] = { name: divKey, count: 0, issues: 0 };
      }
      divisionStats[divKey].count += 1;

      const catKey = notice.subProjectCategory || '未分类';
      const catCode = notice.subProjectCategory || '';
      if (!categoryStats[catKey]) {
        categoryStats[catKey] = { name: catKey, code: catCode, count: 0 };
      }

      const projKey = notice.projectName || '未分类';
      if (!projectStats[projKey]) {
        projectStats[projKey] = { name: projKey, division: notice.divisionName || '未分类', count: 0, issues: 0 };
      }
      projectStats[projKey].count += 1;

      for (const category of notice.categories) {
        for (const issue of category.issues) {
          totalIssues += 1;
          divisionStats[divKey].issues += 1;
          projectStats[projKey].issues += 1;
          categoryStats[catKey].count += 1;

          if (issue.problemNature) {
            const nature = issue.problemNature.trim();
            natureStats[nature] = (natureStats[nature] || 0) + 1;
          }
        }
      }
    }

    return {
      period: `${year}年${month}月`,
      totalNotices: allNotices.length,
      totalIssues,
      divisionStats: Object.values(divisionStats),
      categoryStats: Object.values(categoryStats),
      projectStats: Object.values(projectStats),
      natureStats: Object.entries(natureStats).map(([name, count]) => ({ name, count })),
      notices: allNotices,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getMonthlyAnalysis failed:', message);
    return db.getMonthlyAnalysis(year, month);
  }
}

/** Export all data */
export async function exportData() {
  if (!isSupabaseEnabled()) {
    return db.exportData();
  }

  try {
    const [noticesResult, orgsResult, settingsResult, categoriesResult] = await Promise.all([
      apiNotices.list({ limit: 10000 }),
      apiOrgs.getAll(),
      apiSettings.list(),
      apiCategories.list({}),
    ]);

    // Convert orgs to flat array
    const allOrgs: Organization[] = [
      ...orgsResult.data.organizations.map(apiOrgToOrganization),
      ...orgsResult.data.divisions.map(apiOrgToOrganization),
      ...orgsResult.data.projects.map(apiOrgToOrganization),
    ];

    return {
      version: 2,
      exportDate: new Date().toISOString(),
      organizations: allOrgs,
      notices: noticesResult.data.map(apiNoticeToSaved),
      settings: settingsResult.data as unknown as SystemSettings[],
      subProjectCategories: categoriesResult.data.map(apiCategoryToSubProject),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] exportData failed:', message);
    return db.exportData();
  }
}

/** Import data */
export async function importData(data: {
  organizations?: Organization[];
  notices?: SavedNotice[];
  settings?: SystemSettings[];
  subProjectCategories?: SubProjectCategory[];
}) {
  if (!isSupabaseEnabled()) {
    return db.importData(data);
  }

  // Supabase mode: organizations are managed by QMS, skip
  console.log('[DB-Adapter] Import: organizations managed by QMS, skipping');

  try {
    if (data.notices?.length) {
      for (const notice of data.notices) {
        try {
          await apiNotices.create(savedNoticeToApi(notice) as Parameters<typeof apiNotices.create>[0]);
        } catch {
          // Skip duplicates
        }
      }
    }

    if (data.settings?.length) {
      for (const setting of data.settings) {
        await apiSettings.set(setting.key, setting.value);
      }
    }

    console.log('[DB-Adapter] Import completed');
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] importData failed:', message);
    return db.importData(data);
  }
}

/** Get a system setting */
export async function getSetting(key: string): Promise<string> {
  if (!isSupabaseEnabled()) {
    return db.getSetting(key);
  }

  try {
    const result = await apiSettings.get(key);
    return result.value || '';
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getSetting failed:', message);
    return db.getSetting(key);
  }
}

/** Set a system setting */
export async function setSetting(key: string, value: string) {
  if (!isSupabaseEnabled()) {
    return db.setSetting(key, value);
  }

  try {
    await apiSettings.set(key, value);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] setSetting failed:', message);
    return db.setSetting(key, value);
  }
}

/** Delete a notice */
export async function deleteNotice(id: string) {
  if (!isSupabaseEnabled()) {
    return db.notices.delete(id);
  }

  try {
    await apiNotices.delete(id);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] deleteNotice failed:', message);
    return db.notices.delete(id);
  }
}

/** Delete organization and all its children recursively via API in Supabase mode */
export async function deleteOrganizationRecursive(id: string) {
  if (isSupabaseEnabled()) {
    try {
      // The new single-table API handles cascade via FK constraint
      await apiOrgs.delete('organization', id);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[DB-Adapter] deleteOrganizationRecursive failed:', message);
      throw error;
    }
    return;
  }
  return db.deleteOrganizationRecursive(id);
}

/** Get all organizations (flat list) */
export async function getAllOrganizations(): Promise<Organization[]> {
  if (!isSupabaseEnabled()) {
    return db.organizations.toArray();
  }

  try {
    const result = await apiOrgs.getAll();
    return [
      ...result.data.organizations.map(apiOrgToOrganization),
      ...result.data.divisions.map(apiOrgToOrganization),
      ...result.data.projects.map(apiOrgToOrganization),
    ];
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getAllOrganizations failed:', message);
    return db.organizations.toArray();
  }
}

/** Add organization via API in Supabase mode, local IndexedDB otherwise */
export async function addOrganization(org: Organization) {
  if (isSupabaseEnabled()) {
    try {
      const payload: Record<string, unknown> = {
        name: org.name,
        code: org.code || null,
        level: org.level === 'division' ? 'division' : org.level === 'project' ? 'project' : 'company',
        parent_id: org.parentId || null,
      };
      const result = await apiOrgs.create(payload as Parameters<typeof apiOrgs.create>[0]);
      return result.data;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[DB-Adapter] addOrganization failed:', message);
      throw error;
    }
  }
  return db.organizations.add(org);
}

/** Update organization via API in Supabase mode, local IndexedDB otherwise */
export async function updateOrganization(id: string, data: { name?: string; code?: string; description?: string; location?: string; manager?: string; phone?: string; status?: string; contact_person?: string; contact_email?: string; contact_phone?: string; [key: string]: unknown }) {
  if (isSupabaseEnabled()) {
    try {
      // The new single-table API uses PATCH directly by id
      const payload: Record<string, unknown> = {};
      // Map field names to qns_org_nodes columns
      if (data.name !== undefined) payload.name = data.name;
      if (data.code !== undefined) payload.code = data.code || null;
      if (data.description !== undefined) payload.description = data.description || null;
      if (data.manager !== undefined) payload.manager = data.manager || null;
      if (data.contact_person !== undefined) payload.manager = data.contact_person || null;
      if (data.phone !== undefined) payload.phone = data.phone || null;
      if (data.contact_phone !== undefined) payload.phone = data.contact_phone || null;
      if (data.location !== undefined) payload.location = data.location || null;
      if (data.status !== undefined) payload.is_active = data.status === 'active';
      if (data.is_active !== undefined) payload.is_active = data.is_active;

      console.log('[DB-Adapter] updateOrganization:', id, JSON.stringify(payload));

      const result = await apiOrgs.update('organization', id, payload);
      console.log('[DB-Adapter] updateOrganization result:', JSON.stringify(result));
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[DB-Adapter] updateOrganization failed:', message);
      throw error;
    }
  }
  return db.organizations.update(id, data as Partial<Organization>);
}

/** Add email log entry (always local — tracks client-side send attempts) */
export async function addEmailLog(log: EmailLog) {
  // Email logs are always stored locally (they track local send attempts)
  return db.emailLogs.add(log);
}

/** Clear all notices (local only — destructive operation) */
export async function clearNotices() {
  if (isSupabaseEnabled()) {
    console.warn('[DB-Adapter] clearNotices: notices are stored in Supabase, local clear is a no-op');
    return;
  }
  return db.notices.clear();
}

/** Clear all email logs (local only) */
export async function clearEmailLogs() {
  // Email logs are always local
  return db.emailLogs.clear();
}

/** Get sub-project categories ordered by sortOrder */
export async function getSubProjectCategories(): Promise<SubProjectCategory[]> {
  if (!isSupabaseEnabled()) {
    return db.subProjectCategories.orderBy('sortOrder').toArray();
  }

  try {
    const result = await apiCategories.list({});
    return result.data.map(apiCategoryToSubProject);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getSubProjectCategories failed:', message);
    return db.subProjectCategories.orderBy('sortOrder').toArray();
  }
}

/** Get improvement tracking records */
export async function getTrackingRecords(options?: { notice_id?: string; status?: string }) {
  if (!isSupabaseEnabled()) {
    // Fallback: return empty array (no IndexedDB table for tracking records)
    return [];
  }

  try {
    const params: Record<string, string> = {};
    if (options?.notice_id) params.notice_id = options.notice_id;
    if (options?.status) params.status = options.status;
    const result = await apiTracking.list(params);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getTrackingRecords failed:', message);
    return [];
  }
}

/** Create or update a tracking record */
export async function saveTrackingRecord(record: {
  id?: string;
  notice_id: string;
  issue_id: string;
  assigned_to?: string;
  deadline?: string | null;
  status?: string;
}) {
  if (!isSupabaseEnabled()) {
    console.warn('[DB-Adapter] saveTrackingRecord: tracking records require Supabase, no-op');
    return null;
  }

  try {
    const result = await apiTracking.create(record);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] saveTrackingRecord failed:', message);
    return null;
  }
}

/** Update a tracking record */
export async function updateTrackingRecord(id: string, data: Omit<ApiTrackingRecordUpdate, 'id'>) {
  if (!isSupabaseEnabled()) {
    console.warn('[DB-Adapter] updateTrackingRecord: tracking records require Supabase, no-op');
    return null;
  }

  try {
    const result = await apiTracking.update(id, data);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] updateTrackingRecord failed:', message);
    return null;
  }
}

/** Get quality indicators */
export async function getQualityIndicators(options?: { period?: string; indicator_type?: string }) {
  if (!isSupabaseEnabled()) {
    // Fallback: return empty array (no IndexedDB table for indicators)
    return [];
  }

  try {
    const params: Record<string, string> = {};
    if (options?.period) params.period = options.period;
    if (options?.indicator_type) params.indicator_type = options.indicator_type;
    const result = await apiIndicators.list(params);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getQualityIndicators failed:', message);
    return [];
  }
}

/** Save quality indicator (upsert) */
export async function saveQualityIndicator(indicator: {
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
}) {
  if (!isSupabaseEnabled()) {
    console.warn('[DB-Adapter] saveQualityIndicator: indicators require Supabase, no-op');
    return null;
  }

  try {
    const result = await apiIndicators.create(indicator);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] saveQualityIndicator failed:', message);
    return null;
  }
}

/** Get analysis reports */
export async function getAnalysisReports(options?: { period?: string; report_type?: string }) {
  if (!isSupabaseEnabled()) {
    // Fallback: return empty array (no IndexedDB table for reports)
    return [];
  }

  try {
    const params: Record<string, string> = {};
    if (options?.period) params.period = options.period;
    if (options?.report_type) params.report_type = options.report_type;
    const result = await apiReports.list(params);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getAnalysisReports failed:', message);
    return [];
  }
}

/** Save analysis report */
export async function saveAnalysisReport(report: {
  id?: string;
  period: string;
  report_type: string;
  title: string;
  content?: string;
  summary_data?: Record<string, unknown>;
  charts_data?: Record<string, unknown>;
  generated_by?: string;
  published?: boolean;
}) {
  if (!isSupabaseEnabled()) {
    console.warn('[DB-Adapter] saveAnalysisReport: reports require Supabase, no-op');
    return null;
  }

  try {
    const result = await apiReports.create(report);
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] saveAnalysisReport failed:', message);
    return null;
  }
}

/** Get overdue tracking items for alerts */
export async function getOverdueTrackingItems() {
  if (!isSupabaseEnabled()) {
    return [];
  }

  try {
    const result = await apiTracking.list({ overdue: 'true' });
    return result.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[DB-Adapter] getOverdueTrackingItems failed:', message);
    return [];
  }
}

// ==================== Re-exports ====================

export type { SavedNotice, Organization, SubProjectCategory, SystemSettings, EmailLog } from './db';
export { db };

// Export the db instance for direct IndexedDB access if needed
export { db as dbInstance } from './db';
