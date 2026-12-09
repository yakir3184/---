import { BUCKET, supabase } from './supabase';

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try { return crypto.randomUUID(); } catch { /* http לא מאובטח */ }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * דחיסת תמונה לפני העלאה: צלע ארוכה עד 1800 פיקסל, JPEG באיכות 0.72.
 * תעודת משלוח נשארת קריאה, והקובץ קטן בערך פי 10.
 */
export async function compressImage(file: File, maxSide = 1800, quality = 0.72): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export interface PendingFile {
  id: string;
  file: File;
  kind: 'doc' | 'photo';
  preview: string | null;
}

export function toPending(files: FileList | File[], kind: 'doc' | 'photo'): PendingFile[] {
  return Array.from(files).map((file) => ({
    id: uuid(),
    file,
    kind,
    preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
  }));
}

/** מעלה קובץ ומקשר אותו לאירוע */
export async function uploadAttachment(siteId: string, eventId: string, p: PendingFile): Promise<void> {
  return uploadFile(siteId, { event_id: eventId }, `${siteId}/${eventId}`, p);
}

/** מעלה קובץ ומקשר אותו לחריג */
export async function uploadIncidentFile(siteId: string, incidentId: string, p: PendingFile): Promise<void> {
  return uploadFile(siteId, { incident_id: incidentId }, `${siteId}/inc-${incidentId}`, p);
}

async function uploadFile(siteId: string, owner: { event_id: string } | { incident_id: string }, folder: string, p: PendingFile): Promise<void> {
  const isPdf = p.file.type === 'application/pdf';
  const body = isPdf ? p.file : await compressImage(p.file);
  const ext = isPdf ? 'pdf' : body.type === 'image/jpeg' ? 'jpg' : (p.file.name.split('.').pop() || 'bin');
  const path = `${folder}/${p.id}.${ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, body, {
    contentType: isPdf ? 'application/pdf' : body.type || p.file.type,
    upsert: true,
  });
  if (up.error) throw up.error;
  const { error } = await supabase.from('attachments').upsert({
    id: p.id,
    ...owner,
    site_id: siteId,
    kind: p.kind,
    storage_path: path,
    mime: isPdf ? 'application/pdf' : body.type,
    size_bytes: body.size,
  });
  if (error) throw error;
}

export async function signedUrls(paths: string[], seconds = 3600): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, seconds);
  const out: Record<string, string> = {};
  for (const d of data || []) if (d.signedUrl && d.path) out[d.path] = d.signedUrl;
  return out;
}

// ---------- תמונות הדמיה של אתרים ----------
const SITE_BUCKET = 'site-images';

/** מעלה תמונת הדמיה לאתר (דחוסה) ומחזיר את הנתיב לשמירה ב-sites.image_path */
export async function uploadSiteImage(siteId: string, file: File): Promise<string> {
  const blob = await compressImage(file, 900, 0.8);
  const path = `${siteId}/${uuid()}.jpg`;
  const { error } = await supabase.storage.from(SITE_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg' });
  if (error) throw error;
  return path;
}

export async function removeSiteImage(path: string): Promise<void> {
  await supabase.storage.from(SITE_BUCKET).remove([path]);
}

const siteUrlCache: Record<string, string> = {};
/** כתובות לתצוגה לתמונות האתרים (נשמרות בזיכרון כדי שלא ייטענו מחדש בכל מעבר מסך) */
export async function siteImageUrls(paths: string[]): Promise<Record<string, string>> {
  const need = paths.filter((p) => p && !siteUrlCache[p]);
  if (need.length) {
    const { data } = await supabase.storage.from(SITE_BUCKET).createSignedUrls(need, 60 * 60 * 24);
    for (const d of data || []) if (d.signedUrl && d.path) siteUrlCache[d.path] = d.signedUrl;
  }
  return Object.fromEntries(paths.filter((p) => siteUrlCache[p]).map((p) => [p, siteUrlCache[p]]));
}
