import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export const MAX_REPORT_ATTACHMENTS = 4;
const ATTACHMENTS_DIR_NAME = 'report_attachments';

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;
  let bufferLength = Math.floor((clean.length * 3) / 4);
  if (clean.endsWith('==')) bufferLength -= 2;
  else if (clean.endsWith('=')) bufferLength -= 1;
  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = lookup[clean.charCodeAt(i)];
    const e2 = lookup[clean.charCodeAt(i + 1)];
    const e3 = lookup[clean.charCodeAt(i + 2)];
    const e4 = lookup[clean.charCodeAt(i + 3)];
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (p < bufferLength) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (p < bufferLength) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes;
}

async function compressImageDataUrlOnWeb(srcUrl: string): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return srcUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxEdge = 1080;
        let w = img.naturalWidth || img.width || 800;
        let h = img.naturalHeight || img.height || 1000;
        if (w > maxEdge || h > maxEdge) {
          const scale = maxEdge / Math.max(w, h);
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(srcUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        resolve(srcUrl);
      }
    };
    img.onerror = () => resolve(srcUrl);
    img.src = srcUrl;
  });
}

export async function persistAttachmentImage(input: {
  uri?: string;
  base64?: string;
  mimeType?: string;
}): Promise<string | null> {
  const mime = input.mimeType || 'image/jpeg';

  if (Platform.OS === 'web') {
    const rawDataUrl = input.base64
      ? `data:${mime};base64,${input.base64.replace(/^data:[^;]+;base64,/, '')}`
      : input.uri ?? '';
    if (!rawDataUrl) return null;
    return compressImageDataUrlOnWeb(rawDataUrl);
  }

  try {
    const dir = new Directory(Paths.document, ATTACHMENTS_DIR_NAME);
    if (!dir.exists) {
      dir.create({ idempotent: true });
    }
    if (input.uri && input.uri.includes(ATTACHMENTS_DIR_NAME)) {
      return input.uri;
    }

    const ext = mime.includes('png') ? 'png' : 'jpg';
    const fileName = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const dest = new File(dir, fileName);

    if (input.uri && !input.uri.startsWith('data:')) {
      const src = new File(input.uri);
      if (src.exists) {
        await src.copy(dest);
        return dest.uri;
      }
    }

    if (input.base64) {
      const bytes = base64ToBytes(input.base64);
      if (!dest.exists) {
        dest.create();
      }
      await dest.write(bytes);
      return dest.uri;
    }
  } catch (err) {
    console.warn('[reportAttachments] 保存报告原图失败:', err);
  }

  return null;
}

export function cleanupReportAttachments(uris?: string[] | null): void {
  if (Platform.OS === 'web' || !Array.isArray(uris) || uris.length === 0) return;
  for (const uri of uris) {
    if (!uri || !uri.includes(ATTACHMENTS_DIR_NAME)) continue;
    try {
      const file = new File(uri);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // Ignore already-deleted or inaccessible files
    }
  }
}
