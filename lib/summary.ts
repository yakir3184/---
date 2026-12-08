// סיכומים לפי קטגוריה – לכל אתר ולכל טווח תאריכים
import { dayName, hoursBetween } from './dates';
import type { DayClosure, EventRow, Incident } from './types';

export interface SummaryTable {
  key: string;
  title: string;
  icon: string;
  columns: string[];
  rows: (string | number)[][];
  total?: (string | number)[];
  /** הסבר קצר מתחת לטבלה */
  note?: string;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

function sumBy<T>(list: T[], key: (x: T) => string, vals: ((x: T) => number)[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const x of list) {
    const k = key(x);
    const cur = m.get(k) || vals.map(() => 0);
    vals.forEach((f, i) => { cur[i] += f(x); });
    m.set(k, cur);
  }
  return m;
}

function toRows(m: Map<string, number[]>, splitKey = false): (string | number)[][] {
  return [...m.entries()]
    .sort((a, b) => b[1][0] - a[1][0])
    .map(([k, v]) => [...(splitKey ? k.split('|') : [k]), ...v.map(r2)]);
}

function totals(rows: (string | number)[][], labelCols: number): (string | number)[] {
  if (!rows.length) return [];
  const width = rows[0].length;
  const t: (string | number)[] = ['סה"כ', ...Array(labelCols - 1).fill('')];
  for (let i = labelCols; i < width; i++) t.push(r2(rows.reduce((a, r) => a + n(r[i]), 0)));
  return t;
}

const rowsOf = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[]) : [];

/** מינימום שעות לעגורנאי: שישי 8, שאר הימים 10 (שבת – בלי מינימום) */
export function craneOperatorMinHours(date: string): number {
  const d = dayName(date);
  if (d === 'שישי') return 8;
  if (d === 'שבת') return 0;
  return 10;
}

/** מספר ימים שונים (אתר+תאריך) שבהם היה אירוע */
const dayKey = (e: EventRow) => `${e.site_id}|${e.work_date}`;

export function buildSummary(
  events: EventRow[],
  closures: DayClosure[],
  incidents: Incident[],
  supName: (id: string | null) => string,
): { tables: SummaryTable[]; workDays: number; closedDays: { reason: string; count: number }[]; dayCount: number } {
  const of = (k: string) => events.filter((e) => e.type_key === k);
  const tables: SummaryTable[] = [];

  // בטון לפי ספק וסוג
  const concrete = of('concrete');
  if (concrete.length) {
    const rows = toRows(sumBy(concrete, (e) => `${supName(e.supplier_id)}|${String(e.data.concrete_type || '—')}`,
      [(e) => n(e.data.qty), () => 1, (e) => n(e.data.returned_qty)]), true);
    tables.push({ key: 'concrete', title: 'בטון לפי ספק וסוג', icon: '🚚', columns: ['ספק', 'סוג', 'מ"ק', 'מיקסרים', 'הוחזר מ"ק'], rows, total: totals(rows, 2) });
  }

  const pump = of('pump');
  if (pump.length) {
    const rows = toRows(sumBy(pump, (e) => supName(e.supplier_id),
      [() => 1, (e) => n(e.data.pumped_qty), (e) => hoursBetween(e.data.start_time, e.data.end_time) || 0]));
    tables.push({ key: 'pump', title: 'שאיבות', icon: '🏗️', columns: ['ספק', 'שאיבות', 'מ"ק', 'שעות'], rows, total: totals(rows, 1) });
  }

  const samples = of('concrete_sample');
  if (samples.length) {
    const notTaken = (e: EventRow) => e.data.taken === 'לא נלקחה דגימה';
    const rows = toRows(sumBy(samples, (e) => supName(e.supplier_id),
      [(e) => (notTaken(e) ? 0 : 1), (e) => n(e.data.samples), (e) => (notTaken(e) ? 1 : 0)]));
    tables.push({ key: 'samples', title: 'דגימות בטון', icon: '🧪', columns: ['מעבדה', 'פעמים', 'דגימות', 'לא נלקחה'], rows, total: totals(rows, 1) });
  }

  const rebar = of('rebar');
  if (rebar.length) {
    // משקל לפי תעודה (דיווחים ישנים: סכום ארבעת השדות הקודמים)
    const kg = (e: EventRow) => n(e.data.weight_kg) || n(e.data.ribbed_kg) + n(e.data.mesh_kg) + n(e.data.stirrups_kg) + n(e.data.chairs_kg);
    const rows = toRows(sumBy(rebar, (e) => supName(e.supplier_id), [kg, () => 1, (e) => n(e.data.returned_kg)]));
    tables.push({ key: 'rebar', title: 'ברזל בק"ג', icon: '🔩', columns: ['ספק', 'ק"ג לפי תעודות', 'אספקות', 'הוחזר'], rows, total: totals(rows, 1) });
  }

  const supply = of('supply');
  if (supply.length) {
    const lines = supply.flatMap((e) => (Array.isArray(e.data.items) ? rowsOf(e.data.items) : [{ item: e.data.items, qty: e.data.qty, unit: e.data.unit }]).map((r) => ({ e, r })));
    const rows = toRows(sumBy(lines, ({ e, r }) => `${supName(e.supplier_id)}|${String(r.item || '—')}|${String(r.unit || '—')}`,
      [({ r }) => n(r.qty), () => 1]), true);
    tables.push({ key: 'supply', title: 'אספקת חומרים', icon: '📦', columns: ['ספק', 'פריט', 'יחידה', 'כמות', 'פעמים'], rows });
  }

  const cont = of('container');
  if (cont.length) {
    const rows = toRows(sumBy(cont, (e) => `${String(e.data.action || '—')}|${supName(e.supplier_id)}`, [(e) => n(e.data.count) || 1]), true);
    tables.push({ key: 'container', title: 'מכולות לפי פעולה', icon: '🗑️', columns: ['פעולה', 'ספק', 'מכולות'], rows, total: totals(rows, 2) });
  }

  const trucks = of('trucks');
  if (trucks.length) {
    const rows = toRows(sumBy(trucks, (e) => `${String(e.data.disposal_type || '—')}|${String(e.data.destination || '—')}|${supName(e.supplier_id)}`, [(e) => n(e.data.count)]), true);
    tables.push({ key: 'trucks', title: 'משאיות עפר / פסולת', icon: '🚛', columns: ['סוג פינוי', 'יעד', 'ספק', 'משאיות'], rows, total: totals(rows, 3) });
  }

  const op = of('crane_operator');
  if (op.length) {
    // שעות לחיוב: ראשון–חמישי מינימום 10, שישי מינימום 8. מעבר לזה – שעות נוספות
    const byName = new Map<string, { days: Set<string>; actual: number; billed: number; overtime: number }>();
    const perDay = new Map<string, { name: string; date: string; hours: number }>();
    for (const e of op) {
      const name = String(e.data.operator_name || '—');
      const k = `${name}|${e.work_date}`;
      const x = perDay.get(k) || { name, date: e.work_date, hours: 0 };
      x.hours += hoursBetween(e.data.start_time, e.data.end_time) || 0;
      perDay.set(k, x);
      const y = byName.get(name) || { days: new Set<string>(), actual: 0, billed: 0, overtime: 0 };
      y.days.add(dayKey(e));
      byName.set(name, y);
    }
    for (const d of perDay.values()) {
      const min = craneOperatorMinHours(d.date);
      const y = byName.get(d.name)!;
      y.actual += d.hours;
      y.billed += Math.max(d.hours, min);
      y.overtime += Math.max(0, d.hours - min);
    }
    const rows = [...byName.entries()].map(([k, v]) => [k, v.days.size, r2(v.actual), r2(v.billed), r2(v.overtime)] as (string | number)[]);
    tables.push({
      key: 'crane_operator', title: 'עגורנאי – ימים ושעות לחיוב', icon: '👷',
      columns: ['עגורנאי', 'ימים', 'שעות בפועל', 'שעות לחיוב', 'מתוכן נוספות'], rows, total: totals(rows, 1),
      note: 'ראשון–חמישי: מינימום 10 שעות ליום. שישי: מינימום 8. כל מה שמעבר – שעות נוספות.',
    });
  }

  const crane = of('mobile_crane');
  if (crane.length) {
    // לא סה"כ שעות – כמה פעמים הגיע, וכמה שעות / יום עבודה בכל פעם
    const byT = new Map<string, string[]>();
    for (const e of [...crane].sort((a, b) => a.work_date.localeCompare(b.work_date))) {
      const k = `${supName(e.supplier_id)}|${String(e.data.tonnage || '—')}`;
      const list = byT.get(k) || [];
      const h = hoursBetween(e.data.start_time, e.data.end_time);
      const d = e.work_date.slice(8, 10) + '.' + e.work_date.slice(5, 7);
      list.push(`${d}: ${e.data.mode === 'יום עבודה' ? 'יום עבודה' : h !== null ? `${r2(h)} ש׳` : n(e.data.hours) ? `${n(e.data.hours)} ש׳` : '—'}`);
      byT.set(k, list);
    }
    const rows = [...byT.entries()].map(([k, v]) => [...k.split('|'), v.length, v.join(' · ')] as (string | number)[]);
    tables.push({ key: 'mobile_crane', title: 'מנוף נייד – הגעות', icon: '🏗️', columns: ['ספק', 'טונז׳', 'הגעות', 'פירוט'], rows });
  }

  const earth = of('earthworks');
  if (earth.length) {
    const days: Record<string, number> = { 'יום מלא': 1, 'חצי יום': 0.5 };
    const lines = earth.flatMap((e) => (Array.isArray(e.data.machines) ? rowsOf(e.data.machines) : [e.data]).map((r) => ({ e, r })));
    const rows = toRows(sumBy(lines, ({ e, r }) => `${String(r.machine || '—')}|${supName(e.supplier_id)}`, [
      ({ r }) => days[String(r.duration)] ?? n(r.days),
      ({ r }) => (r.duration === 'לפי שעות' || !r.duration ? n(r.hours) : 0),
    ]), true);
    tables.push({ key: 'earthworks', title: 'כלי צמ"ה', icon: '🚜', columns: ['כלי', 'ספק', 'ימים', 'שעות'], rows, total: totals(rows, 2) });
  }

  const drill = of('drilling');
  if (drill.length) {
    const rows = toRows(sumBy(drill, (e) => supName(e.supplier_id), [(e) => n(e.data.count), (e) => n(e.data.meters)]));
    tables.push({ key: 'drilling', title: 'קידוחים / עוגנים', icon: '⛏️', columns: ['קבלן', 'קידוחים', 'מטרים'], rows, total: totals(rows, 1) });
  }

  const gen = of('generator');
  if (gen.length) {
    const rows = toRows(sumBy(gen, (e) => supName(e.supplier_id), [(e) => n(e.data.liters), () => 1]));
    tables.push({ key: 'generator', title: 'סולר', icon: '⛽', columns: ['ספק', 'ליטר', 'אספקות'], rows, total: totals(rows, 1) });
  }

  const traffic = of('traffic');
  if (traffic.length) {
    const bySup = new Map<string, { days: Set<string>; inspectors: number }>();
    for (const e of traffic) {
      const k = supName(e.supplier_id);
      const x = bySup.get(k) || { days: new Set<string>(), inspectors: 0 };
      x.days.add(dayKey(e));
      x.inspectors += n(e.data.inspectors) || 1;
      bySup.set(k, x);
    }
    const rows = [...bySup.entries()].map(([k, v]) => [k, v.days.size, v.inspectors] as (string | number)[]);
    tables.push({ key: 'traffic', title: 'ימי פקח', icon: '🚦', columns: ['ספק', 'ימים', 'ימי פקח (פקחים × ימים)'], rows, total: totals(rows, 1) });
  }

  const man = of('manpower');
  if (man.length) {
    const lines = man.flatMap((e) => (Array.isArray(e.data.contractors) ? rowsOf(e.data.contractors) : [{ ...e.data, supplier_id: e.supplier_id }]).map((r) => ({ e, r })));
    const rows = toRows(sumBy(lines, ({ r }) => `${supName(typeof r.supplier_id === 'string' ? r.supplier_id : null)}|${String(r.trade || '—')}`,
      [({ r }) => n(r.workers), () => 1]), true);
    tables.push({ key: 'manpower', title: 'קבלני משנה (ימי עובד)', icon: '👥', columns: ['קבלן', 'מקצוע', 'ימי עובד', 'ימי עבודה'], rows, total: totals(rows, 2) });
  }

  const sri = of('srilanka');
  if (sri.length) {
    const byW = new Map<string, { days: Set<string>; hours: number }>();
    for (const e of sri) {
      const k = String(e.data.worker || '—');
      const x = byW.get(k) || { days: new Set<string>(), hours: 0 };
      x.days.add(e.work_date);
      x.hours += hoursBetween(e.data.start_time, e.data.end_time) || 0;
      byW.set(k, x);
    }
    const rows = [...byW.entries()].map(([k, v]) => [k, v.days.size, r2(v.hours)] as (string | number)[]);
    tables.push({ key: 'srilanka', title: 'סרי לנקה – שעות', icon: '🧑‍🔧', columns: ['עובד', 'ימים', 'שעות'], rows, total: totals(rows, 1) });
  }

  if (incidents.length) {
    const label: Record<string, string> = { open: 'פתוח', in_progress: 'בטיפול', closed: 'סגור' };
    const rows = toRows(sumBy(incidents, (i) => label[i.status] || i.status, [() => 1, (i) => n(i.est_cost)]));
    tables.push({ key: 'incidents', title: 'חריגים', icon: '⚠️', columns: ['סטטוס', 'חריגים', 'עלות משוערת ₪'], rows, total: totals(rows, 1) });
  }

  // ימי עבודה: ימים שבהם היה דיווח או שהיום נסגר כרגיל
  const work = new Set<string>([...events.map(dayKey), ...closures.filter((c) => c.kind === 'closed').map((c) => `${c.site_id}|${c.work_date}`)]);
  const siteClosed = closures.filter((c) => c.kind === 'site_closed');
  for (const c of siteClosed) work.delete(`${c.site_id}|${c.work_date}`);
  const reasons: Record<string, string> = { weather: 'מזג אוויר', holiday: 'חג', alarms: 'אזעקות', other: 'אחר' };
  const closedMap = new Map<string, number>();
  for (const c of siteClosed) {
    const k = reasons[c.site_closed_reason || 'other'] || c.site_closed_reason || 'אחר';
    closedMap.set(k, (closedMap.get(k) || 0) + 1);
  }

  return {
    tables,
    workDays: work.size,
    closedDays: [...closedMap.entries()].map(([reason, count]) => ({ reason, count })),
    dayCount: events.length,
  };
}
