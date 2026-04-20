// Photo Upload API - Cloudflare Pages Function
// Storage priority: COS > R2 > Supabase Storage > client-side base64 fallback
// Returns public-accessible URLs
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse } from './_utils';
import { authenticateRequest, canManageNotices, canCreateNotice } from './_auth';
import { uploadToCos, deleteFromCos, isCosUrl, extractCosPath } from './_cos';

const R2_PUBLIC_URL = 'https://q-notice.csci-sd.site';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    // Auth check
    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录，请先登录', 401);
    }

    // Users who can create/edit notices can upload photos (admin, tech_dept, division_user, project_user)
    if (!canCreateNotice(user) && user.role !== 'project_user') {
      return errorResponse('无权上传照片', 403);
    }

    const formData = await request.formData();
    const files = formData.getAll('files') as File[];
    const prefix = formData.get('prefix') as string || 'notices';

    if (!files || files.length === 0) {
      return errorResponse('请选择要上传的文件');
    }

    if (files.length > 10) {
      return errorResponse('单次最多上传10张照片');
    }

    type StorageType = 'cos' | 'r2' | 'supabase';
    const uploadedUrls: Array<{ fileName: string; url: string; size: number; storage: StorageType }> = [];
    const r2 = (env as Record<string, unknown>).PHOTO_BUCKET as R2Bucket | undefined;

    for (const file of files) {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        continue;
      }

      // Validate file size (max 10MB)
      if (file.size > 10 * 1024 * 1024) {
        continue;
      }

      const ext = file.name.split('.').pop() || 'jpg';
      const timestamp = Date.now();
      const randomId = crypto.randomUUID().slice(0, 8);
      const storagePath = `${prefix}/${timestamp}_${randomId}.${ext}`;

      // === 1st: Try Tencent COS ===
      try {
        const cosResult = await uploadToCos(
          env as Record<string, unknown>,
          file,
          storagePath,
          file.type || 'image/jpeg',
          {
            uploadedBy: user.username,
            originalName: file.name,
          },
        );
        if (cosResult) {
          uploadedUrls.push({
            fileName: file.name,
            url: cosResult.url,
            size: file.size,
            storage: 'cos',
          });
          continue;
        }
      } catch (cosErr) {
        console.error('COS upload failed, falling back:', cosErr);
      }

      // === 2nd: Try R2 ===
      if (r2) {
        try {
          await r2.put(storagePath, file.stream(), {
            httpMetadata: {
              contentType: file.type || 'image/jpeg',
            },
            customMetadata: {
              uploadedBy: user.username,
              originalName: file.name,
            },
          });

          uploadedUrls.push({
            fileName: file.name,
            url: `${R2_PUBLIC_URL}/api/photo/${encodeURIComponent(storagePath)}`,
            size: file.size,
            storage: 'r2',
          });
          continue;
        } catch (r2Err) {
          console.error('R2 upload failed, falling back to Supabase:', r2Err);
        }
      }

      // === 3rd: Fallback: Supabase Storage ===
      try {
        const supabaseUrl = env.SUPABASE_URL?.replace(/\/+$/, '');
        const uploadUrl = `${supabaseUrl}/storage/v1/object/notice-photos/${storagePath}`;

        const uploadResponse = await fetch(uploadUrl, {
          method: 'POST',
          headers: {
            'apikey': env.SUPABASE_SERVICE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
            'Content-Type': file.type || 'image/jpeg',
            'x-upsert': 'false',
          },
          body: file,
        });

        if (uploadResponse.ok) {
          const publicUrl = `${supabaseUrl}/storage/v1/object/public/notice-photos/${storagePath}`;
          uploadedUrls.push({
            fileName: file.name,
            url: publicUrl,
            size: file.size,
            storage: 'supabase',
          });
        } else {
          const errText = await uploadResponse.text();
          console.error('Supabase Storage upload error:', errText);
        }
      } catch (supaErr) {
        console.error('Supabase Storage upload exception:', supaErr);
      }
    }

    if (uploadedUrls.length === 0) {
      return errorResponse('所有文件上传失败，请检查文件格式和大小');
    }

    return jsonResponse({
      success: true,
      data: uploadedUrls,
      message: `成功上传 ${uploadedUrls.length} 张照片`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '上传失败';
    console.error('Upload error:', error);
    return errorResponse(`上传失败：${message}`, 500);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;

    const user = await authenticateRequest(request);
    if (!user) {
      return errorResponse('未登录，请先登录', 401);
    }

    if (!canManageNotices(user) && !canCreateNotice(user)) {
      return errorResponse('无权删除照片', 403);
    }

    const { paths } = await request.json() as { paths: string[] };

    if (!paths || paths.length === 0) {
      return errorResponse('请指定要删除的文件路径');
    }

    let deletedCount = 0;
    const r2 = (env as Record<string, unknown>).PHOTO_BUCKET as R2Bucket | undefined;

    for (const path of paths) {
      // === 1st: Try COS delete ===
      if (isCosUrl(path)) {
        const cosPath = extractCosPath(path);
        if (cosPath) {
          const deleted = await deleteFromCos(env as Record<string, unknown>, cosPath);
          if (deleted) {
            deletedCount++;
            continue;
          }
        }
      }

      // === 2nd: Try R2 delete ===
      if (r2 && path.includes('/api/photo/')) {
        let storagePath = path;
        const match = path.match(/\/api\/photo\/(.+)$/);
        if (match) storagePath = decodeURIComponent(match[1]);

        try {
          await r2.delete(storagePath);
          deletedCount++;
          continue;
        } catch (err) {
          console.error('R2 delete failed:', err);
        }
      }

      // === 3rd: Fallback: Supabase Storage delete ===
      let storagePath = path;
      if (path.includes('/notice-photos/')) {
        const match = path.match(/\/notice-photos\/(.+)$/);
        if (match) storagePath = match[1];
      }

      try {
        const supabaseUrl = env.SUPABASE_URL?.replace(/\/+$/, '');
        const deleteUrl = `${supabaseUrl}/storage/v1/object/notice-photos/${storagePath}`;

        const deleteResponse = await fetch(deleteUrl, {
          method: 'DELETE',
          headers: {
            'apikey': env.SUPABASE_SERVICE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
          },
        });

        if (deleteResponse.ok) {
          deletedCount++;
        }
      } catch (err) {
        console.error('Supabase delete failed:', err);
      }
    }

    return jsonResponse({
      success: true,
      deleted: deletedCount,
      total: paths.length,
      message: `成功删除 ${deletedCount} 个文件`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '删除失败';
    return errorResponse(`删除失败：${message}`, 500);
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
