import { useEffect, useState } from 'react';

const MAX_RAW_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_STORED_DATA_URL_CHARS = 185_000;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const dataUrlCache = new Map<string, string>();

export function isSafeRenderableAssetUrl(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://localhost') ||
    trimmed.startsWith('/')
  );
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode image file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    img.src = src;
  });
}

/**
 * Encodes and downscales an image Blob/File in-browser into a compact `data:image/...`
 * URL strictly within `maxChars` (under Firestore's 200 KB field cap).
 */
export async function compressImageBlobToDataUrl(
  blob: Blob,
  maxChars = MAX_STORED_DATA_URL_CHARS,
  initialMaxDim = 640
): Promise<string> {
  const mime = (blob.type || 'image/png').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error('Only PNG, JPEG, and WebP images are supported.');
  }
  if (blob.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error('Image must be smaller than 5 MB.');
  }

  const rawDataUrl = await blobToDataUrl(blob);
  if (rawDataUrl.length <= maxChars) {
    return rawDataUrl;
  }

  if (typeof document === 'undefined') {
    throw new Error('Image is too large for storage. Please choose a smaller image.');
  }

  const img = await loadHtmlImage(rawDataUrl);
  const srcW = img.naturalWidth || img.width || initialMaxDim;
  const srcH = img.naturalHeight || img.height || initialMaxDim;

  const dimensions = [initialMaxDim, 480, 360, 260, 180];
  for (const maxDim of dimensions) {
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    if (mime === 'image/png') {
      const pngCandidate = canvas.toDataURL('image/png');
      if (pngCandidate.length <= maxChars) return pngCandidate;
    }

    for (const format of ['image/webp', 'image/jpeg'] as const) {
      let sourceCanvas = canvas;
      if (format === 'image/jpeg') {
        const opaqueCanvas = document.createElement('canvas');
        opaqueCanvas.width = width;
        opaqueCanvas.height = height;
        const opaqueCtx = opaqueCanvas.getContext('2d');
        if (opaqueCtx) {
          opaqueCtx.fillStyle = '#FFFFFF';
          opaqueCtx.fillRect(0, 0, width, height);
          opaqueCtx.drawImage(canvas, 0, 0);
          sourceCanvas = opaqueCanvas;
        }
      }
      for (const quality of [0.85, 0.72, 0.58, 0.45]) {
        const candidate = sourceCanvas.toDataURL(format, quality);
        if (candidate.length <= maxChars) {
          return candidate;
        }
      }
    }
  }

  throw new Error('Image is still too large after compression. Please choose a simpler or smaller image.');
}

/**
 * Validates and compresses a workspace image (`logos` or `upi-qr`) to a compact
 * Firestore-safe `data:image/...` string.
 */
export async function uploadWorkspaceAsset(
  file: File | Blob,
  _uid: string,
  folder: 'logos' | 'upi-qr'
): Promise<string> {
  const maxDim = folder === 'upi-qr' ? 480 : 640;
  return compressImageBlobToDataUrl(file, MAX_STORED_DATA_URL_CHARS, maxDim);
}

/**
 * Normalizes an incoming asset URL so `data:image/*` values stay within Firestore size bounds
 * and legacy dead storage references are stripped cleanly.
 */
export async function normalizeAssetDataUrlIfNeeded(
  value: string | undefined,
  folder: 'logos' | 'upi-qr' = 'logos'
): Promise<string> {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://localhost') || trimmed.startsWith('/')) {
    return trimmed.slice(0, 1000);
  }

  if (!trimmed.startsWith('data:image/')) {
    return '';
  }

  if (trimmed.length <= MAX_STORED_DATA_URL_CHARS) {
    return trimmed;
  }

  try {
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return '';
    const mime = match[1].toLowerCase();
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return await compressImageBlobToDataUrl(
      blob,
      MAX_STORED_DATA_URL_CHARS,
      folder === 'upi-qr' ? 480 : 640
    );
  } catch {
    return '';
  }
}

export async function deleteWorkspaceAsset(_value: string | undefined, _uid?: string): Promise<void> {
  // Assets are stored directly inside owner-scoped Firestore documents; nothing external to purge.
}

async function webpDataUrlToPng(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/webp')) {
    return dataUrl;
  }
  const cached = dataUrlCache.get(`png:${dataUrl}`);
  if (cached) return cached;
  try {
    const img = await loadHtmlImage(dataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, width, height);
    const png = canvas.toDataURL('image/png');
    if (png.startsWith('data:image/png')) {
      dataUrlCache.set(`png:${dataUrl}`, png);
      return png;
    }
  } catch {
    // Fall back to original data URL if canvas conversion fails
  }
  return dataUrl;
}

/**
 * Resolves a stored asset (`data:image/...`, `https://...`, or `/...`)
 * to a `data:image/...` URL suitable for jsPDF rendering.
 */
export async function resolveAssetToDataUrl(value?: string | null): Promise<string | undefined> {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith('data:image/')) {
    return trimmed.startsWith('data:image/webp') ? webpDataUrlToPng(trimmed) : trimmed;
  }

  const cached = dataUrlCache.get(trimmed);
  if (cached) return cached;

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://localhost') || trimmed.startsWith('/')) {
    try {
      const res = await fetch(trimmed);
      if (!res.ok) return undefined;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) return undefined;
      let encoded = await blobToDataUrl(blob);
      if (encoded.startsWith('data:image/webp')) {
        encoded = await webpDataUrlToPng(encoded);
      }
      dataUrlCache.set(trimmed, encoded);
      return encoded;
    } catch {
      return undefined;
    }
  }

  return undefined;
}

export function useResolvedAssetUrl(value?: string | null): string {
  const [resolved, setResolved] = useState<string>(() =>
    isSafeRenderableAssetUrl(value) ? (value ?? '').trim() : ''
  );

  useEffect(() => {
    setResolved(isSafeRenderableAssetUrl(value) ? (value ?? '').trim() : '');
  }, [value]);

  return resolved;
}
