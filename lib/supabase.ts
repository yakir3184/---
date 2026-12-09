import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// "זכור אותי": מי שביקש לא להישאר מחובר – החיבור נמחק כשהאפליקציה נסגרת לגמרי.
// סימן בזיכרון הקבוע ("לא לזכור") + סימן בזיכרון הזמני (נמחק כשסוגרים את האפליקציה).
const AUTH_KEY = 'worklog-auth';
const NO_REMEMBER = 'worklog-no-remember';
const OPEN_NOW = 'worklog-open';
if (typeof window !== 'undefined') {
  try {
    if (localStorage.getItem(NO_REMEMBER) && !sessionStorage.getItem(OPEN_NOW)) {
      localStorage.removeItem(AUTH_KEY);
      localStorage.removeItem(NO_REMEMBER);
    }
  } catch { /* דפדפן בלי גישה לזיכרון – ממשיכים כרגיל */ }
}

/** נקרא אחרי כניסה מוצלחת. remember=false: לנתק כשסוגרים את האפליקציה */
export function setRememberMe(remember: boolean, email: string) {
  try {
    if (remember) {
      localStorage.removeItem(NO_REMEMBER);
      localStorage.setItem(LAST_EMAIL, email);
    } else {
      localStorage.setItem(NO_REMEMBER, '1');
      sessionStorage.setItem(OPEN_NOW, '1');
      localStorage.removeItem(LAST_EMAIL);
    }
  } catch { /* ignore */ }
}

const LAST_EMAIL = 'worklog-last-email';
export function lastEmail(): string {
  try { return localStorage.getItem(LAST_EMAIL) || ''; } catch { return ''; }
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY },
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
