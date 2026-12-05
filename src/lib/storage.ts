import { useEffect, useState } from 'react';
import { getSupabaseClient, isSupabaseConfigured, supabase } from './supabase';
import { generateId } from './ids';

export const WORKSPACE_BUCKET = 'workspace-assets';
export const STORAGE_REF_PREFIX = `sb-storage://${WORKSPACE_BUCKET}/`;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const dataUrlCache = new Map<string, string>();

export function isStorageAssetRef(value?: string | null): boolean {
  return Boolean(value && value.startsWith(STORAGE_REF_PREFIX));
}

export function parseStorageAssetRef(value?: string | null): string | null {
  if (!value || !value.startsWith(STORAGE_REF_PREFIX)) return null;
  const path = value.slice(STORAGE_REF_PREFIX.length).replace(/^\/+/, '');
  return path || null;
}

export function isSafeRenderableAssetUrl(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://localhost') ||
    trimmed.startsWith(STORAGE_REF_PREFIX) ||
    trimmed.startsWith('/')
  );
}

function extensionForMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): { blob: Blob; mime: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  const mime = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mime }), mime };
}

/**
 * Uploads an image file to the private Supabase Storage bucket (`workspace-assets`)
 * confined to `<uid>/<folder>/<filename>` as enforced by `storage.objects` RLS.
 */
export async function uploadWorkspaceAsset(
  file: File | Blob,
  uid: string,
  folder: 'logos' | 'upi-qr'
): Promise<string> {
  const client = getSupabaseClient();
  const mime = (file.type || 'image/png').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error('Only PNG, JPEG, and WebP images are supported.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be smaller than 2 MB.');
  }

  const ext = extensionForMime(mime);
  const path = `${uid}/${folder}/${generateId(folder === 'logos' ? 'logo' : 'qr')}.${ext}`;
  const { error } = await client.storage.from(WORKSPACE_BUCKET).upload(path, file, {
    contentType: mime,
    upsert: false,
    cacheControl: '3600',
  });

  if (error) {
    throw new Error(error.message || 'Failed to upload image to Supabase Storage.');
  }

  const ref = `${STORAGE_REF_PREFIX}${path}`;
  try {
    const dataUrl = await blobToDataUrl(file);
    dataUrlCache.set(ref, dataUrl);
  } catch {
    // Non-fatal; PDF generator can fetch on demand
  }
  return ref;
}

/**
 * Migrates an existing base64 `data:image/...` string into Supabase Storage
 * when saving settings/profiles or importing Firestore records.
 */
export async function uploadBase64AssetIfNeeded(
  value: string | undefined,
  uid: string,
  folder: 'logos' | 'upi-qr'
): Promise<string> {
  if (!value) return '';
  if (isStorageAssetRef(value) || value.startsWith('https://')) {
    return value;
  }
  if (!value.startsWith('data:image/')) {
    return '';
  }
  const { blob } = dataUrlToBlob(value);
  return uploadWorkspaceAsset(blob, uid, folder);
}

/**
 * Deletes an object from `workspace-assets` if it belongs to the current user path.
 */
export async function deleteWorkspaceAsset(value: string | undefined, uid?: string): Promise<void> {
  const path = parseStorageAssetRef(value);
  if (!path || !supabase) return;
  if (uid && !path.startsWith(`${uid}/`)) return;

  signedUrlCache.delete(path);
  dataUrlCache.delete(`${STORAGE_REF_PREFIX}${path}`);
  await supabase.storage.from(WORKSPACE_BUCKET).remove([path]);
}

/**
 * Resolves a stored value (`sb-storage://...`, `data:image/...`, or `https://...`)
 * into a browser-renderable `<img>` URL, caching signed URLs for 45 minutes.
 */
export async function resolveStorageAssetUrl(value?: string | null): Promise<string> {
  if (!value) return '';
  const path = parseStorageAssetRef(value);
  if (!path) {
    return isSafeRenderableAssetUrl(value) ? value : '';
  }
  if (!isSupabaseConfigured || !supabase) return '';

  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }

  const { data, error } = await supabase.storage.from(WORKSPACE_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) {
    return dataUrlCache.get(value) || '';
  }
  signedUrlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + 45 * 60 * 1000,
  });
  return data.signedUrl;
}

/**
 * Resolves a stored asset (`sb-storage://...`, `https://...`, or `data:image/...`)
 * to a `data:image/...` URL suitable for jsPDF rendering.
 */
export async function resolveAssetToDataUrl(value?: string | null): Promise<string | undefined> {
  if (!value) return undefined;
  if (value.startsWith('data:image/')) return value;

  const cached = dataUrlCache.get(value);
  if (cached) return cached;

  const path = parseStorageAssetRef(value);
  if (path && supabase) {
    const { data, error } = await supabase.storage.from(WORKSPACE_BUCKET).download(path);
    if (!error && data) {
      const encoded = await blobToDataUrl(data);
      dataUrlCache.set(value, encoded);
      return encoded;
    }
    return undefined;
  }

  if (value.startsWith('https://')) {
    try {
      const res = await fetch(value);
      if (!res.ok) return undefined;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) return undefined;
      const encoded = await blobToDataUrl(blob);
      dataUrlCache.set(value, encoded);
      return encoded;
    } catch {
      return undefined;
    }
  }

  return undefined;
}

export function useResolvedAssetUrl(value?: string | null): string {
  const [resolved, setResolved] = useState<string>(() => {
    if (!value) return '';
    const path = parseStorageAssetRef(value);
    if (!path) return isSafeRenderableAssetUrl(value) ? value : '';
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.url;
    return dataUrlCache.get(value) || '';
  });

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setResolved('');
      return;
    }
    const path = parseStorageAssetRef(value);
    if (!path) {
      setResolved(isSafeRenderableAssetUrl(value) ? value : '');
      return;
    }
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      setResolved(cached.url);
    } else {
      setResolved(dataUrlCache.get(value) || '');
    }
    void resolveStorageAssetUrl(value).then((url) => {
      if (!cancelled) setResolved(url || '');
    });
    return () => {
      cancelled = true;
    };
  }, [value]);

  return resolved;
}
