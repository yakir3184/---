// כל התאריכים לפי שעון ישראל. במסד: YYYY-MM-DD. בתצוגה: DD.MM.YY

const TZ = 'Asia/Jerusalem';

export function todayIL(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

export function nowTimeIL(): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y.slice(2)}`;
}

export function fmtTime(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : '';
}

export function fmtDateTime(ts: string): string {
  const d = new Date(ts);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${fmtDate(date)} ${time}`;
}

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export function dayName(iso: string): string {
  return DAYS[new Date(iso + 'T12:00:00Z').getUTCDay()];
}

export function relativeDay(iso: string): string {
  const t = todayIL();
  if (iso === t) return 'היום';
  if (iso === addDays(t, -1)) return 'אתמול';
  return `יום ${dayName(iso)}`;
}

export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

export function hoursBetween(start?: unknown, end?: unknown): number | null {
  if (typeof start !== 'string' || typeof end !== 'string' || !start || !end) return null;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  let mins = eh * 60 + em - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  return Math.round((mins / 60) * 100) / 100;
}

export function hoursSince(ts: string): number {
  return (Date.now() - new Date(ts).getTime()) / 36e5;
}
