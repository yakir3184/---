'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { todayIL } from '@/lib/dates';
import { EventForm } from '@/components/EventForm';
import { Empty, Shell, Spinner, Toast } from '@/components/ui';

function ReportPage() {
  const params = useSearchParams();
  const router = useRouter();
  const siteId = params.get('site') || '';
  const typeKey = params.get('type') || '';
  const date = params.get('date') || todayIL();
  const back = params.get('back');
  const { sites, typeMap, canReport, loading } = useSession();
  const site = sites.find((s) => s.id === siteId);
  const type = typeMap[typeKey];
  const [dayClosed, setDayClosed] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!siteId) return;
    supabase.from('day_closures').select('site_id').eq('site_id', siteId).eq('work_date', date).maybeSingle()
      .then(({ data }) => setDayClosed(!!data));
  }, [siteId, date]);

  const backUrl = back || `/site/?id=${siteId}&date=${date}`;

  return (
    <Shell title={type ? `${type.icon} ${type.label}` : 'דיווח'} subtitle={site?.name} back={backUrl}>
      <Toast text={toast} />
      {loading || dayClosed === null ? <Spinner /> :
        !site || !type ? <Empty>סוג הדיווח או האתר לא נמצאו</Empty> :
        !canReport(siteId) ? <Empty>אין לך הרשאה לדווח באתר הזה, או שהאתר סגור.</Empty> : (
          <EventForm site={site} type={type} date={date} dayClosed={dayClosed}
            onSaved={() => { setToast('✓ הדיווח נשמר'); setTimeout(() => router.push(backUrl), 700); }} />
        )}
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={<Spinner />}><ReportPage /></Suspense>;
}
