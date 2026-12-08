// סיכומים לפי קטגוריה – לכל אתר ולכל טווח תאריכים
import { hoursBetween } from './dates';
import type { DayClosure, EventRow, Incident } from './types';

export interface SummaryTable {
  key: string;
  title: string;
  icon: string;
  columns: string[];
  rows: (string | number)[][];
  total?: (string | number)[];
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
    const rows = toRows(sumBy(samples, (e) => supName(e.supplier_id), [() => 1, (e) => n(e.data.samples)]));
    tables.push({ key: 'samples', title: 'דגימות בטון', icon: '🧪', columns: ['מעבדה', 'פעמים', 'דגימות'], rows, total: totals(rows, 1) });
  }

  const rebar = of('rebar');
  if (rebar.length) {
    const rows = toRows(sumBy(rebar, (e) => supName(e.supplier_id), [
      (e) => n(e.data.ribbed_kg) + n(e.data.mesh_kg) + n(e.data.stirrups_kg) + n(e.data.chairs_kg),
      (e) => n(e.data.ribbed_kg), (e) => n(e.data.mesh_kg), (e) => n(e.data.stirrups_kg), (e) => n(e.data.chairs_kg),
      (e) => n(e.data.returned_kg),
    ]));
    tables.push({ key: 'rebar', title: 'ברזל בק"ג', icon: '🔩', columns: ['ספק', 'סה"כ', 'מצולע', 'רשתות', 'חישוקים', 'כיסאות', 'הוחזר'], rows, total: totals(rows, 1) });
  }

  const supply = of('supply');
  if (supply.length) {
    const rows = toRows(sumBy(supply, (e) => `${supName(e.supplier_id)}|${String(e.data.unit || '—')}`, [(e) => n(e.data.qty), () => 1]), true);
    tables.push({ key: 'supply', title: 'אספקת חומרים', icon: '📦', columns: ['ספק', 'יחידה', 'כמות', 'אספקות'], rows });
  }

  const cont = of('container');
  if (cont.length) {
    const rows = toRows(sumBy(cont, (e) => `${String(e.data.action || '—')}|${supName(e.supplier_id)}`, [(e) => n(e.data.count) || 1]), true);
    tables.push({ key: 'container', title: 'מכולות לפי פעולה', icon: '🗑️', columns: ['פעולה', 'ספק', 'מכולות'], rows, total: totals(rows, 2) });
  }

  const trucks = of('trucks');
  if (trucks.length) {
    const rows = toRows(sumBy(trucks, (e) => `${String(e.data.destination || '—')}|${supName(e.supplier_id)}`, [(e) => n(e.data.count)]), true);
    tables.push({ key: 'trucks', title: 'משאיות עפר / פסולת', icon: '🚛', columns: ['יעד', 'ספק', 'משאיות'], rows, total: totals(rows, 2) });
  }

  const op = of('crane_operator');
  if (op.length) {
    const byName = new Map<string, { days: Set<string>; hours: number }>();
    for (const e of op) {
      const k = String(e.data.operator_name || '—');
      const x = byName.get(k) || { days: new Set<string>(), hours: 0 };
      x.days.add(dayKey(e));
      x.hours += hoursBetween(e.data.start_time, e.data.end_time) || 0;
      byName.set(k, x);
    }
    const rows = [...byName.entries()].map(([k, v]) => [k, v.days.size, r2(v.hours)] as (string | number)[]);
    tables.push({ key: 'crane_operator', title: 'עגורנאי – ימים ושעות', icon: '👷', columns: ['עגורנאי', 'ימים', 'שעות'], rows, total: totals(rows, 1) });
  }

  const crane = of('mobile_crane');
  if (crane.length) {
    const byT = new Map<string, { days: Set<string>; hours: number; count: number }>();
    for (const e of crane) {
      const k = `${String(e.data.tonnage || '—')}|${supName(e.supplier_id)}`;
      const x = byT.get(k) || { days: new Set<string>(), hours: 0, count: 0 };
      x.days.add(dayKey(e));
      x.hours += n(e.data.hours);
      x.count++;
      byT.set(k, x);
    }
    const rows = [...byT.entries()].map(([k, v]) => [...k.split('|'), v.days.size, v.count, r2(v.hours)] as (string | number)[]);
    tables.push({ key: 'mobile_crane', title: 'מנוף נייד – ימים לפי טונז׳', icon: '🏗️', columns: ['טונז׳', 'ספק', 'ימים', 'הזמנות', 'שעות'], rows, total: totals(rows, 2) });
  }

  const earth = of('earthworks');
  if (earth.length) {
    const rows = toRows(sumBy(earth, (e) => `${String(e.data.machine || '—')}|${supName(e.supplier_id)}`,
      [(e) => n(e.data.days), (e) => n(e.data.hours)]), true);
    tables.push({ key: 'earthworks', title: 'כלי עפר', icon: '🚜', columns: ['כלי', 'ספק', 'ימים', 'שעות'], rows, total: totals(rows, 2) });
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
    const rows = toRows(sumBy(man, (e) => `${String(e.data.trade || '—')}|${supName(e.supplier_id)}`, [(e) => n(e.data.workers)]), true);
    tables.push({ key: 'manpower', title: 'כוח אדם (ימי עבודה)', icon: '👥', columns: ['מקצוע', 'קבלן', 'ימי עובד'], rows, total: totals(rows, 2) });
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
