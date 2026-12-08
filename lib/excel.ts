import type { EventRow, EventType, Site, Supplier } from './types';
import { DOC_STATUS_LABELS } from './types';
import { dayName, fmtDate, fmtTime } from './dates';
import { eventLines } from './quantity';

export interface ReportRow {
  e: EventRow;
  site: string;
  supplier: string;
  type: string;
  desc: string;
  qty: number | null;
  unit: string;
  returned: number | null;
}

/** שורה לכל פריט / קבלן / כלי (או שורה אחת לאירוע). supplierFilter – רק שורות של ספק מסוים */
export function buildRows(events: EventRow[], typeMap: Record<string, EventType>, sites: Site[], suppliers: Supplier[], supplierFilter?: string): ReportRow[] {
  const siteName = Object.fromEntries(sites.map((s) => [s.id, s.name]));
  const supName = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));
  const out: ReportRow[] = [];
  for (const e of events) {
    const t = typeMap[e.type_key];
    for (const l of eventLines(t, e, (id) => supName[id])) {
      if (supplierFilter && l.supplier_id !== supplierFilter) continue;
      out.push({
        e,
        site: siteName[e.site_id] || '',
        supplier: l.supplier_id ? supName[l.supplier_id] || '(ספק לא ידוע)' : 'ללא ספק',
        type: t?.label || e.type_key,
        desc: l.desc,
        qty: l.qty,
        unit: l.unit,
        returned: l.returned,
      });
    }
  }
  return out;
}

/** סכומים לפי יחידה: {'מ"ק': 120, 'ק"ג': 3400} */
export function totalsByUnit(rows: ReportRow[]): Record<string, { qty: number; returned: number }> {
  const t: Record<string, { qty: number; returned: number }> = {};
  for (const r of rows) {
    if (r.qty === null) continue;
    const x = (t[r.unit || '-'] ||= { qty: 0, returned: 0 });
    x.qty += r.qty;
    x.returned += r.returned || 0;
  }
  return t;
}

export function groupBy<T>(list: T[], key: (x: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const x of list) (out[key(x)] ||= []).push(x);
  return out;
}

function sheetName(name: string, used: Set<string>): string {
  let n = name.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 28) || 'גיליון';
  let i = 2;
  const base = n;
  while (used.has(n)) n = `${base.slice(0, 25)} ${i++}`;
  used.add(n);
  return n;
}

/** דוח חודשי לבדיקת חשבונות: גיליון סיכום + גיליון לכל ספק */
export async function exportMonthlyBySupplier(rows: ReportRow[], title: string, origin: string): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'יומן עבודה';
  const used = new Set<string>();
  const headerStyle = (row: import('exceljs').Row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E4E8C' } };
    row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    row.height = 22;
  };

  const bySupplier = groupBy(rows, (r) => r.supplier);
  const supplierNames = Object.keys(bySupplier).sort((a, b) => a.localeCompare(b, 'he'));

  // ---- סיכום ----
  const sum = wb.addWorksheet(sheetName('סיכום', used), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }] });
  sum.addRow([title]).font = { bold: true, size: 14 };
  sum.addRow([`הופק: ${new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}`]);
  headerStyle(sum.addRow(['ספק', 'אתר', 'מספר אירועים', 'כמות', 'יחידה', 'הוחזר', 'תעודות חסרות']));
  for (const name of supplierNames) {
    const bySite = groupBy(bySupplier[name], (r) => r.site);
    for (const [site, list] of Object.entries(bySite)) {
      const tot = totalsByUnit(list);
      const missing = list.filter((r) => r.e.doc_required && !r.e.has_doc).length;
      const units = Object.entries(tot);
      if (!units.length) sum.addRow([name, site, list.length, null, '', null, missing]);
      for (const [unit, v] of units) sum.addRow([name, site, list.length, v.qty, unit, v.returned || null, missing]);
    }
  }
  sum.columns = [{ width: 22 }, { width: 16 }, { width: 14 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 14 }];

  // ---- גיליון לכל ספק ----
  for (const name of supplierNames) {
    const list = bySupplier[name].slice().sort((a, b) =>
      (a.e.work_date + a.e.event_time).localeCompare(b.e.work_date + b.e.event_time));
    const ws = wb.addWorksheet(sheetName(name, used), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }] });
    ws.addRow([`${name} – ${title}`]).font = { bold: true, size: 13 };
    headerStyle(ws.addRow(['תאריך', 'יום', 'שעה', 'אתר', 'סוג', 'מספר תעודה', 'פריט / תיאור', 'כמות', 'יחידה', 'הוחזר', 'תעודה', 'מצב תעודה', 'הערות', 'דווח באיחור / תיקון']));
    for (const r of list) {
      const row = ws.addRow([
        fmtDate(r.e.work_date), dayName(r.e.work_date), fmtTime(r.e.event_time), r.site, r.type,
        r.e.doc_number || '', r.desc, r.qty, r.unit, r.returned,
        r.e.has_doc ? 'פתח תעודה' : r.e.doc_required ? '⚠️ חסרה' : '',
        r.e.doc_status ? DOC_STATUS_LABELS[r.e.doc_status] : '',
        r.e.notes || '',
        [r.e.is_late ? 'דווח באיחור' : '', r.e.is_amended ? `תוקן: ${r.e.amendment_reason || ''}` : ''].filter(Boolean).join(' · '),
      ]);
      const cell = row.getCell(11);
      if (r.e.has_doc) {
        cell.value = { text: 'פתח תעודה', hyperlink: `${origin}/event/?id=${r.e.id}` };
        cell.font = { color: { argb: 'FF1D4ED8' }, underline: true };
      } else if (r.e.doc_required) {
        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
      }
    }
    ws.addRow([]);
    const tot = totalsByUnit(list);
    for (const [unit, v] of Object.entries(tot)) {
      const row = ws.addRow(['סה"כ', '', '', '', '', '', `${list.length} אירועים`, v.qty, unit, v.returned || null]);
      row.font = { bold: true };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    }
    ws.columns = [
      { width: 10 }, { width: 8 }, { width: 7 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 34 },
      { width: 9 }, { width: 9 }, { width: 9 }, { width: 12 }, { width: 11 }, { width: 30 }, { width: 22 },
    ];
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
