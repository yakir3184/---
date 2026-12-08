import type { EventRow, EventType, IncidentStatus } from './types';

// קטגוריות חריגים. אותה רשימה גם במסד (incident_category_label) – לשנות בשני המקומות.
export const INCIDENT_CATEGORIES: { key: string; label: string; icon: string }[] = [
  { key: 'concrete', label: 'בטון', icon: '🚚' },
  { key: 'test_failed', label: 'בדיקה נכשלה', icon: '🧪' },
  { key: 'billing', label: 'חיוב לבדוק', icon: '🧾' },
  { key: 'transfer', label: 'העברה בין אתרים', icon: '🔁' },
  { key: 'breakdown', label: 'תקלה / השבתה', icon: '🛠️' },
  { key: 'weather', label: 'מזג אוויר / ביטחון', icon: '🌧️' },
  { key: 'neighbors', label: 'שכנים / עירייה / משטרה', icon: '🏘️' },
  { key: 'safety', label: 'בטיחות', icon: '⛑️' },
  { key: 'damage', label: 'נזק', icon: '💥' },
];

export const categoryLabel = (key: string) => INCIDENT_CATEGORIES.find((c) => c.key === key)?.label || key;
export const categoryIcon = (key: string) => INCIDENT_CATEGORIES.find((c) => c.key === key)?.icon || '⚠️';

export const STATUS_LABELS: Record<IncidentStatus, string> = {
  open: 'פתוח',
  in_progress: 'בטיפול',
  closed: 'סגור',
};
export const STATUS_COLORS: Record<IncidentStatus, 'red' | 'amber' | 'green'> = {
  open: 'red',
  in_progress: 'amber',
  closed: 'green',
};

export const AUTO_REASON_LABELS: Record<string, string> = {
  returned: 'נפתח אוטומטית – דווחה כמות שהוחזרה',
  missing_doc: 'נפתח אוטומטית – אירוע בלי תעודה',
  sample_failed_7: 'נפתח אוטומטית – דגימה נכשלה (7 יום)',
  sample_failed_28: 'נפתח אוטומטית – דגימה נכשלה (28 יום)',
};

export const DELAY_UNITS = ['שעות', 'ימים', 'מ"ק', 'ק"ג', 'יחידות'];

/** קטגוריה מוצעת כשפותחים חריג מתוך אירוע */
export function categoryForEvent(t: EventType | undefined, e?: Pick<EventRow, 'type_key'>): string {
  const k = e?.type_key || t?.key;
  if (k === 'concrete' || k === 'pump') return 'concrete';
  if (k === 'concrete_sample' || k === 'inspection') return 'test_failed';
  if (k === 'mobile_crane' || k === 'earthworks' || k === 'generator' || k === 'drilling') return 'breakdown';
  return 'billing';
}
