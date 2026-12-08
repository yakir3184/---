'use client';

import { useMemo, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, nowTimeIL, relativeDay, todayIL } from '@/lib/dates';
import { normalizeName } from '@/lib/fuzzy';
import { groupRows, isVisible } from '@/lib/quantity';
import { cleanRecord, fieldDefaults, missingRequired } from '@/lib/formdata';
import { PendingFile, uploadAttachment, uuid } from '@/lib/files';
import type { DocStatus, EventRow, EventType, FieldDef, Site } from '@/lib/types';
import { DOC_STATUS_LABELS } from '@/lib/types';
import { Chips, FieldInput, NotesBox, PhotoCapture, SupplierChoice, SupplierPicker, rememberSupplier } from './FormParts';
import { ErrorBox } from './ui';

/** חיפוש שם מדויק (בלי הבדל אותיות) – בלי ש-% או _ בשם ישמשו כתווים כלליים */
const likeExact = (name: string) => name.trim().replace(/[\\%_]/g, (c) => '\\' + c);

const lastKey = (site: string, type: string) => `last_${site}_${type}`;

/** נתוני דיווח קיים לעריכה. דיווח ישן בלי שורות – הופך לשורה אחת, כדי שהעריכה לא תמחק אותו */
function editableData(type: EventType, existing: EventRow): Record<string, unknown> {
  const d: Record<string, unknown> = { ...existing.data };
  for (const f of type.fields) {
    if (f.type === 'group' && !Array.isArray(d[f.key])) d[f.key] = groupRows(f, existing);
  }
  return d;
}

function initialData(site: Site, type: EventType): Record<string, unknown> {
  const remembered = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(lastKey(site.id, type.key)) || '{}') : {};
  const d: Record<string, unknown> = fieldDefaults(type.fields);
  for (const f of type.fields) {
    if (f.remember && remembered[f.key] !== undefined) d[f.key] = remembered[f.key];
  }
  return d;
}

function initialSupplier(type: EventType, suppliers: { id: string; categories: string[]; active: boolean }[]): SupplierChoice {
  if (!type.has_supplier || typeof window === 'undefined') return null;
  const recent: string[] = JSON.parse(localStorage.getItem(`recent_sup_${type.key}`) || '[]');
  const relevant = suppliers.filter((s) => s.active && s.categories.includes(type.key));
  const first = recent.find((id) => relevant.some((s) => s.id === id));
  if (first) return { id: first };
  if (relevant.length === 1) return { id: relevant[0].id };
  return null;
}

export function EventForm({
  site, type, date: initialDate, existing, dayClosed, onSaved,
}: {
  site: Site;
  type: EventType;
  date: string;
  existing?: EventRow;
  dayClosed: boolean;
  onSaved: (id: string) => void;
}) {
  const { suppliers, reloadSuppliers } = useSession();
  const today = todayIL();
  const [date, setDate] = useState(existing?.work_date || initialDate);
  const [time, setTime] = useState(existing?.event_time?.slice(0, 5) || nowTimeIL());
  const [editTime, setEditTime] = useState(false);
  const [supplier, setSupplier] = useState<SupplierChoice>(() =>
    existing ? (existing.supplier_id ? { id: existing.supplier_id } : null) : initialSupplier(type, suppliers));
  const [data, setData] = useState<Record<string, unknown>>(() => existing ? editableData(type, existing) : initialData(site, type));
  const [notes, setNotes] = useState(existing?.notes || '');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [docNumber, setDocNumber] = useState(existing?.doc_number || '');
  const [docSigned, setDocSigned] = useState(existing?.doc_signed_by || '');
  const [docStatus, setDocStatus] = useState<DocStatus | null>(existing?.doc_status || null);
  const [showDocDetails, setShowDocDetails] = useState(!!(existing?.doc_number || existing?.doc_status));
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const supplierObj = supplier && 'id' in supplier ? suppliers.find((s) => s.id === supplier.id) : undefined;

  // יחידת ברירת מחדל מהספק (באספקת חומרים)
  const setSupplierAndDefaults = (v: SupplierChoice) => {
    setSupplier(v);
    if (v && 'id' in v) {
      const s = suppliers.find((x) => x.id === v.id);
      for (const f of type.fields) {
        if (f.default_from === 'supplier_unit' && s?.default_unit && !data[f.key]) {
          setData((d) => ({ ...d, [f.key]: s.default_unit }));
        }
        // שורות בקבוצה (אספקה): יחידה של הספק בשורות שעוד לא נבחרה בהן יחידה
        if (f.type === 'group' && s?.default_unit) {
          const unitField = f.fields?.find((sf) => sf.default_from === 'supplier_unit');
          if (unitField) {
            setData((d) => Array.isArray(d[f.key])
              ? { ...d, [f.key]: (d[f.key] as Record<string, unknown>[]).map((r) => (r[unitField.key] ? r : { ...r, [unitField.key]: s.default_unit })) }
              : d);
          }
        }
      }
    }
  };

  const groups = useMemo(() => {
    const main = type.fields.filter((f) => !f.optional_section);
    const optional: Record<string, typeof type.fields> = {};
    for (const f of type.fields) if (f.optional_section) (optional[f.optional_section] ||= []).push(f);
    return { main, optional };
  }, [type]);

  const visible = (f: FieldDef) => isVisible(f, data);
  const newRow = (g: FieldDef) => () => fieldDefaults(g.fields || [], { supplierUnit: supplierObj?.default_unit });
  const needReason = dayClosed;
  const docFiles = files.filter((f) => f.kind === 'doc');

  async function resolveSupplier(): Promise<string | null> {
    if (!supplier) return null;
    if ('id' in supplier) return supplier.id;
    const name = supplier.newName.trim();
    if (!name) return null;
    const same = suppliers.find((s) => s.status !== 'merged' && normalizeName(s.name) === normalizeName(name));
    if (same) return same.id;
    const { data: created, error } = await supabase.from('suppliers')
      .insert({ name, categories: [type.key] }).select('id').single();
    if (error) {
      const { data: found } = await supabase.from('suppliers').select('id').ilike('name', likeExact(name)).neq('status', 'merged').maybeSingle();
      if (found) return found.id;
      throw error;
    }
    reloadSuppliers();
    return created.id;
  }

  /** ספק חדש שהוקלד בתוך שורה (קבלן משנה) -> נוצר כ"ממתין לאישור" ומוחלף במזהה */
  async function resolveName(name: string, category: string): Promise<string> {
    const same = suppliers.find((s) => s.status !== 'merged' && normalizeName(s.name) === normalizeName(name));
    if (same) return same.id;
    const { data: created, error } = await supabase.from('suppliers').insert({ name: name.trim(), categories: [category] }).select('id').single();
    if (error) {
      const { data: found } = await supabase.from('suppliers').select('id').ilike('name', likeExact(name)).neq('status', 'merged').maybeSingle();
      if (found) return found.id;
      throw error;
    }
    return created.id;
  }

  async function resolveRowSuppliers(d: Record<string, unknown>): Promise<Record<string, unknown>> {
    const out = { ...d };
    for (const f of type.fields) {
      if (f.type !== 'group' || !Array.isArray(out[f.key])) continue;
      const supFields = (f.fields || []).filter((sf) => sf.type === 'supplier');
      if (!supFields.length) continue;
      out[f.key] = await Promise.all((out[f.key] as Record<string, unknown>[]).map(async (r) => {
        const row = { ...r };
        for (const sf of supFields) {
          const v = row[sf.key];
          if (v && typeof v === 'object' && 'newName' in (v as object)) {
            row[sf.key] = await resolveName(String((v as { newName: string }).newName), sf.category || type.key);
          }
        }
        return row;
      }));
    }
    return out;
  }

  async function save() {
    setError(null);
    const missing = missingRequired(type.fields, data);
    if (missing) {
      setError(`צריך למלא: ${missing}`);
      return;
    }
    if (type.has_supplier && type.supplier_required && !(supplier && ('id' in supplier || supplier.newName.trim()))) {
      setError('צריך לבחור ספק');
      return;
    }
    if (needReason && !reason.trim()) {
      setError('היום כבר נסגר – צריך לכתוב סיבה לשינוי');
      return;
    }
    if (type.requires_doc && !docFiles.length && !existing?.has_doc && !existing) {
      if (!window.confirm(`לשמור בלי ${type.doc_label}?\nהדיווח יסומן ⚠️ "חסרה תעודה" עד שתעלה אותה.`)) return;
    }

    setBusy('שומר…');
    try {
      const supplierId = await resolveSupplier();
      const resolved = await resolveRowSuppliers(data);
      const clean = cleanRecord(type.fields, resolved);
      if (JSON.stringify(resolved) !== JSON.stringify(data)) reloadSuppliers();
      const row = {
        site_id: site.id,
        work_date: date,
        event_time: time,
        type_key: type.key,
        supplier_id: type.has_supplier ? supplierId : null,
        data: clean,
        notes: notes.trim() || null,
        doc_number: docNumber.trim() || null,
        doc_signed_by: docSigned.trim() || null,
        doc_status: docStatus,
        ...(needReason ? { amendment_reason: reason.trim() } : {}),
      };
      const id = existing?.id || uuid();
      const res = existing
        ? await supabase.from('events').update(row).eq('id', id)
        : await supabase.from('events').insert({ id, ...row });
      if (res.error) throw res.error;

      // העלאת קבצים
      for (let i = 0; i < files.length; i++) {
        setBusy(`מעלה קובץ ${i + 1} מתוך ${files.length}…`);
        await uploadAttachment(site.id, id, files[i]);
      }

      // זכירת ברירות מחדל לפעם הבאה
      const remember: Record<string, unknown> = {};
      for (const f of type.fields) if (f.remember && clean[f.key] !== undefined) remember[f.key] = clean[f.key];
      localStorage.setItem(lastKey(site.id, type.key), JSON.stringify(remember));
      if (supplierId) rememberSupplier(type.key, supplierId);

      onSaved(id);
    } catch (e) {
      setError(errorText(e) + (files.length ? '\nהדיווח עצמו אולי נשמר – אפשר להוסיף את התמונות מתוך הדיווח.' : ''));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* תאריך ושעה – אוטומטי */}
      <div className="card flex items-center justify-between py-3 text-sm">
        <div>
          <span className="font-bold">{relativeDay(date)}</span> · {fmtDate(date)} ·{' '}
          {editTime ? (
            <input type="time" className="rounded border px-1" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" />
          ) : <span dir="ltr">{time}</span>}
          {date < today && <span className="mr-2 rounded bg-amber-100 px-1.5 text-amber-800">דווח באיחור</span>}
        </div>
        {!editTime && (
          <button type="button" className="text-brand underline" onClick={() => setEditTime(true)}>שינוי</button>
        )}
      </div>
      {editTime && !existing && (
        <div className="card">
          <label className="label">תאריך (אפשר רק יום קודם)</label>
          <input type="date" className="input" dir="ltr" max={today} value={date}
            onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} />
        </div>
      )}

      {type.has_supplier && (
        <div className="card">
          <label className="label">ספק{type.supplier_required && <span className="text-red-500"> *</span>}</label>
          <SupplierPicker typeKey={type.key} suppliers={suppliers} value={supplier} required={type.supplier_required} onChange={setSupplierAndDefaults} />
        </div>
      )}

      {groups.main.length > 0 && (
        <div className="card space-y-4">
          {groups.main.filter(visible).map((f) => (
            <FieldInput key={f.key} f={f} site={site} suppliers={suppliers} newRow={newRow(f)} value={data[f.key]} onChange={(v) => setData((d) => ({ ...d, [f.key]: v }))} />
          ))}
        </div>
      )}

      {Object.entries(groups.optional).map(([name, fields]) => {
        const hasValue = fields.some((f) => data[f.key] !== undefined && data[f.key] !== null && data[f.key] !== '');
        const open = openSections[name] || hasValue;
        return open ? (
          <div key={name} className="card space-y-4 border-2 border-amber-200">
            {fields.filter(visible).map((f) => (
              <FieldInput key={f.key} f={f} site={site} suppliers={suppliers} newRow={newRow(f)} value={data[f.key]} onChange={(v) => setData((d) => ({ ...d, [f.key]: v }))} />
            ))}
          </div>
        ) : (
          <button key={name} type="button" className="btn-secondary w-full" onClick={() => setOpenSections((o) => ({ ...o, [name]: true }))}>
            ＋ {name}
          </button>
        );
      })}

      {/* תעודה */}
      <div className={`card space-y-3 ${type.requires_doc && !existing?.has_doc && !docFiles.length ? 'border-2 border-red-200' : ''}`}>
        <div className="flex items-center justify-between">
          <span className="label mb-0">{type.doc_label}{type.requires_doc ? ' (חובה)' : ' (לא חובה)'}</span>
          {existing?.has_doc && <span className="text-sm text-green-700">✓ כבר יש תעודה</span>}
        </div>
        <PhotoCapture files={files} onChange={setFiles} kind="doc" big={type.requires_doc} label={`צלם ${type.doc_label}`} />
        {!showDocDetails ? (
          <button type="button" className="text-sm text-brand underline" onClick={() => setShowDocDetails(true)}>
            ＋ מספר תעודה / מי חתם / לא תקין
          </button>
        ) : (
          <div className="space-y-3 rounded-xl bg-slate-50 p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">מספר תעודה</label>
                <input className="input" inputMode="numeric" dir="ltr" value={docNumber} onChange={(e) => setDocNumber(e.target.value)} />
              </div>
              <div>
                <label className="label">מי חתם</label>
                <input className="input" value={docSigned} onChange={(e) => setDocSigned(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label">מצב</label>
              <Chips options={Object.entries(DOC_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
                value={docStatus} onChange={(v) => setDocStatus((v as DocStatus) || null)} />
            </div>
          </div>
        )}
      </div>

      <div className="card space-y-3">
        <PhotoCapture files={files} onChange={setFiles} kind="photo" label="תמונות מהשטח" />
        <NotesBox value={notes} onChange={setNotes} />
      </div>

      {needReason && (
        <div className="card border-2 border-blue-200">
          <label className="label">היום כבר נסגר – סיבת השינוי <span className="text-red-500">*</span></label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="לדוגמה: נשכח לדווח, טעות בכמות" />
          <p className="mt-1 text-xs text-slate-500">השינוי יוצג בדוח כתיקון.</p>
        </div>
      )}

      <ErrorBox error={error} />

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-2xl border-t border-slate-200 bg-white/95 px-3 pt-3 backdrop-blur">
        <button className="btn-primary mb-1 w-full py-4 text-lg" disabled={!!busy} onClick={save}>
          {busy || (existing ? 'שמור שינויים' : 'שמור דיווח')}
        </button>
      </div>
    </div>
  );
}
