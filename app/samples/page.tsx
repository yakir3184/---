'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate } from '@/lib/dates';
import type { EventRow, SampleResult } from '@/lib/types';
import { isDue, pourDate, SampleResultsBox } from '@/components/SampleResults';
import { Chips } from '@/components/FormParts';
import { Badge, Empty, ErrorBox, Shell, Spinner } from '@/components/ui';

const FILTERS = [
  { value: 'due', label: 'ממתינות לתוצאה' },
  { value: 'waiting', label: 'עוד לא הגיע הזמן' },
  { value: 'failed', label: 'נכשלו' },
  { value: 'all', label: 'הכל' },
];

export default function SamplesPage() {
  const { sites, suppliers, canReport, isPM, loading } = useSession();
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [results, setResults] = useState<SampleResult[]>([]);
  const [filter, setFilter] = useState('due');
  const [siteId, setSiteId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [ev, rs] = await Promise.all([
      supabase.from('events').select('*').eq('type_key', 'concrete_sample').is('deleted_at', null).or('data->>taken.is.null,data->>taken.neq.לא נלקחה דגימה').order('work_date', { ascending: false }).limit(1000),
      supabase.from('sample_results').select('*'),
    ]);
    if (ev.error) setError(errorText(ev.error));
    setEvents((ev.data as EventRow[]) || []);
    setResults((rs.data as SampleResult[]) || []);
  }, []);
  useEffect(() => { if (!loading) load(); }, [loading, load]);

  const byEvent = useMemo(() => {
    const m: Record<string, SampleResult[]> = {};
    for (const r of results) (m[r.event_id] ||= []).push(r);
    return m;
  }, [results]);

  const list = (events || []).filter((e) => {
    if (siteId && e.site_id !== siteId) return false;
    const rs = byEvent[e.id] || [];
    const due = isDue(e, rs, 7) || isDue(e, rs, 28);
    if (filter === 'due') return due;
    if (filter === 'waiting') return !due && rs.length < 2;
    if (filter === 'failed') return rs.some((r) => r.result === 'fail');
    return true;
  });

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || '';
  const supName = (id: string | null) => suppliers.find((s) => s.id === id)?.name;
  const siteOptions = sites.filter((s) => (events || []).some((e) => e.site_id === s.id));

  return (
    <Shell title="🧪 דגימות בטון" subtitle="תוצאות 7 ו-28 יום" back={isPM ? '/admin/' : '/'}>
      <div className="card space-y-3">
        <Chips options={FILTERS} value={filter} onChange={(v) => setFilter(String(v || 'due'))} />
        {siteOptions.length > 1 && (
          <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">כל האתרים</option>
            {siteOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      <ErrorBox error={error} />
      {events === null ? <Spinner /> : list.length === 0 ? (
        <Empty>{filter === 'due' ? 'אין דגימות שמחכות לתוצאה 👍' : 'אין דגימות בסינון הזה'}</Empty>
      ) : (
        <div className="space-y-3">
          {list.map((e) => {
            const rs = byEvent[e.id] || [];
            return (
              <div key={e.id} className="card space-y-2">
                <Link href={`/event/?id=${e.id}`} className="block">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold">
                      {String(e.data.element || 'דגימה')}{e.data.concrete_type ? ` · ${e.data.concrete_type}` : ''}
                    </div>
                    {rs.some((r) => r.result === 'fail') && <Badge color="red">נכשלה</Badge>}
                  </div>
                  <div className="text-sm text-slate-500">
                    {siteName(e.site_id)} · יציקה {fmtDate(pourDate(e))}
                    {e.data.samples ? ` · ${e.data.samples} דגימות` : ''}
                    {supName(e.supplier_id) ? ` · ${supName(e.supplier_id)}` : ''}
                  </div>
                </Link>
                <SampleResultsBox e={e} results={rs} canEdit={canReport(e.site_id)} onChanged={load} />
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
