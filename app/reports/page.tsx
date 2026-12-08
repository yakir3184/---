'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, monthRange, todayIL } from '@/lib/dates';
import { fmtQty } from '@/lib/quantity';
import { buildRows, downloadBlob, exportMonthlyBySupplier, groupBy, totalsByUnit } from '@/lib/excel';
import type { EventRow } from '@/lib/types';
import { Empty, ErrorBox, Shell, Spinner } from '@/components/ui';

export default function ReportsPage() {
  const { reportSites, suppliers, types, typeMap, canExport, isPM, loading } = useSession();
  const [month, setMonth] = useState(todayIL().slice(0, 7));
  const [siteId, setSiteId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [typeKey, setTypeKey] = useState('');
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { from, to } = monthRange(month);
  const siteIds = siteId ? [siteId] : reportSites.map((s) => s.id);

  useEffect(() => {
    if (loading || !siteIds.length) return;
    setEvents(null);
    let cancelled = false;
    // השרת מחזיר עד 1000 שורות בכל פעם – מביאים בדפים עד שנגמר
    (async () => {
      const all: EventRow[] = [];
      const PAGE = 1000;
      for (let start = 0; ; start += PAGE) {
        let q = supabase.from('events').select('*').gte('work_date', from).lte('work_date', to).is('deleted_at', null)
          .in('site_id', siteIds).order('work_date').order('id').range(start, start + PAGE - 1);
        // סינון לפי ספק נעשה אחרי פירוק לשורות: קבלן משנה יכול להופיע בתוך דיווח של כמה קבלנים
        if (typeKey) q = q.eq('type_key', typeKey);
        const { data, error } = await q;
        if (error) { if (!cancelled) setError(errorText(error)); break; }
        all.push(...((data as EventRow[]) || []));
        if (!data || data.length < PAGE) break;
      }
      if (!cancelled) setEvents(all);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, from, to, siteId, typeKey, reportSites.length]);

  const rows = useMemo(() => buildRows(events || [], typeMap, reportSites, suppliers, supplierId || undefined), [events, typeMap, reportSites, suppliers, supplierId]);
  const bySupplier = useMemo(() => groupBy(rows, (r) => r.supplier), [rows]);
  const exportAllowed = siteIds.length > 0 && siteIds.every((id) => canExport(id));

  async function exportExcel() {
    setBusy(true);
    try {
      const siteLabel = siteId ? reportSites.find((s) => s.id === siteId)?.name : 'כל האתרים';
      const supLabel = supplierId ? suppliers.find((s) => s.id === supplierId)?.name : '';
      const title = `${[supLabel, siteLabel].filter(Boolean).join(' – ')} · מ-${fmtDate(from)} עד ${fmtDate(to)}`;
      const blob = await exportMonthlyBySupplier(rows, title, location.origin);
      downloadBlob(blob, `יומן ${[supLabel, siteLabel].filter(Boolean).join(' ')} ${month}.xlsx`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title="דוחות וסיכומים" back={isPM ? '/admin/' : '/'}
      footer={exportAllowed && rows.length > 0 ? (
        <button className="btn-primary mb-1 w-full py-4 text-lg" disabled={busy} onClick={exportExcel}>
          {busy ? 'מכין קובץ…' : '📥 יצוא לאקסל – גיליון לכל ספק'}
        </button>
      ) : undefined}
    >
      {reportSites.length === 0 && !loading ? <Empty>אין לך הרשאה לדוחות. פנה למנהל הפרויקט.</Empty> : (
        <>
          <div className="card grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label className="label">חודש</label>
              <input type="month" className="input" dir="ltr" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            </div>
            <div>
              <label className="label">אתר</label>
              <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">כל האתרים</option>
                {reportSites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === 'closed' ? ' (סגור)' : ''}</option>)}
              </select>
            </div>
            <div>
              <label className="label">ספק</label>
              <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">כל הספקים</option>
                {suppliers.filter((s) => s.status !== 'merged').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="label">סוג דיווח</label>
              <select className="input" value={typeKey} onChange={(e) => setTypeKey(e.target.value)}>
                <option value="">כל הסוגים</option>
                {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </div>
          </div>
          <Link href="/summary/" className="card flex items-center gap-3 py-3">
            <span className="text-2xl">📊</span>
            <span className="flex-1 font-bold">סיכומים לפי קטגוריה (בטון לפי ספק וסוג, ברזל, מנופים…)</span>
            <span className="text-slate-400">←</span>
          </Link>
          {!exportAllowed && rows.length > 0 && <p className="text-center text-sm text-slate-500">יש לך הרשאת צפייה בלבד – בלי יצוא.</p>}
          <ErrorBox error={error} />

          {events === null ? <Spinner /> : rows.length === 0 ? <Empty>אין דיווחים בטווח הזה</Empty> : (
            <div className="space-y-2">
              <div className="px-1 text-sm text-slate-500">{rows.length} דיווחים · מ-{fmtDate(from)} עד {fmtDate(to)}</div>
              {Object.keys(bySupplier).sort((a, b) => a.localeCompare(b, 'he')).map((name) => {
                const list = bySupplier[name];
                const tot = totalsByUnit(list);
                const missing = list.filter((r) => r.e.doc_required && !r.e.has_doc).length;
                return (
                  <details key={name} className="card">
                    <summary className="flex cursor-pointer items-center justify-between gap-2">
                      <span className="font-bold">{name}</span>
                      <span className="text-sm text-slate-600">
                        {Object.entries(tot).map(([u, v]) => `${fmtQty(v.qty)} ${u}`).join(' · ')}
                        {' · '}{list.length} אירועים
                        {missing > 0 && <span className="text-red-600"> · {missing} חסרות</span>}
                      </span>
                    </summary>
                    <table className="mt-3 w-full text-sm">
                      <thead className="text-slate-500">
                        <tr><th className="text-right">תאריך</th><th className="text-right">אתר</th><th className="text-right">תעודה</th><th className="text-right">כמות</th></tr>
                      </thead>
                      <tbody>
                        {list.map((r) => (
                          <tr key={r.e.id} className="border-t">
                            <td className="py-1.5"><a className="text-brand underline" href={`/event/?id=${r.e.id}`}>{fmtDate(r.e.work_date)}</a></td>
                            <td>{r.site}</td>
                            <td>{r.e.has_doc ? (r.e.doc_number || '✓') : r.e.doc_required ? <span className="text-red-600">⚠️</span> : ''}</td>
                            <td>{r.qty !== null && `${fmtQty(r.qty)} ${r.unit}`}{r.returned ? <span className="text-amber-700"> (−{fmtQty(r.returned)})</span> : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                );
              })}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
