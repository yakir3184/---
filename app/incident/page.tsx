'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { fmtQty } from '@/lib/quantity';
import { PendingFile, signedUrls, uploadIncidentFile } from '@/lib/files';
import { AUTO_REASON_LABELS, categoryIcon, categoryLabel, STATUS_COLORS, STATUS_LABELS } from '@/lib/incidents';
import type { Attachment, Incident, IncidentStatus } from '@/lib/types';
import { IncidentForm } from '@/components/IncidentForm';
import { NotesBox, PhotoCapture } from '@/components/FormParts';
import { AuditHistory } from '@/components/AuditHistory';
import { Badge, Empty, ErrorBox, Shell, Spinner, Toast } from '@/components/ui';

function IncidentPage() {
  const params = useSearchParams();
  const id = params.get('id') || '';
  const { sites, suppliers, canReport, isPM, loading } = useSession();
  const people = usePeople();
  const [inc, setInc] = useState<Incident | null | undefined>(undefined);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [resolution, setResolution] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('incidents').select('*').eq('id', id).maybeSingle();
    setInc(data as Incident | null);
    if (!data) return;
    const { data: a } = await supabase.from('attachments').select('*').eq('incident_id', id).order('created_at');
    const list = (a as Attachment[]) || [];
    setAtts(list);
    setUrls(await signedUrls(list.map((x) => x.storage_path)));
  }, [id]);

  useEffect(() => { if (!loading) load(); }, [load, loading]);

  if (loading || inc === undefined) return <Shell title="חריג" back><Spinner /></Shell>;
  if (!inc) return <Shell title="חריג" back><Empty>החריג לא נמצא</Empty></Shell>;

  const site = sites.find((s) => s.id === inc.site_id);
  const supplier = suppliers.find((s) => s.id === inc.supplier_id);
  const canWork = canReport(inc.site_id);
  const canEdit = canWork && (inc.status !== 'closed' || isPM);

  async function setStatus(status: IncidentStatus, extra: Partial<Incident> = {}) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from('incidents').update({ status, ...extra }).eq('id', inc!.id);
    setBusy(false);
    if (error) { setError(errorText(error)); return false; }
    setToast('✓ עודכן');
    setTimeout(() => setToast(null), 1500);
    await load();
    return true;
  }

  async function closeIncident() {
    if (!resolution.trim()) { setError('צריך לכתוב מה סוכם'); return; }
    if (await setStatus('closed', { resolution: resolution.trim() })) setClosing(false);
  }

  async function uploadMore() {
    setBusy(true);
    setError(null);
    try {
      for (const f of files) await uploadIncidentFile(inc!.site_id, inc!.id, f);
      setFiles([]);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (editing && site) {
    return (
      <Shell title="עריכת חריג" subtitle={site.name} back>
        <IncidentForm site={site} date={inc.work_date} existing={inc} onSaved={() => { setEditing(false); load(); }} />
      </Shell>
    );
  }

  return (
    <Shell title={`${categoryIcon(inc.category)} חריג – ${categoryLabel(inc.category)}`} subtitle={`${site?.name || ''} · ${fmtDate(inc.work_date)}`}
      back="/incidents/">
      <Toast text={toast} />

      <div className="card space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={STATUS_COLORS[inc.status]}>{STATUS_LABELS[inc.status]}</Badge>
          {inc.auto_reason && <Badge>🤖 {AUTO_REASON_LABELS[inc.auto_reason] || 'נפתח אוטומטית'}</Badge>}
        </div>
        <p className="whitespace-pre-wrap text-lg">{inc.description}</p>
        {supplier && <Row label="ספק" value={supplier.name} />}
        {inc.party && <Row label="גורם" value={inc.party} />}
        {inc.delay_qty != null && <Row label="כמות / עיכוב" value={`${fmtQty(inc.delay_qty)} ${inc.delay_unit || ''}`} />}
        {inc.est_cost != null && <Row label="עלות משוערת" value={<b>₪{fmtQty(inc.est_cost)}</b>} />}
        {inc.assignee && <Row label="מי מטפל" value={inc.assignee} />}
        {inc.notes && <Row label="הערות" value={inc.notes} />}
        {inc.event_id && <Row label="אירוע" value={<Link className="text-brand underline" href={`/event/?id=${inc.event_id}`}>לדיווח המקורי ←</Link>} />}
        <Row label="נפתח" value={`${people[inc.reported_by || ''] || 'המערכת'} · ${fmtDateTime(inc.created_at)}`} />
        {inc.status === 'closed' && (
          <div className="rounded-xl bg-green-50 p-3">
            <div className="text-sm font-bold text-green-800">מה סוכם</div>
            <div className="whitespace-pre-wrap">{inc.resolution}</div>
            <div className="mt-1 text-xs text-slate-500">נסגר ע״י {people[inc.closed_by || ''] || ''} · {inc.closed_at && fmtDateTime(inc.closed_at)}</div>
          </div>
        )}
      </div>

      {/* שינוי סטטוס */}
      {canWork && inc.status !== 'closed' && !closing && (
        <div className="grid grid-cols-2 gap-2">
          {inc.status === 'open'
            ? <button className="btn-secondary" disabled={busy} onClick={() => setStatus('in_progress')}>🔧 סמן &quot;בטיפול&quot;</button>
            : <button className="btn-secondary" disabled={busy} onClick={() => setStatus('open')}>↩️ החזר ל&quot;פתוח&quot;</button>}
          {isPM
            ? <button className="btn-primary" onClick={() => setClosing(true)}>✅ סגור חריג</button>
            : <div className="self-center text-center text-xs text-slate-500">סגירה – ע״י מנהל הפרויקט</div>}
        </div>
      )}
      {closing && (
        <div className="card space-y-3 border-2 border-green-300">
          <NotesBox label="מה סוכם" required value={resolution} onChange={setResolution}
            placeholder='לדוגמה: התקבל זיכוי 3,010 ש"ח' />
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" disabled={busy} onClick={closeIncident}>סגור חריג</button>
            <button className="btn-secondary" onClick={() => setClosing(false)}>ביטול</button>
          </div>
        </div>
      )}
      {isPM && inc.status === 'closed' && (
        <button className="btn-secondary w-full" disabled={busy} onClick={() => setStatus('open')}>פתח את החריג מחדש</button>
      )}

      <ErrorBox error={error} />

      <div className="card space-y-3">
        <h2 className="font-bold">תמונות ומסמכים</h2>
        {atts.length === 0 ? <p className="text-sm text-slate-500">אין קבצים מצורפים</p> : (
          <div className="grid grid-cols-3 gap-2">
            {atts.map((a) => (
              <a key={a.id} href={urls[a.storage_path]} target="_blank" rel="noreferrer"
                className="relative block aspect-square overflow-hidden rounded-lg border bg-slate-100">
                {a.mime === 'application/pdf'
                  ? <div className="flex h-full items-center justify-center text-lg">📄 PDF</div>
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={urls[a.storage_path]} alt="" className="h-full w-full object-cover" />}
              </a>
            ))}
          </div>
        )}
        {canEdit && (
          <div className="space-y-2 border-t pt-3">
            <PhotoCapture files={files} onChange={setFiles} kind="photo" label="הוסף תמונה" />
            <PhotoCapture files={files} onChange={setFiles} kind="doc" label="הוסף מסמך" />
            {files.length > 0 && (
              <button className="btn-primary w-full" disabled={busy} onClick={uploadMore}>{busy ? 'מעלה…' : `שמור ${files.length} קבצים`}</button>
            )}
          </div>
        )}
      </div>

      {canEdit && <button className="btn-secondary w-full" onClick={() => setEditing(true)}>✏️ עריכת פרטים</button>}

      {isPM && <AuditHistory table="incidents" rowId={inc.id} />}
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
  return <Suspense fallback={<Spinner />}><IncidentPage /></Suspense>;
}
