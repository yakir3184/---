'use client';

import { useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, relativeDay } from '@/lib/dates';
import { PendingFile, uploadIncidentFile, uuid } from '@/lib/files';
import { DELAY_UNITS, INCIDENT_CATEGORIES } from '@/lib/incidents';
import type { Incident, Site } from '@/lib/types';
import { Chips, NotesBox, PhotoCapture } from './FormParts';
import { ErrorBox } from './ui';

export interface IncidentDefaults {
  category?: string;
  supplier_id?: string | null;
  event_id?: string | null;
  description?: string;
}

/** טופס פתיחה / עריכה של חריג */
export function IncidentForm({
  site, date, existing, defaults, onSaved,
}: {
  site: Site;
  date: string;
  existing?: Incident;
  defaults?: IncidentDefaults;
  onSaved: (id: string) => void;
}) {
  const { suppliers } = useSession();
  const [category, setCategory] = useState<string | null>(existing?.category || defaults?.category || null);
  const [description, setDescription] = useState(existing?.description || defaults?.description || '');
  const [supplierId, setSupplierId] = useState(existing?.supplier_id || defaults?.supplier_id || '');
  const [party, setParty] = useState(existing?.party || '');
  const [delayQty, setDelayQty] = useState(existing?.delay_qty != null ? String(existing.delay_qty) : '');
  const [delayUnit, setDelayUnit] = useState<string | null>(existing?.delay_unit || null);
  const [cost, setCost] = useState(existing?.est_cost != null ? String(existing.est_cost) : '');
  const [assignee, setAssignee] = useState(existing?.assignee || '');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
  const cleanNum = (v: string) => v.replace(',', '.').replace(/[^\d.]/g, '');

  async function save() {
    setError(null);
    if (!category) { setError('צריך לבחור קטגוריה'); return; }
    if (!description.trim()) { setError('צריך לכתוב מה קרה'); return; }
    setBusy('שומר…');
    try {
      const row = {
        site_id: site.id,
        work_date: existing?.work_date || date,
        category,
        description: description.trim(),
        supplier_id: supplierId || null,
        party: party.trim() || null,
        delay_qty: num(delayQty),
        delay_unit: delayQty.trim() ? delayUnit : null,
        est_cost: num(cost),
        assignee: assignee.trim() || null,
        notes: notes.trim() || null,
      };
      const id = existing?.id || uuid();
      const res = existing
        ? await supabase.from('incidents').update(row).eq('id', id)
        : await supabase.from('incidents').insert({ id, ...row, event_id: defaults?.event_id || null });
      if (res.error) throw res.error;
      for (let i = 0; i < files.length; i++) {
        setBusy(`מעלה קובץ ${i + 1} מתוך ${files.length}…`);
        await uploadIncidentFile(site.id, id, files[i]);
      }
      onSaved(id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const activeSuppliers = suppliers.filter((s) => s.status !== 'merged').sort((a, b) => a.name.localeCompare(b.name, 'he'));

  return (
    <div className="space-y-4">
      <div className="card py-3 text-sm">
        <span className="font-bold">{relativeDay(existing?.work_date || date)}</span> · {fmtDate(existing?.work_date || date)} · {site.name}
      </div>

      <div className="card">
        <label className="label">קטגוריה <span className="text-red-500">*</span></label>
        <div className="grid grid-cols-2 gap-2">
          {INCIDENT_CATEGORIES.map((c) => (
            <button key={c.key} type="button" onClick={() => setCategory(c.key)}
              className={`chip flex items-center gap-2 text-right ${category === c.key ? 'chip-on' : ''}`}>
              <span className="text-xl">{c.icon}</span><span className="leading-tight">{c.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card space-y-4">
        <NotesBox label="מה קרה" required value={description} onChange={setDescription}
          placeholder="לדוגמה: מיקסר הגיע עם בטון יבש, הוחזר למפעל" />
        <div>
          <label className="label">ספק</label>
          <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— בלי ספק —</option>
            {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">או גורם אחר</label>
          <input className="input" value={party} onChange={(e) => setParty(e.target.value)} placeholder="לדוגמה: עירייה, שכן, משטרה" />
        </div>
      </div>

      <div className="card space-y-4">
        <div>
          <label className="label">כמות או שעות עיכוב</label>
          <input className="input text-lg font-semibold" inputMode="decimal" dir="ltr" value={delayQty}
            onChange={(e) => setDelayQty(cleanNum(e.target.value))} />
          {delayQty && (
            <div className="mt-2">
              <Chips options={DELAY_UNITS} value={delayUnit} onChange={(v) => setDelayUnit(v === null ? null : String(v))} />
            </div>
          )}
        </div>
        <div>
          <label className="label">עלות משוערת (₪)</label>
          <input className="input text-lg font-semibold" inputMode="decimal" dir="ltr" value={cost}
            onChange={(e) => setCost(cleanNum(e.target.value))} />
        </div>
        <div>
          <label className="label">מי מטפל</label>
          <input className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="שם" />
        </div>
      </div>

      <div className="card space-y-3">
        <PhotoCapture files={files} onChange={setFiles} kind="photo" label="צלם תמונה" />
        <PhotoCapture files={files} onChange={setFiles} kind="doc" label="צרף מסמך" />
        <NotesBox value={notes} onChange={setNotes} />
      </div>

      <ErrorBox error={error} />

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-2xl border-t border-slate-200 bg-white/95 px-3 pt-3 backdrop-blur">
        <button className="btn-primary mb-1 w-full py-4 text-lg" disabled={!!busy} onClick={save}>
          {busy || (existing ? 'שמור שינויים' : '⚠️ פתח חריג')}
        </button>
      </div>
    </div>
  );
}
