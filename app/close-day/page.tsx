'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { dayName, fmtDate, fmtDateTime, todayIL } from '@/lib/dates';
import { eventQuantity, fmtQty, missingQuantity } from '@/lib/quantity';
import type { DayClosure, EventRow, Incident } from '@/lib/types';
import { categoryIcon, categoryLabel, STATUS_LABELS } from '@/lib/incidents';
import { NotesBox } from '@/components/FormParts';
import { Badge, Empty, ErrorBox, Shell, Spinner } from '@/components/ui';

const CLOSED_REASONS = [
  { key: 'weather', label: '🌧️ מזג אוויר' },
  { key: 'holiday', label: '🕎 חג' },
  { key: 'alarms', label: '🚨 אזעקות' },
  { key: 'other', label: 'אחר' },
];

interface Warning { id: string; text: string; eventId?: string; href?: string }

function CloseDayPage() {
  const params = useSearchParams();
  const router = useRouter();
  const siteId = params.get('site') || '';
  const date = params.get('date') || todayIL();
  const { sites, sections, types, typeMap, suppliers, canReport, isPM, loading } = useSession();
  const people = usePeople();
  const site = sites.find((s) => s.id === siteId);
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [closure, setClosure] = useState<DayClosure | null>(null);
  const [dayIncidents, setDayIncidents] = useState<Incident[]>([]);
  const [openIncidents, setOpenIncidents] = useState<Incident[]>([]);
  const draftKey = `closeday_${siteId}_${date}`;
  const [marks, setMarks] = useState<Record<string, string>>(() =>
    typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(draftKey) || '{}') : {});
  const [acks, setAcks] = useState<Record<string, boolean>>({});
  const [plan, setPlan] = useState('');
  const [notes, setNotes] = useState('');
  const [addFor, setAddFor] = useState<string | null>(null);
  const [siteClosedMode, setSiteClosedMode] = useState(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [ev, cl, di, oi] = await Promise.all([
      supabase.from('events').select('*').eq('site_id', siteId).eq('work_date', date).is('deleted_at', null).order('event_time'),
      supabase.from('day_closures').select('*').eq('site_id', siteId).eq('work_date', date).maybeSingle(),
      supabase.from('incidents').select('*').eq('site_id', siteId).eq('work_date', date).order('created_at'),
      supabase.from('incidents').select('*').eq('site_id', siteId).neq('status', 'closed').order('created_at'),
    ]);
    setDayIncidents((di.data as Incident[]) || []);
    setOpenIncidents((oi.data as Incident[]) || []);
    setEvents((ev.data as EventRow[]) || []);
    setClosure(cl.data as DayClosure | null);
  }, [siteId, date]);
  useEffect(() => { if (!loading) load(); }, [load, loading]);

  useEffect(() => { localStorage.setItem(draftKey, JSON.stringify(marks)); }, [marks, draftKey]);

  const supName = (id: string | null) => suppliers.find((s) => s.id === id)?.name;

  const bySection = useMemo(() => {
    const m: Record<string, EventRow[]> = {};
    for (const e of events || []) {
      const sec = typeMap[e.type_key]?.section || 'general';
      (m[sec] ||= []).push(e);
    }
    return m;
  }, [events, typeMap]);

  const warnings: Warning[] = useMemo(() => {
    const w: Warning[] = [];
    for (const e of events || []) {
      const t = typeMap[e.type_key];
      const label = `${t?.label || ''}${e.supplier_id ? ` – ${supName(e.supplier_id)}` : ''}`;
      if (e.doc_required && !e.has_doc) w.push({ id: `doc_${e.id}`, text: `חסרה תעודה: ${label}`, eventId: e.id });
      if (missingQuantity(t, e)) w.push({ id: `qty_${e.id}`, text: `חסרה כמות: ${label}`, eventId: e.id });
      if (e.type_key === 'crane_operator' && (!e.data.start_time || !e.data.end_time))
        w.push({ id: `crane_${e.id}`, text: `חסרות שעות עגורנאי: ${String(e.data.operator_name || '')}`, eventId: e.id });
    }
    for (const i of openIncidents) {
      w.push({ id: `inc_${i.id}`, text: `חריג ${STATUS_LABELS[i.status]}: ${categoryLabel(i.category)} – ${i.description.slice(0, 60)}`, href: `/incident/?id=${i.id}` });
    }
    return w;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, typeMap, suppliers, openIncidents]);

  const required = sections.filter((s) => s.required);
  const sectionCount = (key: string) => (bySection[key]?.length || 0) + (key === 'exceptions' ? dayIncidents.length : 0);
  const unmarked = required.filter((s) => !sectionCount(s.key) && marks[s.key] !== 'none');
  const unacked = warnings.filter((w) => !acks[w.id]);
  const canClose = unmarked.length === 0 && unacked.length === 0;

  async function closeDay() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('close_day', {
      p_site: siteId, p_date: date, p_marks: marks, p_plan: plan.trim() || null, p_notes: notes.trim() || null,
      p_ack: warnings.map((w) => w.text),
    });
    setBusy(false);
    if (error) { setError(errorText(error)); return; }
    localStorage.removeItem(draftKey);
    router.push(`/site/?id=${siteId}&date=${date}`);
  }

  async function closeSiteClosed() {
    if (!closedReason) { setError('בחר סיבה'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('close_day_site_closed', { p_site: siteId, p_date: date, p_reason: closedReason, p_notes: notes.trim() || null });
    setBusy(false);
    if (error) { setError(errorText(error)); return; }
    router.push(`/site/?id=${siteId}&date=${date}`);
  }

  async function reopen() {
    if (!window.confirm('לפתוח את היום מחדש? מנהל העבודה יוכל לשנות ולסגור שוב.')) return;
    const { error } = await supabase.rpc('reopen_day', { p_site: siteId, p_date: date });
    if (error) setError(errorText(error)); else load();
  }

  const title = `סגירת יום ${dayName(date)} ${fmtDate(date)}`;
  if (loading || events === null) return <Shell title={title} back><Spinner /></Shell>;
  if (!site) return <Shell title={title} back="/"><Empty>האתר לא נמצא</Empty></Shell>;

  const backUrl = `/site/?id=${siteId}&date=${date}`;
  const editable = canReport(siteId) && !closure;
  const returnHere = encodeURIComponent(`/close-day/?site=${siteId}&date=${date}`);

  return (
    <Shell title={title} subtitle={site.name} back={backUrl}
      footer={editable && !siteClosedMode ? (
        <div className="mb-1 space-y-1">
          {!canClose && (
            <div className="text-center text-sm text-amber-700">
              {unmarked.length > 0 && `נשארו ${unmarked.length} סעיפים לסמן`}
              {unmarked.length > 0 && unacked.length > 0 && ' · '}
              {unacked.length > 0 && `${unacked.length} אזהרות לאשר`}
            </div>
          )}
          <button className="btn-primary w-full py-4 text-lg" disabled={!canClose || busy} onClick={closeDay}>
            {busy ? 'סוגר…' : '🔒 סגור יום'}
          </button>
        </div>
      ) : undefined}
    >
      {closure && (
        <div className="card space-y-1 bg-green-50">
          <div className="text-lg font-bold">🔒 {closure.kind === 'closed' ? 'היום נסגר' : 'אתר סגור היום'}</div>
          <div className="text-sm text-slate-600">ע״י {people[closure.closed_by || ''] || ''} · {fmtDateTime(closure.closed_at)}</div>
          {closure.site_closed_reason && <div>סיבה: {CLOSED_REASONS.find((r) => r.key === closure.site_closed_reason)?.label}</div>}
          {closure.plan_tomorrow && <div>תכנון למחר: {closure.plan_tomorrow}</div>}
          {closure.notes && <div>הערות: {closure.notes}</div>}
          {isPM && <button className="btn-secondary mt-2 w-full" onClick={reopen}>פתח את היום מחדש</button>}
        </div>
      )}

      {editable && !siteClosedMode && (
        <button className="btn-secondary w-full" onClick={() => setSiteClosedMode(true)}>🚧 האתר סגור היום</button>
      )}

      {editable && siteClosedMode && (
        <div className="card space-y-3">
          <h2 className="font-bold">למה האתר סגור היום?</h2>
          <div className="grid grid-cols-2 gap-2">
            {CLOSED_REASONS.map((r) => (
              <button key={r.key} className={`chip py-4 ${closedReason === r.key ? 'chip-on' : ''}`} onClick={() => setClosedReason(r.key)}>{r.label}</button>
            ))}
          </div>
          <NotesBox value={notes} onChange={setNotes} />
          <ErrorBox error={error} />
          <button className="btn-primary w-full py-4" disabled={busy || !closedReason} onClick={closeSiteClosed}>סגור את היום כ&quot;אתר סגור&quot;</button>
          <button className="btn-ghost w-full" onClick={() => setSiteClosedMode(false)}>ביטול</button>
        </div>
      )}

      {!siteClosedMode && (
        <>
          <div className="space-y-2">
            {sections.map((s) => {
              const list = bySection[s.key] || [];
              const sectionTypes = types.filter((t) => t.section === s.key);
              const incs = s.key === 'exceptions' ? dayIncidents : [];
              const count = list.length + incs.length;
              const done = count > 0 || marks[s.key] === 'none';
              if (!s.required && count === 0) return null;
              return (
                <div key={s.key} className={`card py-3 ${!done && editable ? 'border-2 border-amber-300' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold">
                      {count > 0 ? '✅' : marks[s.key] === 'none' ? '➖' : '⬜'} {s.label}
                    </div>
                    {count > 0 && <Badge color="blue">{count}</Badge>}
                  </div>
                  {list.length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {list.map((e) => {
                        const t = typeMap[e.type_key];
                        const { qty, unit } = eventQuantity(t, e);
                        return (
                          <li key={e.id}>
                            <Link href={`/event/?id=${e.id}`} className="flex flex-wrap items-center gap-1 text-slate-700">
                              <span>{t?.icon}</span>
                              <span>{t?.label}</span>
                              {e.supplier_id && <span>· {supName(e.supplier_id)}</span>}
                              {qty !== null && <b>· {fmtQty(qty)} {unit}</b>}
                              {e.doc_required && !e.has_doc && <Badge color="red">חסרה תעודה</Badge>}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {incs.length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {incs.map((i) => (
                        <li key={i.id}>
                          <Link href={`/incident/?id=${i.id}`} className="flex flex-wrap items-center gap-1 text-slate-700">
                            <span>{categoryIcon(i.category)}</span><span>{categoryLabel(i.category)}</span>
                            <span className="truncate">· {i.description.slice(0, 50)}</span>
                            <Badge color={i.status === 'closed' ? 'green' : 'red'}>{STATUS_LABELS[i.status]}</Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {count === 0 && editable && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button className={`chip ${marks[s.key] === 'none' ? 'chip-on' : ''}`}
                        onClick={() => setMarks((m) => ({ ...m, [s.key]: m[s.key] === 'none' ? '' : 'none' }))}>
                        אין היום
                      </button>
                      {s.key === 'exceptions' ? (
                        <Link className="chip text-center" href={`/incident/new/?site=${siteId}&date=${date}&back=${returnHere}`}>＋ הוסף עכשיו</Link>
                      ) : sectionTypes.length > 0 ? (
                        <button className="chip" onClick={() => setAddFor(addFor === s.key ? null : s.key)}>＋ הוסף עכשיו</button>
                      ) : null}
                    </div>
                  )}
                  {addFor === s.key && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {sectionTypes.map((t) => (
                        <Link key={t.key} className="chip" href={`/report/?site=${siteId}&type=${t.key}&date=${date}&back=${returnHere}`}>
                          {t.icon} {t.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {warnings.length > 0 && (
            <div className="card space-y-2 border-2 border-red-200">
              <h2 className="font-bold text-red-700">⚠️ לטפל או לאשר במודע</h2>
              {warnings.map((w) => (
                <div key={w.id} className="flex items-center gap-2">
                  {editable && (
                    <input type="checkbox" className="h-6 w-6 shrink-0 accent-brand" checked={!!acks[w.id]}
                      onChange={(e) => setAcks((a) => ({ ...a, [w.id]: e.target.checked }))} />
                  )}
                  <span className="flex-1 text-sm">{w.text}</span>
                  {(w.eventId || w.href) && <Link className="text-sm text-brand underline" href={w.href || `/event/?id=${w.eventId}`}>טפל</Link>}
                </div>
              ))}
              {editable && <p className="text-xs text-slate-500">סמן ✓ כדי לאשר שאתה יודע ושזה יטופל.</p>}
            </div>
          )}

          {editable && (
            <div className="card space-y-3">
              <div>
                <label className="label">תכנון למחר</label>
                <textarea className="input" rows={2} value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="לדוגמה: יציקת תקרה קומה 2, 40 קוב" />
              </div>
              <NotesBox value={notes} onChange={setNotes} />
            </div>
          )}
          <ErrorBox error={error} />
        </>
      )}
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={<Spinner />}><CloseDayPage /></Suspense>;
}
