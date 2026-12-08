// תרגום יומן השינויים לשפה פשוטה

export interface AuditRow {
  id: number;
  table_name: string;
  row_id: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_by: string | null;
  changed_at: string;
}

export const TABLE_LABELS: Record<string, string> = {
  events: 'דיווח',
  incidents: 'חריג',
  sample_results: 'תוצאת דגימה',
  attachments: 'קובץ',
  day_closures: 'סגירת יום',
  suppliers: 'ספק',
  sites: 'אתר',
  profiles: 'משתמש',
  site_access: 'גישה לאתר',
  report_access: 'הרשאת דוחות',
  event_types: 'סוג דיווח',
  app_settings: 'הגדרות',
};

const FIELD_LABELS: Record<string, string> = {
  work_date: 'תאריך', event_time: 'שעה', type_key: 'סוג', supplier_id: 'ספק', data: 'פרטים', notes: 'הערות',
  doc_number: 'מספר תעודה', doc_signed_by: 'מי חתם', doc_status: 'מצב תעודה', has_doc: 'יש תעודה',
  deleted_at: 'נמחק', amendment_reason: 'סיבת תיקון', site_id: 'אתר',
  category: 'קטגוריה', description: 'מה קרה', party: 'גורם', delay_qty: 'כמות/עיכוב', delay_unit: 'יחידה',
  est_cost: 'עלות משוערת', assignee: 'מי מטפל', status: 'סטטוס', resolution: 'מה סוכם',
  result: 'תוצאה', strength: 'חוזק', age_days: 'גיל דגימה',
  name: 'שם', role: 'תפקיד', full_name: 'שם', phone: 'טלפון', categories: 'קטגוריות', default_unit: 'יחידה',
  active: 'פעיל', merged_into: 'אוחד לתוך', valid_until: 'עד תאריך', valid_from: 'מתאריך', can_export: 'יצוא',
  floors: 'קומות', elements: 'אלמנטים', address: 'כתובת', plan_tomorrow: 'תכנון למחר', kind: 'סוג',
  site_closed_reason: 'סיבת סגירה', value: 'ערך', label: 'שם', fields: 'שדות',
};

// שדות טכניים שלא מעניינים בהשוואה
const SKIP = new Set(['updated_at', 'created_at', 'is_amended', 'closed_at', 'closed_by', 'approved_at', 'approved_by',
  'entered_at', 'entered_by', 'reported_by', 'id', 'size_bytes', 'storage_path', 'mime', 'uploaded_by']);

export function fieldLabel(k: string): string {
  return FIELD_LABELS[k] || k;
}

export function showValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'כן' : 'לא';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${fieldLabel(k)}: ${showValue(x)}`).join(' · ');
  }
  return String(v);
}

export interface Change { field: string; before: string; after: string }

/** מה השתנה בין הגרסה הקודמת לחדשה */
export function diff(row: AuditRow, names?: (field: string, v: unknown) => string | undefined): Change[] {
  const o = row.old_data || {};
  const n = row.new_data || {};
  const keys = new Set([...Object.keys(o), ...Object.keys(n)]);
  const out: Change[] = [];
  const val = (k: string, v: unknown) => names?.(k, v) ?? showValue(v);
  for (const k of keys) {
    if (SKIP.has(k)) continue;
    if (k === 'data' && typeof o[k] === 'object' && typeof n[k] === 'object') {
      const od = (o[k] || {}) as Record<string, unknown>;
      const nd = (n[k] || {}) as Record<string, unknown>;
      for (const dk of new Set([...Object.keys(od), ...Object.keys(nd)])) {
        if (JSON.stringify(od[dk]) !== JSON.stringify(nd[dk])) out.push({ field: dk, before: showValue(od[dk]), after: showValue(nd[dk]) });
      }
      continue;
    }
    if (JSON.stringify(o[k]) !== JSON.stringify(n[k])) {
      if (row.action === 'INSERT' && (n[k] === null || n[k] === '' || (Array.isArray(n[k]) && !(n[k] as unknown[]).length))) continue;
      out.push({ field: fieldLabel(k), before: val(k, o[k]), after: val(k, n[k]) });
    }
  }
  return out;
}

export function actionLabel(row: AuditRow): string {
  if (row.action === 'INSERT') return 'נוצר';
  if (row.action === 'DELETE') return 'נמחק';
  if (row.table_name === 'events' && row.new_data?.deleted_at && !row.old_data?.deleted_at) return 'נמחק';
  if (row.table_name === 'events' && row.new_data?.is_amended && row.new_data?.amendment_reason !== row.old_data?.amendment_reason) return 'תוקן';
  return 'שונה';
}

/** קישור לרשומה עצמה, אם יש לה מסך */
export function rowLink(row: AuditRow): string | null {
  const d = (row.new_data || row.old_data || {}) as Record<string, unknown>;
  if (row.table_name === 'events') return `/event/?id=${row.row_id}`;
  if (row.table_name === 'incidents') return `/incident/?id=${row.row_id}`;
  if (row.table_name === 'sample_results' && d.event_id) return `/event/?id=${d.event_id}`;
  if (row.table_name === 'attachments' && d.event_id) return `/event/?id=${d.event_id}`;
  if (row.table_name === 'attachments' && d.incident_id) return `/incident/?id=${d.incident_id}`;
  if (row.table_name === 'day_closures' && d.site_id) return `/close-day/?site=${d.site_id}&date=${d.work_date}`;
  return null;
}
