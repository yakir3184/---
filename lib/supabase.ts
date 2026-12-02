import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'worklog-auth' },
});

export const BUCKET = 'attachments';

/** מתרגם שגיאות טכניות להודעה בעברית פשוטה */
export function errorText(e: unknown): string {
  const msg = (e as { message?: string })?.message || String(e);
  if (/Invalid login credentials/i.test(msg)) return 'מייל או סיסמה לא נכונים';
  if (/already registered/i.test(msg)) return 'המייל הזה כבר רשום. נסה להתחבר';
  if (/Password should be at least/i.test(msg)) return 'הסיסמה צריכה להיות לפחות 6 תווים';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'אין חיבור לאינטרנט. נסה שוב כשיש קליטה';
  if (/row-level security|permission denied/i.test(msg)) return 'אין לך הרשאה לפעולה הזו';
  if (/suppliers_name_uq|duplicate key/i.test(msg)) return 'כבר קיים פריט בשם הזה';
  return msg;
}
