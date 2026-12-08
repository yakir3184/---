'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/dates';
import { eventDetails, eventQuantity, fmtQty } from '@/lib/quantity';
import { PendingFile, signedUrls, uploadAttachment } from '@/lib/files';
import type { Attachment, EventRow, Incident, SampleResult } from '@/lib/types';
import { DOC_STATUS_LABELS } from '@/lib/types';
import { EventForm } from '@/components/EventForm';
import { PhotoCapture } from '@/components/FormParts';
import { Badge, Empty, ErrorBox, Shell, Spinner, Toast } from '@/components/ui';
import { IncidentCard } from '@/components/IncidentCard';
import { SampleResultsBox } from '@/components/SampleResults';
import { AuditHistory } from '@/components/AuditHistory';

function EventPage() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get('id') || '';
  const { sites, typeMap, suppliers, canReport, isPM, loading } = useSession();
  const people = usePeople();
  const [e, setE] = useState<EventRow | null | undefined>(undefined);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [closed, setClosed] = useState(false);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [samples, setSamples] = useState<SampleResult[]>([]);
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
    setE(data as EventRow | null);
    if (!data) return;
    const [a, c, inc, sr] = await Promise.all([
      supabase.from('attachments').select('*').eq('event_id', id).order('created_at'),
      supabase.from('day_closures').select('site_id').eq('site_id', data.site_id).eq('work_date', data.work_date).maybeSingle(),
      supabase.from('incidents').select('*').eq('event_id', id).order('created_at'),
      data.type_key === 'concrete_sample' ? supabase.from('sample_results').select('*').eq('event_id', id) : Promise.resolve({ data: [] }),
    ]);
    setIncidents((inc.data as Incident[]) || []);
    setSamples((sr.data as SampleResult[]) || []);
    const list = (a.data as Attachment[]) || [];
    setAtts(list);
    setClosed(!!c.data);
    setUrls(await signedUrls(list.map((x) => x.storage_path)));
  }, [id]);

  useEffect(() => { if (!loading) load(); }, [load, loading]);

  if (loading || e === undefined) return <Shell title="דיווח" back><Spinner /></Shell>;
  if (!e) return <Shell title="דיווח" back><Empty>הדיווח לא נמצא</Empty></Shell>;

  const type = typeMap[e.type_key];
  const site = sites.find((s) => s.id === e.site_id);
  const supplier = suppliers.find((s) => s.id === e.supplier_id);
  const editable = canReport(e.site_id) && !e.deleted_at;
  const { qty, unit } = eventQuantity(type, e);

  async function uploadMore() {
    setBusy(true);
    setError(null);
    try {
      for (const f of files) await uploadAttachment(e!.site_id, e!.id, f);
      setFiles([]);
      setToast('✓ הקבצים נשמרו');
      setTimeout(() => setToast(null), 1500);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const reason = closed ? window.prompt('היום נסגר. למה מוחקים את הדיווח?') : (window.confirm('למחוק את הדיווח?') ? 'נמחק' : null);
    if (!reason) return;
    const { error } = await supabase.from('events').update({ deleted_at: new Date().toISOString(), amendment_reason: reason }).eq('id', e!.id);
    if (error) setError(errorText(error));
    else router.push(`/site/?id=${e!.site_id}&date=${e!.work_date}`);
  }

  if (editing && site && type) {
    return (
      <Shell title={`עריכה – ${type.label}`} subtitle={site.name} back>
        <EventForm site={site} type={type} date={e.work_date} existing={e} dayClosed={closed}
          onSaved={() => { setEditing(false); load(); }} />
      </Shell>
    );
  }

  return (
    <Shell title={`${type?.icon || ''} ${type?.label || 'דיווח'}`} subtitle={`${site?.name || ''} · ${fmtDate(e.work_date)} ${fmtTime(e.event_time)}`}
      back={`/site/?id=${e.site_id}&date=${e.work_date}`}>
      <Toast text={toast} />
      {e.deleted_at && <div className="rounded-xl bg-red-50 p-3 text-red-700">הדיווח נמחק</div>}

      <div className="card space-y-2">
        {supplier && <Row label="ספק" value={<>{supplier.name} {supplier.status === 'pending' && <Badge color="amber">ממתין לאישור</Badge>}</>} />}
        {qty !== null && <Row label="כמות" value={<b>{fmtQty(qty)} {unit}</b>} />}
        {eventDetails(type, e, (id) => suppliers.find((s) => s.id === id)?.name).map((d) => <Row key={d.label} label={d.label} value={d.value} />)}
        {e.notes && <Row label="הערות" value={e.notes} />}
        <Row label="דיווח" value={`${people[e.reported_by] || ''} · ${fmtDateTime(e.created_at)}`} />
        <div className="flex flex-wrap gap-1 pt-1">
          {e.is_late && <Badge>דווח באיחור</Badge>}
          {e.is_amended && <Badge color="blue">תוקן: {e.amendment_reason}</Badge>}
        </div>
      </div>

      {e.type_key === 'concrete_sample' && !e.deleted_at && e.data.taken !== 'לא נלקחה דגימה' && (
        <div className="card space-y-2">
          <h2 className="font-bold">🧪 תוצאות בדיקה</h2>
          <SampleResultsBox e={e} results={samples} canEdit={canReport(e.site_id)} onChanged={load} />
        </div>
      )}

      {incidents.length > 0 && (
        <div className="space-y-2">
          <h2 className="px-1 text-sm font-bold text-slate-500">חריגים מהדיווח הזה</h2>
          {incidents.map((i) => <IncidentCard key={i.id} i={i} />)}
        </div>
      )}

      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">{type?.doc_label || 'תעודה'} ותמונות</h2>
          {e.doc_required && !e.has_doc && <Badge color="red">⚠️ חסרה תעודה</Badge>}
        </div>
        {(e.doc_number || e.doc_signed_by || e.doc_status) && (
          <div className="text-sm text-slate-600">
            {e.doc_number && <>מס׳ תעודה: <b dir="ltr">{e.doc_number}</b> · </>}
            {e.doc_signed_by && <>חתם: {e.doc_signed_by} · </>}
            {e.doc_status && <Badge color={e.doc_status === 'ok' ? 'green' : 'red'}>{DOC_STATUS_LABELS[e.doc_status]}</Badge>}
          </div>
        )}
        {atts.length === 0 ? <p className="text-sm text-slate-500">אין קבצים מצורפים</p> : (
          <div className="grid grid-cols-3 gap-2">
            {atts.map((a) => (
              <a key={a.id} href={urls[a.storage_path]} target="_blank" rel="noreferrer"
                className="relative block aspect-square overflow-hidden rounded-lg border bg-slate-100">
                {a.mime === 'application/pdf'
                  ? <div className="flex h-full items-center justify-center text-lg">📄 PDF</div>
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={urls[a.storage_path]} alt="" className="h-full w-full object-cover" />}
                <span className={`absolute bottom-0 right-0 px-1.5 text-xs text-white ${a.kind === 'doc' ? 'bg-brand' : 'bg-slate-600'}`}>
                  {a.kind === 'doc' ? 'תעודה' : 'תמונה'}
                </span>
              </a>
            ))}
          </div>
        )}
        {editable && (
          <div className="space-y-2 border-t pt-3">
            <PhotoCapture files={files} onChange={setFiles} kind="doc" big={e.doc_required && !e.has_doc} label={`צלם ${type?.doc_label || 'תעודה'}`} />
            <PhotoCapture files={files} onChange={setFiles} kind="photo" label="הוסף תמונה" />
            {files.length > 0 && (
              <button className="btn-primary w-full" disabled={busy} onClick={uploadMore}>{busy ? 'מעלה…' : `שמור ${files.length} קבצים`}</button>
            )}
          </div>
        )}
      </div>

      <ErrorBox error={error} />

      {editable && (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-secondary" onClick={() => setEditing(true)}>✏️ עריכה</button>
          <button className="btn-secondary text-red-600" onClick={remove}>🗑️ מחיקה</button>
        </div>
      )}
      {editable && (
        <Link href={`/incident/new/?site=${e.site_id}&event=${e.id}`} className="btn-secondary w-full border-red-200 text-red-700">
          ⚠️ פתח חריג מהדיווח הזה
        </Link>
      )}
      {closed && editable && <p className="text-center text-xs text-slate-500">היום נסגר – עריכה או מחיקה ידרשו סיבה. הוספת תעודה מותרת תמיד.</p>}
      {isPM && <AuditHistory table="events" rowId={e.id} />}
      {isPM && <p className="text-center text-xs text-slate-400">מזהה: {e.id}</p>}
    </Shell>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-slate-100 pb-2 last:border-0">
      <span className="w-28 shrink-0 text-sm text-slate-500">{label}</span>
      <span className="flex-1">{value}</span>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Spinner />}><EventPage /></Suspense>;
}
