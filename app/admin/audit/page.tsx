'use client';

import { useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { addDays, todayIL } from '@/lib/dates';
import type { AuditRow } from '@/lib/audit';
import { AuditList } from '@/components/AuditList';
import { Chips } from '@/components/FormParts';
import { Empty, ErrorBox, Shell, Spinner } from '@/components/ui';

const PAGE = 100;
const FILTERS = [
  { value: 'all', label: 'הכל' },
  { value: 'amended', label: 'תיקונים ומחיקות' },
  { value: 'events', label: 'דיווחים' },
  { value: 'incidents', label: 'חריגים' },
  { value: 'day_closures', label: 'סגירות יום' },
  { value: 'admin', label: 'משתמשים, אתרים וספקים' },
];

export default function AuditPage() {
  const { loading, isPM } = useSession();
  const people = usePeople();
  const [filter, setFilter] = useState('all');
  const [from, setFrom] = useState(addDays(todayIL(), -30));
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !isPM) return;
    setRows(null);
    // לא מציגים את רישום הקבצים וההתראות – הם רועשים ולא מעניינים
    let q = supabase.from('audit_log').select('*').gte('changed_at', from).not('table_name', 'in', '(attachments)')
      .order('changed_at', { ascending: false }).limit(limit);
    if (filter === 'events' || filter === 'incidents' || filter === 'day_closures') q = q.eq('table_name', filter);
    if (filter === 'admin') q = q.in('table_name', ['profiles', 'sites', 'suppliers', 'site_access', 'report_access', 'event_types', 'app_settings']);
    if (filter === 'amended') q = q.eq('table_name', 'events').eq('action', 'UPDATE').or('new_data->>is_amended.eq.true,new_data->>deleted_at.not.is.null');
    q.then(({ data, error }) => {
      if (error) setError(errorText(error));
      setRows((data as AuditRow[]) || []);
    });
  }, [loading, isPM, filter, from, limit]);

  return (
    <Shell title="יומן שינויים" subtitle="מי שינה, מתי, ומה היה לפני" back="/admin/" pmOnly>
      <div className="card space-y-3">
        <Chips options={FILTERS} value={filter} onChange={(v) => { setFilter(String(v || 'all')); setLimit(PAGE); }} />
        <div>
          <label className="label">מתאריך</label>
          <input type="date" className="input" dir="ltr" value={from} max={todayIL()} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </div>
      </div>
      <ErrorBox error={error} />
      {rows === null ? <Spinner /> : rows.length === 0 ? <Empty>אין שינויים בטווח הזה</Empty> : (
        <>
          <AuditList rows={rows} people={people} />
          {rows.length >= limit && <button className="btn-secondary w-full" onClick={() => setLimit(limit + PAGE)}>הצג עוד</button>}
        </>
      )}
    </Shell>
  );
}
