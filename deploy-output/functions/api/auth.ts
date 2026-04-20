// Auth API - Cloudflare Pages Function
// Login, current user, password change, user management
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders, parseQueryParams } from './_utils';
import { verifyPassword, hashPassword, signJwt, authenticateRequest, getRoleDisplayName, getAllRoles, getRoleDescription, JWT_SECRET } from './_auth';
import type { AuthUser } from './_auth';

const TABLE = 'qns_users';
const STAFF_TABLE = 'staff';
const DEFAULT_PASSWORD = 'Qns@2026';

// ==================== POST: Login ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as Record<string, unknown>;
    const { action } = body;

    // Route to sub-actions
    if (action === 'change_password') return handleChangePassword(env, body);
    if (action === 'create_user') return handleCreateUser(env, body);
    if (action === 'update_user') return handleUpdateUser(env, body);
    if (action === 'list_users') return handleListUsers(env);
    if (action === 'delete_user') return handleDeleteUser(env, body);
    if (action === 'batch_create_users') return handleBatchCreateUsers(env, body);
    if (action === 'reset_password') return handleResetPassword(env, body);
    if (action === 'sync_users_from_staff') return handleSyncUsersFromStaff(env, body);

    // Default: login
    return handleLogin(env, body);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Auth POST error:', error);
    return errorResponse(message, 500);
  }
};

async function handleLogin(env: Env, body: Record<string, unknown>) {
  const { username, password } = body;

  if (!username || !password) {
    return errorResponse('请输入用户名和密码');
  }

  // Fetch user from database
  const url = new URL(supabaseUrl(env, TABLE));
  url.searchParams.set('username', `eq.${username as string}`);
  url.searchParams.set('is_active', 'eq.true');
  url.searchParams.set('select', '*');
  url.searchParams.set('limit', '1');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: supabaseHeaders(env),
  });

  if (!response.ok) {
    return errorResponse('登录失败', 500);
  }

  const users = await response.json() as Record<string, unknown>[];
  if (users.length === 0) {
    return errorResponse('用户名或密码错误', 401);
  }

  const user = users[0];

  // Verify password
  const isValid = await verifyPassword(password as string, user.password_hash as string);
  if (!isValid) {
    return errorResponse('用户名或密码错误', 401);
  }

  // Update last login
  const updateUrl = new URL(supabaseUrl(env, TABLE));
  updateUrl.searchParams.set('id', `eq.${user.id}`);
  await fetch(updateUrl.toString(), {
    method: 'PATCH',
    headers: supabaseHeaders(env),
    body: JSON.stringify({ last_login: new Date().toISOString() }),
  });

  // Sign JWT
  const token = await signJwt(
    {
      sub: user.id as string,
      username: user.username as string,
      role: user.role as string,
      division_id: (user.division_id as string) || null,
      project_id: (user.project_id as string) || null,
      display_name: user.display_name as string,
    },
    JWT_SECRET
  );

  return jsonResponse({
    success: true,
    token,
    user: {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
      role_display: getRoleDisplayName(user.role as string),
      division_id: user.division_id,
      project_id: user.project_id,
    },
    message: '登录成功',
  });
}

async function handleChangePassword(env: Env, body: Record<string, unknown>) {
  const user = await authenticateRequest(env.SUPABASE_SERVICE_KEY ? { headers: { Authorization: `Bearer ${(body.token as string) || ''}` } } as Request : new Request(''));
  
  // Actually, we need to get the token from the body or headers
  // For simplicity, accept token in body
  const { token, old_password, new_password } = body;
  
  if (!token || !old_password || !new_password) {
    return errorResponse('缺少必要参数');
  }

  // Verify old password via separate request
  const verifyUrl = new URL(supabaseUrl(env, TABLE));
  verifyUrl.searchParams.set('select', '*');
  verifyUrl.searchParams.set('limit', '1');
  
  // We'll validate the token to get the user ID
  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期，请重新登录', 401);

  verifyUrl.searchParams.set('id', `eq.${payload.sub}`);
  const resp = await fetch(verifyUrl.toString(), { headers: supabaseHeaders(env) });
  if (!resp.ok) return errorResponse('用户不存在');
  const users = await resp.json() as Record<string, unknown>[];
  if (users.length === 0) return errorResponse('用户不存在');

  const dbUser = users[0];
  const valid = await verifyPassword(old_password as string, dbUser.password_hash as string);
  if (!valid) return errorResponse('原密码错误');

  // Hash new password
  const result = await hashPassword(new_password as string);
  
  // Update
  const updateUrl = new URL(supabaseUrl(env, TABLE));
  updateUrl.searchParams.set('id', `eq.${payload.sub}`);
  const updateResp = await fetch(updateUrl.toString(), {
    method: 'PATCH',
    headers: supabaseHeaders(env),
    body: JSON.stringify({ password_hash: result.hash }),
  });

  if (!updateResp.ok) return errorResponse('密码修改失败');

  return jsonResponse({ success: true, message: '密码修改成功' });
}

async function handleCreateUser(env: Env, body: Record<string, unknown>) {
  // Auth check: only admin/tech can create users
  const user = await authenticateRequest(contextFromBody(body));
  // Fallback: accept token in body for simplicity from settings page
  const { token, username, password, display_name, role, division_id, project_id } = body;

  if (!token) return errorResponse('未登录', 401);

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权限创建用户', 403);
  }

  if (!username || !password || !display_name || !role) {
    return errorResponse('用户名、密码、姓名、角色为必填项');
  }
  if (!['company_admin', 'tech_dept', 'division_user', 'project_user'].includes(role as string)) {
    return errorResponse('无效的角色');
  }

  // Hash password
  const hashResult = await hashPassword(password as string);

  const row: Record<string, unknown> = {
    username: username,
    password_hash: hashResult.hash,
    display_name: display_name,
    role: role,
    division_id: division_id || null,
    project_id: project_id || null,
    is_active: true,
  };

  const url = supabaseUrl(env, TABLE);
  const resp = await fetch(url.toString(), {
    method: 'POST',
    headers: supabaseHeaders(env, 'return=representation'),
    body: JSON.stringify(row),
  });

  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({ message: resp.statusText }));
    const msg = (errData as Record<string, unknown>).message || resp.statusText;
    if (String(msg).includes('duplicate') || String(msg).includes('unique')) {
      return errorResponse('用户名已存在');
    }
    return errorResponse(`创建用户失败: ${msg}`);
  }

  const created = await resp.json() as Record<string, unknown>[];
  return jsonResponse({
    success: true,
    data: { id: created[0]?.id, username },
    message: '用户创建成功',
  });
}

async function handleUpdateUser(env: Env, body: Record<string, unknown>) {
  const { token, id, display_name, role, division_id, project_id, is_active } = body;

  if (!token || !id) return errorResponse('缺少必要参数');

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权限修改用户', 403);
  }

  const updates: Record<string, unknown> = {};
  if (display_name !== undefined) updates.display_name = display_name;
  if (role !== undefined) updates.role = role;
  if (division_id !== undefined) updates.division_id = division_id || null;
  if (project_id !== undefined) updates.project_id = project_id || null;
  if (is_active !== undefined) updates.is_active = is_active;

  const url = new URL(supabaseUrl(env, TABLE));
  url.searchParams.set('id', `eq.${id as string}`);
  const resp = await fetch(url.toString(), {
    method: 'PATCH',
    headers: supabaseHeaders(env, 'return=representation'),
    body: JSON.stringify(updates),
  });

  if (!resp.ok) return errorResponse('更新用户失败');

  return jsonResponse({ success: true, message: '用户更新成功' });
}

async function handleDeleteUser(env: Env, body: Record<string, unknown>) {
  const { token, id } = body;

  if (!token || !id) return errorResponse('缺少必要参数');

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权限删除用户', 403);
  }
  // Prevent self-delete
  if (payload.sub === id) return errorResponse('不能删除自己的账号');

  const url = new URL(supabaseUrl(env, TABLE));
  url.searchParams.set('id', `eq.${id as string}`);
  const resp = await fetch(url.toString(), {
    method: 'DELETE',
    headers: supabaseHeaders(env),
  });

  if (!resp.ok) return errorResponse('删除用户失败');

  return jsonResponse({ success: true, message: '用户删除成功' });
}

async function handleListUsers(env: Env) {
  const url = new URL(supabaseUrl(env, TABLE));
  url.searchParams.set('select', 'id, username, display_name, role, division_id, project_id, is_active, last_login, created_at');
  url.searchParams.set('order', 'created_at.asc');

  const resp = await fetch(url.toString(), { headers: supabaseHeaders(env) });
  if (!resp.ok) return errorResponse('查询用户失败');

  const users = await resp.json() as Record<string, unknown>[];
  const result = users.map(u => ({
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    role_display: getRoleDisplayName(u.role as string),
    role_description: getRoleDescription(u.role as string),
    division_id: u.division_id,
    project_id: u.project_id,
    is_active: u.is_active,
    last_login: u.last_login,
    created_at: u.created_at,
  }));

  return jsonResponse({ data: result, total: result.length });
}

async function handleBatchCreateUsers(env: Env, body: Record<string, unknown>) {
  const { token, users } = body;

  if (!token) return errorResponse('未登录', 401);

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权创建用户', 403);
  }

  if (!Array.isArray(users) || users.length === 0 || users.length > 100) {
    return errorResponse('用户列表不能为空且不能超过100个');
  }

  const validRoles = ['company_admin', 'tech_dept', 'division_user', 'project_user'];
  const results: Array<{ success: boolean; username: string; message: string }> = [];
  const rows: Record<string, unknown>[] = [];

  for (const u of users as Record<string, unknown>[]) {
    const username = u.username as string;
    const password = u.password as string;
    const display_name = u.display_name as string;
    const role = u.role as string;
    const division_id = (u.division_id as string) || null;
    const project_id = (u.project_id as string) || null;

    if (!username || !password || !display_name || !role) {
      results.push({ success: false, username: username || '(空)', message: '用户名、密码、姓名、角色为必填项' });
      continue;
    }

    if (!validRoles.includes(role)) {
      results.push({ success: false, username, message: `无效的角色: ${role}` });
      continue;
    }

    const hashResult = await hashPassword(password);
    rows.push({
      username,
      password_hash: hashResult.hash,
      display_name,
      role,
      division_id,
      project_id,
      is_active: true,
    });
    results.push({ success: true, username, message: '' });
  }

  // Batch insert
  if (rows.length > 0) {
    const url = supabaseUrl(env, TABLE);
    const resp = await fetch(url.toString(), {
      method: 'POST',
      headers: supabaseHeaders(env, 'return=representation', 'prefer=return=minimal'),
      body: JSON.stringify(rows),
    });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({ message: resp.statusText }));
      return errorResponse(`批量创建失败: ${(errData as Record<string, unknown>).message || resp.statusText}`);
    }
  }

  const successCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;

  return jsonResponse({
    success: true,
    data: results,
    message: `成功创建 ${successCount} 个账号${failCount > 0 ? `，${failCount} 个失败` : ''}`,
  });
}

async function handleResetPassword(env: Env, body: Record<string, unknown>) {
  const { token, id, new_password } = body;

  if (!token || !id || !new_password) return errorResponse('缺少必要参数');

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权重置密码', 403);
  }

  if (String(new_password).length < 6) {
    return errorResponse('密码长度不能少于6位');
  }

  const hashResult = await hashPassword(String(new_password));

  const url = new URL(supabaseUrl(env, TABLE));
  url.searchParams.set('id', `eq.${id as string}`);
  const resp = await fetch(url.toString(), {
    method: 'PATCH',
    headers: supabaseHeaders(env),
    body: JSON.stringify({ password_hash: hashResult.hash }),
  });

  if (!resp.ok) return errorResponse('密码重置失败');

  return jsonResponse({ success: true, message: '密码已重置' });
}

// ==================== Sync users from staff table ====================
// Uses batch upsert to avoid Cloudflare Function timeout with many staff members
async function handleSyncUsersFromStaff(env: Env, body: Record<string, unknown>) {
  const { token } = body;

  if (!token) return errorResponse('未登录', 401);

  const { verifyJwt } = await import('./_auth');
  const payload = await verifyJwt(token as string, JWT_SECRET);
  if (!payload) return errorResponse('登录已过期', 401);
  if (!['company_admin', 'tech_dept'].includes(payload.role)) {
    return errorResponse('无权同步人员', 403);
  }

  // Step 1: Fetch all staff members
  const staffUrl = new URL(supabaseUrl(env, STAFF_TABLE));
  staffUrl.searchParams.set('select', 'id,name,employee_id,position,title,division_id,project_id,role,is_active');
  staffUrl.searchParams.set('is_active', 'eq.true');
  staffUrl.searchParams.set('limit', '500');
  staffUrl.searchParams.set('order', 'id');

  const staffResp = await fetch(staffUrl.toString(), { headers: supabaseHeaders(env) });
  if (!staffResp.ok) return errorResponse('查询人员列表失败', 500);

  const staffList = await staffResp.json() as Array<Record<string, unknown>>;
  if (staffList.length === 0) {
    return jsonResponse({ success: true, message: '人员列表为空，无数据可同步', data: { created: 0, updated: 0, skipped: 0 } });
  }

  // Step 2: Fetch existing users
  const usersUrl = new URL(supabaseUrl(env, TABLE));
  usersUrl.searchParams.set('select', 'id,username,display_name,role,division_id,project_id');
  usersUrl.searchParams.set('limit', '500');

  const usersResp = await fetch(usersUrl.toString(), { headers: supabaseHeaders(env) });
  const existingUsers = await usersResp.json() as Array<Record<string, unknown>>;

  // Build username -> user map for fast lookup
  const userMap = new Map<string, Record<string, unknown>>();
  for (const u of existingUsers) {
    userMap.set(u.username as string, u);
  }

  // Step 3: Determine role from staff data
  function determineRole(staff: Record<string, unknown>): string {
    if (staff.role === 'company_admin' || staff.role === 'tech_dept') return staff.role as string;
    if (staff.role === 'division_user' || staff.role === 'project_user') return staff.role as string;
    if (staff.project_id) return 'project_user';
    if (staff.division_id) return 'division_user';
    return 'tech_dept';
  }

  // Step 4: Generate username from employee_id
  function generateUsername(staff: Record<string, unknown>): string {
    const empId = (staff.employee_id as string)?.trim();
    if (empId) return empId.toLowerCase().replace(/\s+/g, '_');
    return `staff_${staff.id as string}`;
  }

  // Step 5: Hash the default password once
  const { hash, salt } = await hashPassword(DEFAULT_PASSWORD);

  // Step 6: Separate into new users (batch insert) and updates (batch patch)
  const toInsert: Array<Record<string, unknown>> = [];
  const toUpdate: Array<{ id: string; updates: Record<string, unknown> }> = [];
  let skipped = 0;
  const results: Array<{ name: string; action: string; username: string; message: string }> = [];

  for (const staff of staffList) {
    const username = generateUsername(staff);
    const displayName = staff.name as string;
    const role = determineRole(staff);

    const existing = userMap.get(username);
    if (existing) {
      const needUpdate =
        (existing.display_name !== displayName) ||
        (existing.role !== role) ||
        (existing.division_id !== staff.division_id) ||
        (existing.project_id !== staff.project_id);

      if (needUpdate) {
        toUpdate.push({
          id: existing.id as string,
          updates: {
            display_name: displayName,
            role,
            division_id: staff.division_id || null,
            project_id: staff.project_id || null,
          },
        });
        results.push({ name: displayName, action: '更新', username, message: `角色=${getRoleDisplayName(role)}` });
      } else {
        skipped++;
      }
    } else {
      toInsert.push({
        username,
        password_hash: hash,
        password_salt: salt,
        display_name: displayName,
        role,
        division_id: staff.division_id || null,
        project_id: staff.project_id || null,
        is_active: true,
      });
      results.push({ name: displayName, action: '创建', username, message: `角色=${getRoleDisplayName(role)}，默认密码=${DEFAULT_PASSWORD}` });
    }
  }

  // Step 7: Batch insert new users (upsert with on conflict)
  let created = 0;
  let updated = 0;

  if (toInsert.length > 0) {
    // Supabase supports POST with array for batch insert
    // Use upsert to handle potential duplicates
    const insertUrl = supabaseUrl(env, TABLE);
    const insertResp = await fetch(insertUrl.toString(), {
      method: 'POST',
      headers: supabaseHeaders(env, 'resolution=merge-duplicates,return=representation'),
      body: JSON.stringify(toInsert),
    });

    if (insertResp.ok) {
      created = toInsert.length;
    } else {
      const errText = await insertResp.text().catch(() => '');
      // If batch fails, try inserting in smaller batches of 20
      let batchCreated = 0;
      for (let i = 0; i < toInsert.length; i += 20) {
        const batch = toInsert.slice(i, i + 20);
        const batchResp = await fetch(insertUrl.toString(), {
          method: 'POST',
          headers: supabaseHeaders(env, 'resolution=merge-duplicates,return=representation'),
          body: JSON.stringify(batch),
        });
        if (batchResp.ok) {
          batchCreated += batch.length;
        } else {
          console.error(`Batch insert failed (offset ${i}):`, await batchResp.text().catch(() => batchResp.statusText));
        }
      }
      created = batchCreated;
      console.error('Batch insert error, fell back to small batches:', errText);
    }
  }

  // Step 8: Batch update existing users (individual PATCH calls, but limited to changed ones)
  if (toUpdate.length > 0) {
    // Use Promise.all with concurrency limit of 10
    const concurrencyLimit = 10;
    for (let i = 0; i < toUpdate.length; i += concurrencyLimit) {
      const batch = toUpdate.slice(i, i + concurrencyLimit);
      const promises = batch.map(async ({ id, updates }) => {
        const updateUrl = new URL(supabaseUrl(env, TABLE));
        updateUrl.searchParams.set('id', `eq.${id}`);
        const resp = await fetch(updateUrl.toString(), {
          method: 'PATCH',
          headers: supabaseHeaders(env),
          body: JSON.stringify(updates),
        });
        return resp.ok;
      });
      const batchResults = await Promise.all(promises);
      updated += batchResults.filter(Boolean).length;
    }
  }

  return jsonResponse({
    success: true,
    message: `同步完成：新建 ${created} 个，更新 ${updated} 个，跳过 ${skipped} 个`,
    data: { created, updated, skipped, total_staff: staffList.length, results },
  });
}

// ==================== GET: Get current user (from token) ====================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录', 401);
    }

    // Fetch latest user info from DB
    const url = new URL(supabaseUrl(env, TABLE));
    url.searchParams.set('id', `eq.${user.id}`);
    url.searchParams.set('select', 'id, username, display_name, role, division_id, project_id, is_active');
    url.searchParams.set('limit', '1');

    const resp = await fetch(url.toString(), { headers: supabaseHeaders(env) });
    if (!resp.ok || !(await resp.json() as Record<string, unknown>[]).length) {
      return errorResponse('用户不存在', 401);
    }

    const [dbUser] = await resp.json() as Record<string, unknown>[];
    if (!dbUser.is_active) {
      return errorResponse('账号已禁用', 403);
    }

    return jsonResponse({
      data: {
        id: dbUser.id,
        username: dbUser.username,
        display_name: dbUser.display_name,
        role: dbUser.role,
        role_display: getRoleDisplayName(dbUser.role as string),
        division_id: dbUser.division_id,
        project_id: dbUser.project_id,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Auth GET error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== OPTIONS: CORS ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: corsHeaders() });
};

// Helper
function contextFromBody(body: Record<string, unknown>): Request {
  return new Request('https://internal', {
    headers: { Authorization: `Bearer ${body.token || ''}` },
  });
}
