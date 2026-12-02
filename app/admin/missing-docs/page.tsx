'use client';

import { useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { hoursSince } from '@/lib/dates';
import type { EventRow } from '@/lib/types';
import { EventCard } from '@/components/EventCard';
import { Empty, Shell, Spinner } from '@/components/ui';

export default function MissingDocsPage() {
  const { sites, typeMap, suppliers, loading } = useSession();
  const people = usePeople();
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [site, setSite] = useState('');

  useEffect(() => {
    if (loading) return;
    let q = supabase.from('events').select('*').eq('doc_required', true).eq('has_doc', false).is('deleted_at', null)
      .order('work_date', { ascending: false }).limit(500);
    if (site) q = q.eq('site_id', site);
    q.then(({ data }) => setEvents((data as EventRow[]) || []));
  }, [loading, site]);

  const supMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
  const siteName = Object.fromEntries(sites.map((s) => [s.id, s.name]));

  return (
    <Shell title="תעודות חסרות" subtitle="מכל האתרים" back="/admin/" pmOnly>
      <select className="input" value={site} onChange={(e) => setSite(e.target.value)}>
        <option value="">כל האתרים</option>
        {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {events === null ? <Spinner /> : events.length === 0 ? <Empty>אין תעודות חסרות 🎉</Empty> : (
        <div className="space-y-2">
          <div className="px-1 text-sm text-slate-500">{events.length} דיווחים בלי תעודה</div>
          {events.map((e) => (
            <div key={e.id}>
              <div className="px-1 text-xs text-slate-500">
                {siteName[e.site_id]} · {hoursSince(e.created_at) > 48 ? <b className="text-red-600">יותר מ-48 שעות</b> : `לפני ${Math.round(hoursSince(e.created_at))} שעות`}
              </div>
              <EventCard e={e} type={typeMap[e.type_key]} supplier={e.supplier_id ? supMap[e.supplier_id] : undefined}
                reporter={people[e.reported_by]} showDate />
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
