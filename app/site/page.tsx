'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { addDays, dayName, fmtDate, relativeDay, todayIL } from '@/lib/dates';
import type { DayClosure, EventRow, Incident } from '@/lib/types';
import { Badge, Empty, Shell, Spinner } from '@/components/ui';
import { EventCard } from '@/components/EventCard';
import { IncidentCard } from '@/components/IncidentCard';

const REASONS: Record<string, string> = { weather: 'מזג אוויר', holiday: 'חג', alarms: 'אזעקות', other: 'אחר' };

function SitePage() {
  const params = useSearchParams();
  const siteId = params.get('id') || '';
  const { sites, types, typeMap, suppliers, canReport, loading } = useSession();
  const people = usePeople();
  const site = sites.find((s) => s.id === siteId);
  const today = todayIL();
  const [date, setDate] = useState(params.get('date') || today);
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [closure, setClosure] = useState<DayClosure | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [openIncidents, setOpenIncidents] = useState(0);

  const load = useCallback(async () => {
    if (!siteId) return;
    setEvents(null);
    const [ev, cl, inc, open] = await Promise.all([
      supabase.from('events').select('*').eq('site_id', siteId).eq('work_date', date).is('deleted_at', null).order('event_time'),
      supabase.from('day_closures').select('*').eq('site_id', siteId).eq('work_date', date).maybeSingle(),
      supabase.from('incidents').select('*').eq('site_id', siteId).eq('work_date', date).order('created_at'),
      supabase.from('incidents').select('id', { count: 'exact', head: true }).eq('site_id', siteId).neq('status', 'closed'),
    ]);
    setEvents((ev.data as EventRow[]) || []);
    setClosure(cl.data as DayClosure | null);
    setIncidents((inc.data as Incident[]) || []);
    setOpenIncidents(open.count || 0);
  }, [siteId, date]);

  useEffect(() => { if (!loading) load(); }, [load, loading]);

  const supMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
  const reportable = canReport(siteId);
  const missingDocs = (events || []).filter((e) => e.doc_required && !e.has_doc).length;

  // אריחי דיווח: הסוגים הנפוצים ראשונים
  const tiles = types.filter((t) => t.key !== 'general_note');

  return (
    <Shell
      title={site?.name || 'אתר'}
      subtitle={site?.status === 'closed' ? 'אתר סגור – צפייה בלבד' : site?.address || undefined}
      back="/"
      footer={reportable && !closure ? (
        <Link href={`/close-day/?site=${siteId}&date=${date}`} className="btn-primary mb-1 w-full py-4 text-lg">
          ✅ סגירת יום {fmtDate(date)}
        </Link>
      ) : undefined}
    >
      {!site && !loading ? <Empty>האתר לא נמצא או שאין לך גישה אליו.</Empty> : (
        <>
          {/* בחירת יום */}
          <div className="card flex items-center justify-between py-2">
            <button className="btn-ghost px-3 text-2xl" onClick={() => setDate(addDays(date, -1))} aria-label="יום קודם">→</button>
            <label className="relative text-center">
              <div className="text-lg font-bold">{relativeDay(date)}</div>
              <div className="text-sm text-slate-500">יום {dayName(date)} · {fmtDate(date)}</div>
              <input type="date" className="absolute inset-0 opacity-0" max={today} value={date}
                onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} />
            </label>
            <button className="btn-ghost px-3 text-2xl disabled:opacity-20" disabled={date >= today}
              onClick={() => setDate(addDays(date, 1))} aria-label="יום הבא">←</button>
          </div>

          {closure && (
            <div className={`card flex items-center gap-2 ${closure.kind === 'closed' ? 'bg-green-50' : 'bg-slate-100'}`}>
              <span className="text-2xl">{closure.kind === 'closed' ? '🔒' : '🚧'}</span>
              <div className="flex-1">
                <div className="font-bold">{closure.kind === 'closed' ? 'היום נסגר' : `אתר סגור היום – ${REASONS[closure.site_closed_reason || 'other'] || closure.site_closed_reason}`}</div>
                {closure.plan_tomorrow && <div className="text-sm text-slate-600">תכנון למחר: {closure.plan_tomorrow}</div>}
                <div className="text-xs text-slate-500">שינוי מעכשיו דורש לכתוב סיבה, והוא יוצג כתיקון.</div>
              </div>
              <Link className="btn-secondary px-3 py-2 text-sm" href={`/close-day/?site=${siteId}&date=${date}`}>סיכום</Link>
            </div>
          )}

          {date < today && reportable && !closure && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">דיווח על יום קודם יסומן &quot;דווח באיחור&quot;.</div>
          )}

          {openIncidents > 0 && (
            <Link href="/incidents/" className="card flex items-center gap-3 border-2 border-red-200 bg-red-50 py-3">
              <span className="text-2xl">⚠️</span>
              <span className="flex-1 font-bold text-red-800">{openIncidents} חריגים פתוחים באתר</span>
              <span>←</span>
            </Link>
          )}

          {reportable && (
            <section>
              <h2 className="mb-2 px-1 text-sm font-bold text-slate-500">דיווח חדש</h2>
              <div className="grid grid-cols-3 gap-2">
                {tiles.map((t) => (
                  <Link key={t.key} href={`/report/?site=${siteId}&type=${t.key}&date=${date}`}
                    className="flex aspect-[1/0.9] flex-col items-center justify-center gap-1 rounded-2xl bg-white p-2 text-center shadow-sm active:scale-95 active:bg-slate-50">
                    <span className="text-3xl">{t.icon}</span>
                    <span className="text-sm font-semibold leading-tight">{t.label}</span>
                  </Link>
                ))}
                <Link href={`/report/?site=${siteId}&type=general_note&date=${date}`}
                  className="flex aspect-[1/0.9] flex-col items-center justify-center gap-1 rounded-2xl bg-white p-2 text-center shadow-sm active:scale-95">
                  <span className="text-3xl">📝</span>
                  <span className="text-sm font-semibold">הערה כללית</span>
                </Link>
                <Link href={`/incident/new/?site=${siteId}&date=${date}`}
                  className="flex aspect-[1/0.9] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-red-200 bg-red-50 p-2 text-center shadow-sm active:scale-95">
                  <span className="text-3xl">⚠️</span>
                  <span className="text-sm font-semibold text-red-800">חריג</span>
                </Link>
              </div>
            </section>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-sm font-bold text-slate-500">מה דווח {relativeDay(date) === 'היום' ? 'היום' : `ב-${fmtDate(date)}`}</h2>
              {missingDocs > 0 && <Badge color="red">{missingDocs} תעודות חסרות</Badge>}
            </div>
            {events === null ? <Spinner /> : events.length === 0 && incidents.length === 0 ? <Empty>עוד לא דווח כלום ביום הזה</Empty> : (
              <div className="space-y-2">
                {incidents.map((i) => <IncidentCard key={i.id} i={i} supplierName={i.supplier_id ? supMap[i.supplier_id]?.name : undefined} />)}
                {events.map((e) => (
                  <EventCard key={e.id} e={e} type={typeMap[e.type_key]} supplier={e.supplier_id ? supMap[e.supplier_id] : undefined}
                    reporter={people[e.reported_by]} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={<Spinner />}><SitePage /></Suspense>;
}
