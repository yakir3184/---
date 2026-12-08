// עיבוד נתוני טופס לפי הגדרת השדות: ברירות מחדל, בדיקת חובה, ניקוי וכללי שעות
import { hasValue, isVisible } from './quantity';
import type { FieldDef } from './types';

type Rec = Record<string, unknown>;

/** ערכי ברירת מחדל לרשומה (אירוע או שורה בקבוצה) */
export function fieldDefaults(fields: FieldDef[], extra?: { supplierUnit?: string | null }): Rec {
  const d: Rec = {};
  for (const f of fields) {
    if (f.default !== undefined) d[f.key] = f.default;
    if (f.default_from === 'supplier_unit' && extra?.supplierUnit) d[f.key] = extra.supplierUnit;
  }
  return d;
}

/** מחזיר את שם השדה החסר הראשון, או null אם הכל מולא */
export function missingRequired(fields: FieldDef[], rec: Rec, prefix = ''): string | null {
  for (const f of fields) {
    if (!isVisible(f, rec)) continue;
    const v = rec[f.key];
    if (f.type === 'group') {
      const rows = Array.isArray(v) ? (v as Rec[]) : [];
      if (f.required && !rows.length) return `${prefix}${f.label}`;
      for (let i = 0; i < rows.length; i++) {
        const m = missingRequired(f.fields || [], rows[i], `${f.row_label || 'שורה'} ${i + 1}: `);
        if (m) return m;
      }
      continue;
    }
    if (f.type === 'supplier' && v && typeof v === 'object' && 'newName' in (v as object)) {
      if (!String((v as { newName: string }).newName).trim()) return `${prefix}${f.label}`;
      continue;
    }
    if (f.required && !hasValue(v)) return `${prefix}${f.label}`;
  }
  return null;
}

function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
function fromMinutes(x: number): string {
  const h = Math.floor(x / 60) % 24;
  const m = x % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** כללי שעה: לא לפני min, ועיגול למעלה ל-round_up דקות */
export function applyTimeRules(f: FieldDef, t: string): string {
  if (!/^\d{1,2}:\d{2}/.test(t)) return t;
  let x = toMinutes(t.slice(0, 5));
  if (f.min) x = Math.max(x, toMinutes(f.min));
  if (f.round_up) x = Math.ceil(x / f.round_up) * f.round_up;
  return fromMinutes(x);
}

/** ניקוי לשמירה: רק שדות מוצגים, מספרים כמספרים, כללי שעות. שעה שעוגלה – הערך המקורי נשמר ב-<key>_actual */
export function cleanRecord(fields: FieldDef[], rec: Rec): Rec {
  const out: Rec = {};
  for (const f of fields) {
    const v = rec[f.key];
    if (!hasValue(v) || !isVisible(f, rec)) continue;
    if (f.type === 'group') {
      out[f.key] = (v as Rec[]).map((r) => cleanRecord(f.fields || [], r));
    } else if (f.type === 'number') {
      out[f.key] = Number(v);
    } else if (f.type === 'time' && typeof v === 'string' && (f.min || f.round_up)) {
      const adjusted = applyTimeRules(f, v);
      out[f.key] = adjusted;
      const prevActual = rec[`${f.key}_actual`];
      if (adjusted !== v.slice(0, 5)) out[`${f.key}_actual`] = v.slice(0, 5);
      // עריכה של דיווח קיים: השעה כבר מעוגלת – שומרים את השעה המקורית שהוזנה
      else if (typeof prevActual === 'string' && applyTimeRules(f, prevActual) === adjusted) out[`${f.key}_actual`] = prevActual;
    } else {
      out[f.key] = v;
    }
  }
  return out;
}
