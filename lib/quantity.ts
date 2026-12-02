import { hoursBetween } from './dates';
import type { EventRow, EventType, FieldDef, FieldOption } from './types';

export function optionLabel(o: FieldOption): string {
  return typeof o === 'string' ? o : o.label;
}
export function optionValue(o: FieldOption): string | number {
  return typeof o === 'string' ? o : o.value;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** הכמות העיקרית של האירוע והיחידה שלה */
export function eventQuantity(t: EventType | undefined, e: Pick<EventRow, 'data'>): { qty: number | null; unit: string } {
  if (!t) return { qty: null, unit: '' };
  const unit = (t.qty_unit_field ? String(e.data[t.qty_unit_field] ?? '') : t.qty_unit) || '';
  if (t.qty_from_times) {
    return { qty: hoursBetween(e.data.start_time, e.data.end_time), unit };
  }
  let total: number | null = null;
  for (const f of t.fields) {
    if (!f.quantity) continue;
    const n = num(e.data[f.key]);
    if (n !== null) total = (total ?? 0) + n;
  }
  // כלי עפר: אם דווח רק לפי שעות
  if (total === null && t.key === 'earthworks') {
    const h = num(e.data.hours);
    if (h !== null) return { qty: h, unit: 'שעות' };
  }
  return { qty: total, unit };
}

export function eventReturned(t: EventType | undefined, e: Pick<EventRow, 'data'>): number | null {
  if (!t) return null;
  let total: number | null = null;
  for (const f of t.fields) {
    if (!f.returned) continue;
    const n = num(e.data[f.key]);
    if (n !== null && n !== 0) total = (total ?? 0) + n;
  }
  return total;
}

function displayValue(f: FieldDef, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (f.type === 'select' && f.options) {
    const o = f.options.find((o) => String(optionValue(o)) === String(v));
    if (o) return optionLabel(o);
  }
  return String(v);
}

/** תיאור קצר של האירוע לשורה בדוח: "ב-30 · תקרה · קומה 2" */
export function eventDescription(t: EventType | undefined, e: Pick<EventRow, 'data'>): string {
  if (!t) return '';
  const parts: string[] = [];
  for (const f of t.fields) {
    if (f.quantity || f.returned || f.key === t.qty_unit_field) continue;
    if (f.type === 'time' || f.type === 'number') continue;
    const v = displayValue(f, e.data[f.key]);
    if (!v) continue;
    parts.push(f.type === 'floor' ? `קומה ${v}` : v);
  }
  if (t.qty_from_times && e.data.start_time && e.data.end_time) {
    parts.push(`${e.data.end_time}–${e.data.start_time}`);
  }
  return parts.join(' · ');
}

/** כל השדות שמולאו, לתצוגה מלאה */
export function eventDetails(t: EventType | undefined, e: Pick<EventRow, 'data'>): { label: string; value: string }[] {
  if (!t) return [];
  return t.fields
    .map((f) => ({ label: f.label, value: displayValue(f, e.data[f.key]) }))
    .filter((r) => r.value !== '');
}

export function fmtQty(n: number | null): string {
  if (n === null) return '';
  return Number.isInteger(n) ? n.toLocaleString('he-IL') : n.toLocaleString('he-IL', { maximumFractionDigits: 2 });
}

/** האם חסרה כמות באירוע שאמורה להיות לו כמות */
export function missingQuantity(t: EventType | undefined, e: Pick<EventRow, 'data'>): boolean {
  if (!t) return false;
  const hasQtyField = t.qty_from_times || t.fields.some((f) => f.quantity);
  if (!hasQtyField) return false;
  const { qty } = eventQuantity(t, e);
  return qty === null || qty === 0;
}
