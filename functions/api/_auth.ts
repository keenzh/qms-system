// Auth utilities for Cloudflare Workers (Web Crypto API only)
// No external dependencies

const JWT_ALG = 'HS256';
const PBKDF2_ITERATIONS = 100000;
const KEY_LENGTH = 32; // 256 bits
const TOKEN_EXPIRY_HOURS = 24;

// ==================== Base64URL encoding ====================

function base64UrlEncode(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; i++) {
    binary += String.fromCharCode(data[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// ==================== Password Hashing (PBKDF2) ====================

export interface PasswordHashResult {
  hash: string; // format: "salt_base64:hash_base64"
  verify: (password: string) => Promise<boolean>;
}

export async function hashPassword(password: string): Promise<PasswordHashResult> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const encoder = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_LENGTH * 8
  );

  const saltBase64 = arrayBufferToBase64(salt.buffer);
  const hashBase64 = arrayBufferToBase64(derivedBits);
  const stored = `${saltBase64}:${hashBase64}`;

  return {
    hash: stored,
    verify: async (pwd: string) => verifyPassword(pwd, stored),
  };
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    const [saltBase64, hashBase64] = storedHash.split(':');
    if (!saltBase64 || !hashBase64) return false;

    const salt = new Uint8Array(base64ToArrayBuffer(saltBase64));
    const expectedHash = new Uint8Array(base64ToArrayBuffer(hashBase64));
    const encoder = new TextEncoder();

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );

    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      KEY_LENGTH * 8
    );

    const derived = new Uint8Array(derivedBits);
    if (derived.length !== expectedHash.length) return false;

    for (let i = 0; i < derived.length; i++) {
      if (derived[i] !== expectedHash[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ==================== JWT ====================

export interface JwtPayload {
  sub: string;
  username: string;
  role: string;
  division_id: string | null;
  project_id: string | null;
  display_name: string;
  iat: number;
  exp: number;
}

function encodeJwtPart(data: object): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(data)));
}

async function getSigningKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signJwt(payload: Omit<JwtPayload, 'iat' | 'exp'>, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = {
    ...payload,
    iat: now,
    exp: now + TOKEN_EXPIRY_HOURS * 3600,
  };

  const header = encodeJwtPart({ alg: JWT_ALG, typ: 'JWT' });
  const body = encodeJwtPart(fullPayload);
  const signInput = `${header}.${body}`;

  const key = await getSigningKey(secret);
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(signInput)
  );

  return `${signInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const signInput = `${header}.${body}`;
    const key = await getSigningKey(secret);

    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      base64UrlDecode(signature),
      new TextEncoder().encode(signInput)
    );

    if (!isValid) return null;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body))) as JwtPayload;

    // Check expiration
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

// ==================== Auth Helpers ====================

export interface AuthUser {
  id: string;
  username: string;
  role: string;
  division_id: string | null;
  project_id: string | null;
  display_name: string;
}

export const JWT_SECRET = 'qns_quality_notice_jwt_secret_2026';

export function extractToken(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
}

export async function authenticateRequest(request: Request): Promise<AuthUser | null> {
  const token = extractToken(request);
  if (!token) return null;

  const payload = await verifyJwt(token, JWT_SECRET);
  if (!payload) return null;

  return {
    id: payload.sub,
    username: payload.username,
    role: payload.role,
    division_id: payload.division_id,
    project_id: payload.project_id,
    display_name: payload.display_name,
  };
}

// ==================== Permission Checks ====================

/** Check if user has one of the required roles */
export function hasRole(user: AuthUser, roles: string[]): boolean {
  return roles.includes(user.role);
}

/** Check if user can access a notice (by division/project filter) */
export function canAccessNotice(user: AuthUser, noticeDivisionId?: string | null, noticeProjectId?: string | null): boolean {
  // Company admin and tech dept can access everything
  if (user.role === 'company_admin' || user.role === 'tech_dept') return true;

  // Division user can access notices in their division
  if (user.role === 'division_user') {
    return noticeDivisionId === user.division_id;
  }

  // Project user can access notices in their project
  if (user.role === 'project_user') {
    return noticeProjectId === user.project_id;
  }

  return false;
}

/** Check if user can create/edit/delete notices — company_admin, tech_dept, division_user */
export function canManageNotices(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
}

/** Check if user can create notices (subset of manage) — company_admin, tech_dept, division_user */
export function canCreateNotice(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
}

/** Check if user can manage settings/org/staff — company_admin + tech_dept */
export function canManageSettings(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept';
}

/** Check if user can manage IT/admin functions: push, import/export, data config — only tech_dept (admin) */
export function canAdminOperations(user: AuthUser): boolean {
  return user.role === 'tech_dept';
}

/** Check if user can push notifications — all authenticated users can push */
export function canPushNotification(user: AuthUser): boolean {
  return true;
}

/** Check if user can configure push/notification settings — tech_dept and company_admin */
export function canConfigurePush(user: AuthUser): boolean {
  return user.role === 'tech_dept' || user.role === 'company_admin';
}

/** Check if user can view notification logs — only tech_dept (admin) */
export function canViewNotificationLogs(user: AuthUser): boolean {
  return user.role === 'tech_dept';
}

/** Check if user can manage accounts (user CRUD) — only tech_dept (admin) */
export function canManageUsers(user: AuthUser): boolean {
  return user.role === 'tech_dept';
}

/** Check if user can configure organization structure — company_admin + tech_dept */
export function canManageOrganization(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept';
}

/** Check if user can import/export data — only tech_dept (admin) */
export function canImportExport(user: AuthUser): boolean {
  return user.role === 'tech_dept';
}

/** Check if user can submit rectification feedback */
export function canSubmitRectification(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'project_user';
}

/** Check if user can verify rectification feedback */
export function canVerifyRectification(user: AuthUser): boolean {
  return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
}

/** Get role display name */
export function getRoleDisplayName(role: string): string {
  const map: Record<string, string> = {
    company_admin: '公司管理层',
    tech_dept: '系统管理员',
    division_user: '事业部',
    project_user: '项目部',
  };
  return map[role] || role;
}

/** Get role description */
export function getRoleDescription(role: string): string {
  const map: Record<string, string> = {
    company_admin: '公司直属层级，拥有全部数据权限，可查看全部整改单、推送通知、管理组织和人员',
    tech_dept: '系统管理员，拥有全部权限：推送配置、导入导出、账号管理、整改单开具、系统设置',
    division_user: '事业部工程技术部，可查看和开具本事业部范围整改单、验证整改结果、推送通知',
    project_user: '项目部人员，可查看本项目通知单、接收并回复整改通知单，不可开具整改单',
  };
  return map[role] || '';
}

/** Get all roles */
export function getAllRoles(): { value: string; label: string; description: string }[] {
  return [
    { value: 'company_admin', label: '公司直属', description: '公司直属层级，拥有全部数据权限，可查看全部整改单、推送通知、管理组织和人员' },
    { value: 'tech_dept', label: '系统管理员', description: '系统管理员，拥有全部权限：推送配置、导入导出、账号管理、整改单开具、系统设置' },
    { value: 'division_user', label: '事业部工程部', description: '事业部工程技术部，可查看和开具本事业部范围整改单、验证整改结果、推送通知' },
    { value: 'project_user', label: '项目部', description: '项目部人员，可查看本项目通知单、接收并回复整改通知单，不可开具整改单' },
  ];
}
