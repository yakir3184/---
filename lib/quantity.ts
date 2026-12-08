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

type Rec = Record<string, unknown>;
type SupName = (id: string) => string | undefined;

/** האם יש ערך בשדה (רשימה ריקה = אין) */
export function hasValue(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** האם השדה מוצג, לפי show_if */
export function isVisible(f: FieldDef, rec: Rec): boolean {
  if (!f.show_if) return true;
  if (typeof f.show_if === 'string') {
    const v = rec[f.show_if];
    return hasValue(v) && Number(v) !== 0;
  }
  const v = rec[f.show_if.field];
  const list = Array.isArray(v) ? v : [v];
  return list.some((x) => (f.show_if as { in: unknown[] }).in.some((y) => String(y) === String(x)));
}

/** הקבוצה שכל שורה בה היא שורה נפרדת בדוחות (פריטים / קבלנים / כלים) */
export function linesGroup(t: EventType | undefined): FieldDef | undefined {
  return t?.fields.find((f) => f.type === 'group' && f.lines);
}

function rows(v: unknown): Rec[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Rec[]) : [];
}

/**
 * השורות של קבוצה באירוע. דיווח ישן (מלפני שהיו כמה שורות בדיווח) נשמר בשדות ישירות על האירוע –
 * הופכים אותו לשורה אחת בצורה החדשה, כדי שיופיע בדוחות ובאקסל.
 */
export function groupRows(g: FieldDef, e: Pick<EventRow, 'data'> & { supplier_id?: string | null }): Rec[] {
  const v = e.data[g.key];
  if (Array.isArray(v)) return rows(v);
  const old: Rec = { ...e.data };
  delete old[g.key];
  const keys = Object.keys(old);
  if (!keys.length) return [];
  const row: Rec = { ...old };
  // אספקה ישנה: "items" היה טקסט חופשי -> "item"
  if (typeof v === 'string' && v) {
    const textField = (g.fields || []).find((f) => f.type === 'text');
    if (textField && !hasValue(row[textField.key])) row[textField.key] = v;
  }
  // ספק ברמת האירוע -> ספק של השורה
  const supField = (g.fields || []).find((f) => f.type === 'supplier');
  if (supField && !hasValue(row[supField.key]) && e.supplier_id) row[supField.key] = e.supplier_id;
  // כלי עפר ישן: days = 1 / 0.5, או hours
  for (const f of g.fields || []) {
    if (!f.qty_map || hasValue(row[f.key])) continue;
    const days = num(old.days);
    const label = days !== null ? Object.keys(f.qty_map).find((k) => f.qty_map![k] === days) : undefined;
    if (label) row[f.key] = label;
    else if (f.qty_alt_field && hasValue(row[f.qty_alt_field])) {
      row[f.key] = (f.options || []).map(optionLabel).find((o) => f.qty_map![o] === undefined) ?? '';
    }
  }
  return [row];
}

/** כמות ויחידה של רשומה אחת (האירוע כולו, או שורה בקבוצה) */
function recordQty(fields: FieldDef[], rec: Rec, defaultUnit: string): { qty: number | null; unit: string } {
  let total: number | null = null;
  let unit = defaultUnit;
  for (const f of fields) {
    if (f.unit_of_row && hasValue(rec[f.key])) unit = String(rec[f.key]);
  }
  for (const f of fields) {
    if (!f.quantity || !isVisible(f, rec)) continue;
    const v = rec[f.key];
    if (f.qty_map) {
      if (hasValue(v) && f.qty_map[String(v)] !== undefined) {
        total = (total ?? 0) + f.qty_map[String(v)];
      } else if (f.qty_alt_field) {
        const alt = num(rec[f.qty_alt_field]);
        if (alt !== null) { total = (total ?? 0) + alt; unit = f.qty_alt_unit || unit; }
      }
      continue;
    }
    const n = num(v);
    if (n !== null) total = (total ?? 0) + n;
  }
  return { qty: total, unit };
}

export interface Line {
  supplier_id: string | null;
  desc: string;
  qty: number | null;
  unit: string;
  returned: number | null;
}

/** שורות לדוחות: שורה לכל פריט / קבלן / כלי, או שורה אחת לאירוע */
export function eventLines(t: EventType | undefined, e: Pick<EventRow, 'data' | 'supplier_id'>, supName?: SupName): Line[] {
  if (!t) return [];
  const g = linesGroup(t);
  if (g) {
    return groupRows(g, e).map((r) => {
      const { qty, unit } = recordQty(g.fields || [], r, t.qty_unit || '');
      const sup = typeof r.supplier_id === 'string' ? r.supplier_id : e.supplier_id;
      return { supplier_id: sup, desc: describeRecord(g.fields || [], r, supName, { withSupplier: false, withQty: false }), qty, unit, returned: null };
    });
  }
  const { qty, unit } = eventQuantity(t, e);
  return [{ supplier_id: e.supplier_id, desc: eventDescription(t, e, supName), qty, unit, returned: eventReturned(t, e) }];
}

/** הכמות העיקרית של האירוע והיחידה שלה */
export function eventQuantity(t: EventType | undefined, e: Pick<EventRow, 'data'>): { qty: number | null; unit: string } {
  if (!t) return { qty: null, unit: '' };
  if (t.qty_from_times) {
    if (e.data.mode === 'יום עבודה') return { qty: 1, unit: 'יום עבודה' };
    return { qty: hoursBetween(e.data.start_time, e.data.end_time), unit: t.qty_unit || 'שעות' };
  }
  const g = linesGroup(t);
  if (g) {
    const parts = groupRows(g, e).map((r) => recordQty(g.fields || [], r, t.qty_unit || ''));
    const units = new Set(parts.filter((p) => p.qty !== null).map((p) => p.unit));
    if (units.size !== 1) return { qty: null, unit: '' };
    return { qty: parts.reduce((a, p) => a + (p.qty || 0), 0), unit: [...units][0] };
  }
  const unit = (t.qty_unit_field ? String(e.data[t.qty_unit_field] ?? '') : t.qty_unit) || '';
  return recordQty(t.fields, e.data, unit);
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

export function displayValue(f: FieldDef, v: unknown, supName?: SupName): string {
  if (!hasValue(v)) return '';
  if (Array.isArray(v)) {
    if (f.type === 'group') return `${v.length} ${f.row_label || 'שורות'}`;
    return v.map((x) => displayValue({ ...f, multi: false }, x, supName)).filter(Boolean).join(', ');
  }
  if (f.type === 'supplier') {
    if (typeof v === 'string') return supName?.(v) || '';
    if (typeof v === 'object' && v && 'newName' in v) return String((v as { newName: string }).newName);
  }
  if (f.type === 'select' && f.options) {
    const o = f.options.find((o) => String(optionValue(o)) === String(v));
    if (o) return optionLabel(o);
  }
  return String(v);
}

/** תיאור קצר של רשומה: "ב-30 · תקרה, עמודים · קומה 2" */
function describeRecord(fields: FieldDef[], rec: Rec, supName: SupName | undefined, opts: { withSupplier: boolean; withQty: boolean }): string {
  const parts: string[] = [];
  for (const f of fields) {
    if (!isVisible(f, rec)) continue;
    if (f.type === 'supplier') {
      if (opts.withSupplier) { const v = displayValue(f, rec[f.key], supName); if (v) parts.push(v); }
      continue;
    }
    if (f.returned || f.unit_of_row || f.type === 'time' || f.type === 'date' || f.type === 'group') continue;
    if (f.qty_map) {
      const v = rec[f.key];
      if (hasValue(v) && f.qty_map[String(v)] !== undefined) parts.push(String(v));
      else if (f.qty_alt_field && hasValue(rec[f.qty_alt_field])) parts.push(`${rec[f.qty_alt_field]} ${f.qty_alt_unit || ''}`.trim());
      continue;
    }
    if (f.type === 'number') {
      if (f.quantity && opts.withQty && hasValue(rec[f.key])) parts.push(`${fmtQty(num(rec[f.key]))} ${f.unit || f.label}`);
      continue;
    }
    const v = displayValue(f, rec[f.key], supName);
    if (v) parts.push(f.type === 'floor' && !f.multi ? `קומה ${v}` : v);
  }
  if (opts.withQty && fields.some((f) => f.unit_of_row)) {
    const q = recordQty(fields, rec, '');
    // הכמות כבר נוספה כמספר בלבד – מחליפים אותה בכמות + יחידה
    const qf = fields.find((f) => f.quantity && f.type === 'number');
    if (qf && q.qty !== null) {
      const i = parts.indexOf(`${fmtQty(q.qty)} ${qf.unit || qf.label}`);
      if (i >= 0) parts[i] = `${fmtQty(q.qty)} ${q.unit}`;
    }
  }
  return parts.join(' · ');
}

/** תיאור קצר של האירוע לשורה בדוח */
export function eventDescription(t: EventType | undefined, e: Pick<EventRow, 'data'>, supName?: SupName): string {
  if (!t) return '';
  const g = linesGroup(t);
  if (g) {
    return groupRows(g, e).map((r) => describeRecord(g.fields || [], r, supName, { withSupplier: true, withQty: true })).join(' | ');
  }
  const parts = [describeRecord(t.fields, e.data, supName, { withSupplier: true, withQty: false })].filter(Boolean);
  if (t.qty_from_times && e.data.mode !== 'יום עבודה' && e.data.start_time && e.data.end_time) {
    parts.push(`${e.data.start_time}–${e.data.end_time}`);
  }
  return parts.join(' · ');
}

/** כל השדות שמולאו, לתצוגה מלאה */
export function eventDetails(t: EventType | undefined, e: Pick<EventRow, 'data'>, supName?: SupName): { label: string; value: string }[] {
  if (!t) return [];
  const out: { label: string; value: string }[] = [];
  for (const f of t.fields) {
    if (!isVisible(f, e.data)) continue;
    if (f.type === 'group') {
      groupRows(f, e).forEach((r, i) => {
        const v = (f.fields || []).filter((sf) => isVisible(sf, r))
          .map((sf) => displayValue(sf, r[sf.key], supName)).filter(Boolean).join(' · ');
        if (v) out.push({ label: `${f.row_label || 'שורה'} ${i + 1}`, value: v });
      });
      continue;
    }
    const value = displayValue(f, e.data[f.key], supName);
    if (value) out.push({ label: f.label, value });
    const actual = e.data[`${f.key}_actual`];
    if (f.type === 'time' && typeof actual === 'string' && actual !== e.data[f.key]) {
      out.push({ label: `${f.label} (בפועל)`, value: actual });
    }
  }
  return out;
}

export function fmtQty(n: number | null): string {
  if (n === null) return '';
  return Number.isInteger(n) ? n.toLocaleString('he-IL') : n.toLocaleString('he-IL', { maximumFractionDigits: 2 });
}

/** האם חסרה כמות באירוע שאמורה להיות לו כמות */
export function missingQuantity(t: EventType | undefined, e: Pick<EventRow, 'data' | 'supplier_id'>): boolean {
  if (!t) return false;
  if (t.qty_from_times) {
    const { qty } = eventQuantity(t, e);
    return qty === null || qty === 0;
  }
  const g = linesGroup(t);
  if (g) {
    if (!g.fields?.some((f) => f.quantity)) return false;
    const lines = eventLines(t, e);
    return lines.length === 0 || lines.some((l) => l.qty === null || l.qty === 0);
  }
  if (!t.fields.some((f) => f.quantity && isVisible(f, e.data))) return false;
  const { qty } = eventQuantity(t, e);
  return qty === null || qty === 0;
}
