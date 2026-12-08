'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { todayIL } from '@/lib/dates';
import { categoryForEvent } from '@/lib/incidents';
import { eventDescription } from '@/lib/quantity';
import type { EventRow } from '@/lib/types';
import { IncidentDefaults, IncidentForm } from '@/components/IncidentForm';
import { Empty, Shell, Spinner, Toast } from '@/components/ui';

function NewIncidentPage() {
  const params = useSearchParams();
  const router = useRouter();
  const siteId = params.get('site') || '';
  const eventId = params.get('event');
  const back = params.get('back');
  const [date, setDate] = useState(params.get('date') || todayIL());
  const { sites, typeMap, canReport, loading } = useSession();
  const site = sites.find((s) => s.id === siteId);
  const [defaults, setDefaults] = useState<IncidentDefaults | null>(eventId ? null : { category: params.get('category') || undefined });
  const [toast, setToast] = useState<string | null>(null);

  // חריג מתוך אירוע: ממלאים מראש קטגוריה, ספק ותיאור
  useEffect(() => {
    if (!eventId || loading) return;
    supabase.from('events').select('*').eq('id', eventId).maybeSingle().then(({ data }) => {
      const e = data as EventRow | null;
      if (!e) { setDefaults({}); return; }
      const t = typeMap[e.type_key];
      setDate(e.work_date);
      setDefaults({
        category: categoryForEvent(t, e),
        supplier_id: e.supplier_id,
        event_id: e.id,
        description: `${t?.label || ''}${eventDescription(t, e) ? ` (${eventDescription(t, e)})` : ''}: `,
      });
    });
  }, [eventId, loading, typeMap]);

  const backUrl = back || (eventId ? `/event/?id=${eventId}` : `/site/?id=${siteId}&date=${date}`);

  return (
    <Shell title="⚠️ חריג חדש" subtitle={site?.name} back={backUrl}>
      <Toast text={toast} />
      {loading || !defaults ? <Spinner /> :
        !site ? <Empty>האתר לא נמצא</Empty> :
        !canReport(siteId) ? <Empty>אין לך הרשאה לפתוח חריג באתר הזה, או שהאתר סגור.</Empty> : (
          <IncidentForm site={site} date={date} defaults={defaults}
            onSaved={(id) => { setToast('✓ החריג נפתח, מנהל הפרויקט קיבל התראה'); setTimeout(() => router.push(`/incident/?id=${id}`), 900); }} />
        )}
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={<Spinner />}><NewIncidentPage /></Suspense>;
}
