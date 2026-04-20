// Tencent Cloud COS (Cloud Object Storage) utility
// COS v4 Authorization signature for Cloudflare Workers (Web Crypto API)

interface CosConfig {
  secretId: string;
  secretKey: string;
  bucket: string;
  region: string;
}

/** Get COS config from env (returns null if not configured) */
function getCosConfig(env: Record<string, unknown>): CosConfig | null {
  const secretId = env.COS_SECRET_ID as string | undefined;
  const secretKey = env.COS_SECRET_KEY as string | undefined;
  const bucket = env.COS_BUCKET as string | undefined;
  const region = env.COS_REGION as string | undefined;
  if (!secretId || !secretKey || !bucket || !region) return null;
  return { secretId, secretKey, bucket, region };
}

/** Get public URL base for the COS bucket */
function getCosPublicUrl(config: CosConfig): string {
  return `https://${config.bucket}.cos.${config.region}.myqcloud.com`;
}

// ==================== Crypto helpers ====================

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha1(keyData: string | ArrayBuffer, message: string): Promise<ArrayBuffer> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    typeof keyData === 'string' ? encoder.encode(keyData) : keyData,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', key, encoder.encode(message));
}

async function sha1Hex(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-1', encoder.encode(data));
  return bufferToHex(hash);
}

// ==================== COS Authorization ====================

/**
 * Generate COS v4 Authorization header value
 * @see https://cloud.tencent.com/document/product/436/7778
 */
async function generateAuthorization(
  config: CosConfig,
  method: string,
  path: string,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const keyTime = `${now};${now + 3600}`; // 1 hour validity

  // SignKey = HMAC-SHA1(SecretKey, KeyTime)
  const signKey = await hmacSha1(config.secretKey, keyTime);

  // HttpString (lowercase method, uri, empty query, sorted headers)
  const httpString = [
    method.toLowerCase(),
    path,
    '',
    `host=${config.bucket}.cos.${config.region}.myqcloud.com`,
    '',
  ].join('\n');

  // StringToSign
  const httpStringSha1 = await sha1Hex(httpString);
  const stringToSign = `sha1\n${keyTime}\n${httpStringSha1}\n`;

  // Signature
  const signature = bufferToHex(await hmacSha1(signKey, stringToSign));

  return [
    `q-sign-algorithm=sha1`,
    `q-ak=${config.secretId}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    `q-header-list=host`,
    `q-url-param-list=`,
    `q-signature=${signature}`,
  ].join('&');
}

// ==================== Public API ====================

/**
 * Upload a file to COS
 * @returns Object URL if successful, null if COS not configured or upload failed
 */
export async function uploadToCos(
  env: Record<string, unknown>,
  file: File | Blob,
  storagePath: string,
  contentType: string,
  metadata?: Record<string, string>,
): Promise<{ url: string; storage: 'cos' } | null> {
  const config = getCosConfig(env);
  if (!config) return null;

  try {
    const url = `${getCosPublicUrl(config)}/${storagePath}`;
    const auth = await generateAuthorization(config, 'PUT', `/${storagePath}`);

    const headers: Record<string, string> = {
      'Authorization': auth,
      'Content-Type': contentType,
    };

    if (metadata) {
      for (const [key, value] of Object.entries(metadata)) {
        headers[`x-cos-meta-${key}`] = value;
      }
    }

    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: file,
    });

    if (response.ok) {
      return { url, storage: 'cos' };
    }

    console.error('COS upload failed:', response.status, await response.text());
    return null;
  } catch (err) {
    console.error('COS upload exception:', err);
    return null;
  }
}

/**
 * Delete a file from COS
 */
export async function deleteFromCos(
  env: Record<string, unknown>,
  storagePath: string,
): Promise<boolean> {
  const config = getCosConfig(env);
  if (!config) return false;

  try {
    const url = `${getCosPublicUrl(config)}/${storagePath}`;
    const auth = await generateAuthorization(config, 'DELETE', `/${storagePath}`);

    const response = await fetch(url, {
      method: 'DELETE',
      headers: { 'Authorization': auth },
    });

    return response.ok || response.status === 204;
  } catch (err) {
    console.error('COS delete exception:', err);
    return false;
  }
}

/**
 * Check if a URL is a COS URL
 */
export function isCosUrl(url: string): boolean {
  return url.includes('.cos.') && url.includes('.myqcloud.com');
}

/**
 * Extract storage path from a COS URL
 * e.g. "https://bucket.cos.ap-nanjing.myqcloud.com/notices/123.jpg" → "notices/123.jpg"
 */
export function extractCosPath(url: string): string | null {
  const match = url.match(/\.cos\.[^/]+\.myqcloud\.com\/(.+)$/);
  return match ? match[1] : null;
}
