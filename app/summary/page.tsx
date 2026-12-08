'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { addDays, dayName, fmtDate, monthRange, todayIL } from '@/lib/dates';
import { fmtQty } from '@/lib/quantity';
import { buildSummary } from '@/lib/summary';
import type { DayClosure, EventRow, Incident } from '@/lib/types';
import { Chips } from '@/components/FormParts';
import { Badge, Empty, ErrorBox, Shell, Spinner } from '@/components/ui';

function weekStart(iso: string): string {
  const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'].indexOf(dayName(iso));
  return addDays(iso, -days);
}

function prevMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const RANGES = [
  { value: 'week', label: 'השבוע' },
  { value: 'month', label: 'החודש' },
  { value: 'prev', label: 'חודש קודם' },
  { value: 'custom', label: 'טווח אחר' },
];

export default function SummaryPage() {
  const { reportSites, suppliers, isPM, loading } = useSession();
  const today = todayIL();
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState(monthRange(today.slice(0, 7)).from);
  const [to, setTo] = useState(today);
  const [siteId, setSiteId] = useState('');
  const [data, setData] = useState<{ events: EventRow[]; closures: DayClosure[]; incidents: Incident[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function pick(r: string) {
    setRange(r);
    if (r === 'week') { setFrom(weekStart(today)); setTo(today); }
    if (r === 'month') { setFrom(monthRange(today.slice(0, 7)).from); setTo(today); }
    if (r === 'prev') { const m = monthRange(prevMonth(today.slice(0, 7))); setFrom(m.from); setTo(m.to); }
  }

  const siteIds = siteId ? [siteId] : reportSites.map((s) => s.id);

  useEffect(() => {
    if (loading || !siteIds.length) return;
    setData(null);
    Promise.all([
      supabase.from('events').select('*').in('site_id', siteIds).gte('work_date', from).lte('work_date', to).is('deleted_at', null).limit(20000),
      supabase.from('day_closures').select('*').in('site_id', siteIds).gte('work_date', from).lte('work_date', to),
      supabase.from('incidents').select('*').in('site_id', siteIds).gte('work_date', from).lte('work_date', to),
    ]).then(([ev, cl, inc]) => {
      const err = ev.error || cl.error || inc.error;
      if (err) setError(errorText(err));
      setData({ events: (ev.data as EventRow[]) || [], closures: (cl.data as DayClosure[]) || [], incidents: (inc.data as Incident[]) || [] });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, from, to, siteId, reportSites.length]);

  const supName = useMemo(() => {
    const m = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));
    return (id: string | null) => (id ? m[id] || '(ספק לא ידוע)' : 'ללא ספק');
  }, [suppliers]);

  const summary = useMemo(() => data && buildSummary(data.events, data.closures, data.incidents, supName), [data, supName]);

  return (
    <Shell title="📊 סיכומים" subtitle={`${fmtDate(from)} – ${fmtDate(to)}`} back={isPM ? '/admin/' : '/'}>
      {reportSites.length === 0 && !loading ? <Empty>אין לך הרשאה לסיכומים. פנה למנהל הפרויקט.</Empty> : (
        <>
          <div className="card space-y-3">
            <Chips options={RANGES} value={range} onChange={(v) => pick(String(v || 'month'))} />
            {range === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">מתאריך</label>
                  <input type="date" className="input" dir="ltr" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
                </div>
                <div>
                  <label className="label">עד תאריך</label>
                  <input type="date" className="input" dir="ltr" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
                </div>
              </div>
            )}
            <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">כל האתרים</option>
              {reportSites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === 'closed' ? ' (סגור)' : ''}</option>)}
            </select>
          </div>
          <ErrorBox error={error} />

          {!summary ? <Spinner /> : (
            <>
              <div className="card flex flex-wrap gap-2">
                <Badge color="blue">{summary.workDays} ימי עבודה</Badge>
                {summary.closedDays.map((c) => <Badge key={c.reason}>{c.count} ימים סגורים – {c.reason}</Badge>)}
                <Badge>{summary.dayCount} דיווחים</Badge>
              </div>
              {summary.tables.length === 0 ? <Empty>אין דיווחים בטווח הזה</Empty> : summary.tables.map((t) => (
                <div key={t.key} className="card overflow-x-auto">
                  <h2 className="mb-2 font-bold">{t.icon} {t.title}</h2>
                  <table className="w-full text-sm">
                    <thead className="text-slate-500">
                      <tr>{t.columns.map((c) => <th key={c} className="px-1 text-right font-semibold">{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {t.rows.map((r, i) => (
                        <tr key={i} className="border-t">
                          {r.map((v, j) => <td key={j} className="px-1 py-1.5">{typeof v === 'number' ? (v ? fmtQty(v) : '') : v}</td>)}
                        </tr>
                      ))}
                      {t.total && t.total.length > 0 && t.rows.length > 1 && (
                        <tr className="border-t-2 border-slate-300 font-bold">
                          {t.total.map((v, j) => <td key={j} className="px-1 py-1.5">{typeof v === 'number' ? fmtQty(v) : v}</td>)}
                        </tr>
                      )}
                    </tbody>
                  </table>
                  {t.note && <p className="mt-2 text-xs text-slate-500">{t.note}</p>}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Shell>
  );
}
