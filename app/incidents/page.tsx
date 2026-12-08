'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtQty } from '@/lib/quantity';
import { INCIDENT_CATEGORIES } from '@/lib/incidents';
import type { Incident } from '@/lib/types';
import { IncidentCard } from '@/components/IncidentCard';
import { Chips } from '@/components/FormParts';
import { Empty, ErrorBox, Shell, Spinner, Toast } from '@/components/ui';

const STATUS_FILTERS = [
  { value: 'active', label: 'פתוחים ובטיפול' },
  { value: 'open', label: 'פתוח' },
  { value: 'in_progress', label: 'בטיפול' },
  { value: 'closed', label: 'סגור' },
  { value: 'all', label: 'הכל' },
];

export default function IncidentsPage() {
  const { sites, suppliers, isPM, canReport, reportSites, loading } = useSession();
  const router = useRouter();
  const [status, setStatus] = useState('active');
  const [category, setCategory] = useState('');
  const [siteId, setSiteId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [list, setList] = useState<Incident[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // אתרים שהמשתמש רואה בהם חריגים
  const visibleSites = useMemo(() => sites.filter((s) => isPM || canReport(s.id) || reportSites.some((r) => r.id === s.id)), [sites, isPM, canReport, reportSites]);
  const reportable = visibleSites.filter((s) => canReport(s.id));

  useEffect(() => {
    if (loading) return;
    setList(null);
    let q = supabase.from('incidents').select('*').order('created_at', { ascending: false }).limit(500);
    if (status === 'active') q = q.neq('status', 'closed');
    else if (status !== 'all') q = q.eq('status', status);
    if (category) q = q.eq('category', category);
    if (siteId) q = q.eq('site_id', siteId);
    if (supplierId) q = q.eq('supplier_id', supplierId);
    q.then(({ data, error }) => {
      if (error) setError(errorText(error));
      setList((data as Incident[]) || []);
    });
  }, [loading, status, category, siteId, supplierId]);

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name;
  const supName = (id: string | null) => suppliers.find((s) => s.id === id)?.name;
  const totalCost = (list || []).reduce((a, i) => a + (i.est_cost || 0), 0);
  const newHref = reportable.length === 1 ? `/incident/new/?site=${reportable[0].id}&back=/incidents/` : null;

  return (
    <Shell title="⚠️ חריגים" back={isPM ? '/admin/' : '/'}
      footer={reportable.length > 0 ? (
        newHref
          ? <Link href={newHref} className="btn-primary mb-1 w-full py-4 text-lg">＋ פתח חריג</Link>
          : (
            <select className="input mb-1 py-4 text-center text-lg font-semibold" value=""
              onChange={(e) => { if (e.target.value) router.push(`/incident/new/?site=${e.target.value}&back=/incidents/`); }}>
              <option value="">＋ פתח חריג – בחר אתר</option>
              {reportable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )
      ) : undefined}
    >
      <div className="card space-y-3">
        <Chips options={STATUS_FILTERS} value={status} onChange={(v) => setStatus(String(v || 'active'))} />
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">כל האתרים</option>
            {visibleSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">כל הקטגוריות</option>
            {INCIDENT_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
          </select>
          <select className="input col-span-2" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">כל הספקים</option>
            {suppliers.filter((s) => s.status !== 'merged').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <ErrorBox error={error} />

      {list === null ? <Spinner /> : list.length === 0 ? <Empty>אין חריגים בסינון הזה 👍</Empty> : (
        <div className="space-y-2">
          <div className="px-1 text-sm text-slate-500">
            {list.length} חריגים{totalCost > 0 && ` · עלות משוערת ₪${fmtQty(totalCost)}`}
          </div>
          {list.map((i) => <IncidentCard key={i.id} i={i} siteName={siteId ? undefined : siteName(i.site_id)} supplierName={supName(i.supplier_id)} />)}
        </div>
      )}

      {isPM && <AutoSettings />}
    </Shell>
  );
}

/** הגדרות פתיחה אוטומטית של חריגים (מנהל פרויקט) */
function AutoSettings() {
  const [s, setS] = useState<{ sample_failed: boolean; returned_qty: boolean; missing_doc_hours: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'auto_incidents').maybeSingle()
      .then(({ data }) => setS(data?.value || { sample_failed: true, returned_qty: true, missing_doc_hours: 48 }));
  }, []);
  if (!s) return null;
  async function save(next: typeof s) {
    setS(next);
    await supabase.from('app_settings').upsert({ key: 'auto_incidents', value: next });
    setToast('✓ נשמר');
    setTimeout(() => setToast(null), 1200);
  }
  return (
    <details className="card">
      <Toast text={toast} />
      <summary className="cursor-pointer font-bold">⚙️ פתיחה אוטומטית של חריגים</summary>
      <div className="mt-3 space-y-3">
        <label className="flex items-center gap-3">
          <input type="checkbox" className="h-6 w-6 accent-brand" checked={s.sample_failed} onChange={(e) => save({ ...s!, sample_failed: e.target.checked })} />
          כשבדיקת דגימה נכשלה
        </label>
        <label className="flex items-center gap-3">
          <input type="checkbox" className="h-6 w-6 accent-brand" checked={s.returned_qty} onChange={(e) => save({ ...s!, returned_qty: e.target.checked })} />
          כשמדווחת כמות שהוחזרה
        </label>
        <label className="flex flex-wrap items-center gap-3">
          <input type="checkbox" className="h-6 w-6 accent-brand" checked={s.missing_doc_hours > 0}
            onChange={(e) => save({ ...s!, missing_doc_hours: e.target.checked ? 48 : 0 })} />
          כשאירוע נשאר בלי תעודה יותר מ-
          <input className="input w-20 py-1 text-center" inputMode="numeric" dir="ltr" value={s.missing_doc_hours || ''}
            disabled={!s.missing_doc_hours}
            onChange={(e) => setS({ ...s!, missing_doc_hours: Number(e.target.value.replace(/\D/g, '')) || 0 })}
            onBlur={() => save(s!)} />
          שעות
        </label>
      </div>
    </details>
  );
}
