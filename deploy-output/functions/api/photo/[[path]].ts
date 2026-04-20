// Photo serving route - Serves photos from Cloudflare R2
// Route: /api/photo/{storagePath}
// Falls back to proxying Supabase Storage URLs if R2 object not found
import type { Env } from '../_utils';

const SUPABASE_URL = 'https://xyzbukujktgygdrqhhl.supabase.co';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    // Extract the path after /api/photo/
    const url = new URL(request.url);
    const storagePath = decodeURIComponent(url.pathname.replace(/^\/api\/photo\//, ''));

    if (!storagePath) {
      return new Response('Not found', { status: 404 });
    }

    // Security: prevent path traversal
    if (storagePath.includes('..') || storagePath.startsWith('/')) {
      return new Response('Invalid path', { status: 400 });
    }

    const r2 = (env as Record<string, unknown>).PHOTO_BUCKET as R2Bucket | undefined;

    // === Try R2 first ===
    if (r2) {
      try {
        const object = await r2.get(storagePath);
        if (object) {
          const headers = new Headers();
          object.writeHttpMetadata(headers);
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
          headers.set('Access-Control-Allow-Origin', '*');
          headers.set('ETag', object.httpEtag);

          return new Response(object.body, { headers });
        }
      } catch (err) {
        console.error('R2 get failed:', err);
      }
    }

    // === Fallback: Proxy from Supabase Storage ===
    try {
      const supabasePublicUrl = `${SUPABASE_URL}/storage/v1/object/public/notice-photos/${storagePath}`;
      const response = await fetch(supabasePublicUrl, {
        headers: { 'Cache-Control': 'no-cache' },
      });

      if (response.ok) {
        const headers = new Headers(response.headers);
        headers.set('Access-Control-Allow-Origin', '*');
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');

        return new Response(response.body, { headers });
      }
    } catch (err) {
      console.error('Supabase proxy failed:', err);
    }

    return new Response('Image not found', { status: 404 });
  } catch (error) {
    console.error('Photo serve error:', error);
    return new Response('Internal error', { status: 500 });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
};
