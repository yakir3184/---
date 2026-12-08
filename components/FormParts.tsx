'use client';

import { useEffect, useRef, useState } from 'react';
import type { FieldDef, FieldOption, Site, Supplier } from '@/lib/types';
import { isVisible, optionLabel, optionValue } from '@/lib/quantity';
import { findSimilar } from '@/lib/fuzzy';
import type { PendingFile } from '@/lib/files';
import { toPending } from '@/lib/files';

// ---------- כפתורי בחירה (אחת או כמה) ----------
export function Chips({
  options, value, onChange, allowOther, multi, otherLabel,
}: {
  options: FieldOption[];
  value: unknown;
  onChange: (v: unknown) => void;
  allowOther?: boolean;
  multi?: boolean;
  otherLabel?: string;
}) {
  const known = (x: unknown) => options.some((o) => String(optionValue(o)) === String(x));
  const list: unknown[] = multi ? (Array.isArray(value) ? value : value ? [value] : []) : [];
  const customs = multi ? list.filter((x) => !known(x)) : [];
  const [other, setOther] = useState(!multi && value !== undefined && value !== null && value !== '' && !known(value));
  const [draft, setDraft] = useState('');

  const toggle = (v: string | number) => {
    if (!multi) { setOther(false); onChange(String(v) === String(value ?? '') ? null : v); return; }
    const on = list.some((x) => String(x) === String(v));
    const next = on ? list.filter((x) => String(x) !== String(v)) : [...list, v];
    onChange(next.length ? next : null);
  };
  const addCustom = () => {
    const v = draft.trim();
    if (v && !list.some((x) => String(x) === v)) onChange([...list, v]);
    setDraft('');
    setOther(false);
  };

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const v = optionValue(o);
        const on = multi ? list.some((x) => String(x) === String(v)) : String(v) === String(value ?? '') && !other;
        return (
          <button type="button" key={String(v)} className={`chip ${on ? 'chip-on' : ''}`} onClick={() => toggle(v)}>
            {multi && on ? '✓ ' : ''}{optionLabel(o)}
          </button>
        );
      })}
      {customs.map((c) => (
        <button type="button" key={String(c)} className="chip chip-on" onClick={() => toggle(c as string)}>✓ {String(c)}</button>
      ))}
      {allowOther && (
        other ? (
          multi ? (
            <span className="flex gap-1">
              <input autoFocus className="input w-36 py-2" placeholder="הקלד…" value={draft} onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} />
              <button type="button" className="chip" onClick={addCustom}>הוסף</button>
            </span>
          ) : (
            <input autoFocus className="input w-40 py-2" placeholder="הקלד…" value={known(value) ? '' : String(value ?? '')}
              onChange={(e) => onChange(e.target.value)} />
          )
        ) : (
          <button type="button" className="chip text-slate-500" onClick={() => { setOther(true); if (!multi) onChange(null); }}>
            {otherLabel || 'אחר…'}
          </button>
        )
      )}
    </div>
  );
}

// ---------- רשימה נפתחת עם סימון (לרשימות ארוכות) ----------
export function CheckList({
  options, value, onChange, allowOther,
}: {
  options: FieldOption[];
  value: unknown;
  onChange: (v: unknown) => void;
  allowOther?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const list: unknown[] = Array.isArray(value) ? value : value ? [value] : [];
  const all = [...options.map((o) => ({ v: optionValue(o), l: optionLabel(o) })),
    ...list.filter((x) => !options.some((o) => String(optionValue(o)) === String(x))).map((x) => ({ v: x as string, l: String(x) }))];
  const toggle = (v: unknown) => {
    const on = list.some((x) => String(x) === String(v));
    const next = on ? list.filter((x) => String(x) !== String(v)) : [...list, v];
    onChange(next.length ? next : null);
  };
  return (
    <div className="rounded-xl border border-slate-300 bg-white">
      <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-right" onClick={() => setOpen(!open)}>
        <span className={list.length ? 'font-semibold' : 'text-slate-400'}>{list.length ? list.map(String).join(', ') : 'לחץ לבחירה…'}</span>
        <span className="text-slate-400">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="max-h-72 overflow-y-auto border-t px-2 py-1">
          {all.map(({ v, l }) => (
            <label key={String(v)} className="flex items-center gap-3 rounded-lg px-2 py-2.5 active:bg-slate-50">
              <input type="checkbox" className="h-5 w-5 accent-brand" checked={list.some((x) => String(x) === String(v))} onChange={() => toggle(v)} />
              <span>{l}</span>
            </label>
          ))}
          {allowOther && (
            <div className="flex gap-2 p-2">
              <input className="input py-2" placeholder="אחר… הקלד" value={draft} onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (draft.trim()) { toggle(draft.trim()); setDraft(''); } } }} />
              <button type="button" className="btn-secondary px-3 py-2" onClick={() => { if (draft.trim()) { toggle(draft.trim()); setDraft(''); } }}>הוסף</button>
            </div>
          )}
          <button type="button" className="btn-ghost w-full py-2" onClick={() => setOpen(false)}>סיום</button>
        </div>
      )}
    </div>
  );
}

// ---------- שדה בטופס לפי ההגדרה ----------
export function FieldInput({
  f, value, onChange, site, suppliers, newRow,
}: {
  f: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  site?: Site;
  suppliers?: Supplier[];
  /** ערכי ברירת מחדל לשורה חדשה בקבוצה */
  newRow?: () => Record<string, unknown>;
}) {
  let input: React.ReactNode;
  const choose = (options: FieldOption[], allowOther?: boolean) =>
    f.display === 'list'
      ? <CheckList options={options} value={value} onChange={onChange} allowOther={allowOther} />
      : <Chips options={options} value={value} onChange={onChange} allowOther={allowOther} multi={f.multi} otherLabel={f.other_label} />;
  switch (f.type) {
    case 'number':
      input = (
        <div className="flex items-center gap-2">
          <input className="input text-lg font-semibold" inputMode="decimal" type="text" dir="ltr"
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => {
              const v = e.target.value.replace(',', '.').replace(/[^\d.]/g, '');
              onChange(v === '' ? null : v);
            }} />
          {f.unit && <span className="shrink-0 text-slate-500">{f.unit}</span>}
        </div>
      );
      break;
    case 'select':
      input = choose(f.options || [], f.allow_other);
      break;
    case 'element':
      input = choose(site?.elements || [], true);
      break;
    case 'floor':
      input = choose([...(site?.floors || []), ...(f.extra_options || [])], true);
      break;
    case 'supplier':
      input = <RowSupplier category={f.category || ''} suppliers={suppliers || []} value={value} onChange={onChange} />;
      break;
    case 'group':
      input = <GroupInput f={f} value={value} onChange={onChange} site={site} suppliers={suppliers} newRow={newRow} />;
      break;
    case 'time':
      input = <input className="input" type="time" dir="ltr" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} />;
      break;
    case 'date':
      input = <input className="input" type="date" dir="ltr" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} />;
      break;
    default:
      input = <input className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div>
      <label className="label">{f.label}{f.required && <span className="text-red-500"> *</span>}</label>
      {input}
    </div>
  );
}

// ---------- קבוצה: כמה שורות באותו דיווח ----------
export function GroupInput({
  f, value, onChange, site, suppliers, newRow,
}: {
  f: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  site?: Site;
  suppliers?: Supplier[];
  newRow?: () => Record<string, unknown>;
}) {
  const rows: Record<string, unknown>[] = Array.isArray(value) && value.length ? value : [newRow ? newRow() : {}];
  useEffect(() => {
    if (!Array.isArray(value) || !value.length) onChange(rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setRow = (i: number, key: string, v: unknown) => {
    const next = rows.map((r, j) => (j === i ? { ...r, [key]: v } : r));
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-600">{f.row_label || 'שורה'} {i + 1}</span>
            {rows.length > 1 && (
              <button type="button" className="text-sm text-red-600" onClick={() => onChange(rows.filter((_, j) => j !== i))}>✕ הסר</button>
            )}
          </div>
          {(f.fields || []).filter((sf) => isVisible(sf, r)).map((sf) => (
            <FieldInput key={sf.key} f={sf} site={site} suppliers={suppliers} value={r[sf.key]} onChange={(v) => setRow(i, sf.key, v)} />
          ))}
        </div>
      ))}
      <button type="button" className="btn-secondary w-full border-dashed" onClick={() => onChange([...rows, newRow ? newRow() : {}])}>
        {f.add_label || '＋ הוסף'}
      </button>
    </div>
  );
}

// ---------- ספק בתוך שורה (לדוגמה: קבלן משנה) ----------
export function RowSupplier({
  category, suppliers, value, onChange,
}: {
  category: string;
  suppliers: Supplier[];
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const list = suppliers.filter((s) => s.active && s.status !== 'merged' && s.categories.includes(category))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const isNew = !!value && typeof value === 'object' && 'newName' in (value as object);
  const newName = isNew ? String((value as { newName: string }).newName) : '';
  const similar = newName.trim().length >= 2 ? findSimilar(newName, suppliers.filter((s) => s.status !== 'merged')) : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {list.map((s) => (
          <button type="button" key={s.id} className={`chip ${value === s.id ? 'chip-on' : ''}`} onClick={() => onChange(value === s.id ? null : s.id)}>
            {s.name}{s.status === 'pending' && ' ⏳'}
          </button>
        ))}
        {!isNew && <button type="button" className="chip border-dashed text-slate-600" onClick={() => onChange({ newName: '' })}>＋ אחר – הקלד שם</button>}
      </div>
      {isNew && (
        <div className="space-y-2">
          <input autoFocus className="input" placeholder="שם הקבלן" value={newName} onChange={(e) => onChange({ newName: e.target.value })} />
          {similar.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-sm">
              <span className="font-semibold text-amber-800">התכוונת ל…?</span>
              {similar.map((s) => <button type="button" key={s.id} className="chip py-1.5" onClick={() => onChange(s.id)}>{s.name}</button>)}
            </div>
          )}
          <button type="button" className="text-sm text-slate-500 underline" onClick={() => onChange(null)}>ביטול</button>
        </div>
      )}
    </div>
  );
}

// ---------- בחירת ספק ----------
const recentKey = (type: string) => `recent_sup_${type}`;
export function rememberSupplier(type: string, id: string) {
  const list = [id, ...JSON.parse(localStorage.getItem(recentKey(type)) || '[]').filter((x: string) => x !== id)].slice(0, 6);
  localStorage.setItem(recentKey(type), JSON.stringify(list));
}

export type SupplierChoice = { id: string } | { newName: string } | null;

export function SupplierPicker({
  typeKey, suppliers, value, onChange, required = true,
}: {
  typeKey: string;
  required?: boolean;
  suppliers: Supplier[];
  value: SupplierChoice;
  onChange: (v: SupplierChoice) => void;
}) {
  const [typing, setTyping] = useState(value !== null && 'newName' in value);
  const [showAll, setShowAll] = useState(false);
  const recent: string[] = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(recentKey(typeKey)) || '[]') : [];
  const relevant = suppliers.filter((s) => s.active && s.status !== 'merged' && s.categories.includes(typeKey));
  relevant.sort((a, b) => {
    const ra = recent.indexOf(a.id), rb = recent.indexOf(b.id);
    if (ra !== rb) return (ra === -1 ? 99 : ra) - (rb === -1 ? 99 : rb);
    return a.name.localeCompare(b.name, 'he');
  });
  const others = suppliers.filter((s) => s.active && s.status !== 'merged' && !s.categories.includes(typeKey));
  const selectedId = value && 'id' in value ? value.id : null;
  const newName = value && 'newName' in value ? value.newName : '';
  const similar = newName.trim().length >= 2 ? findSimilar(newName, suppliers.filter((s) => s.status !== 'merged')) : [];
  const selectedOther = selectedId && !relevant.some((s) => s.id === selectedId) ? suppliers.find((s) => s.id === selectedId) : null;

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {relevant.map((s) => (
          <button type="button" key={s.id} className={`chip ${selectedId === s.id ? 'chip-on' : ''}`}
            onClick={() => { setTyping(false); onChange(!required && selectedId === s.id ? null : { id: s.id }); }}>
            {s.name}{s.status === 'pending' && ' ⏳'}
          </button>
        ))}
        {selectedOther && <button type="button" className="chip chip-on">{selectedOther.name}</button>}
        {!typing && (
          <button type="button" className="chip border-dashed text-slate-600" onClick={() => { setTyping(true); onChange({ newName: '' }); }}>
            ＋ ספק אחר – הקלד שם
          </button>
        )}
      </div>
      {typing && (
        <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3">
          <input autoFocus className="input" placeholder="שם הספק" value={newName}
            onChange={(e) => onChange({ newName: e.target.value })} />
          {similar.length > 0 && (
            <div className="rounded-lg bg-amber-50 p-2 text-sm">
              <div className="mb-1 font-semibold text-amber-800">התכוונת ל…?</div>
              <div className="flex flex-wrap gap-2">
                {similar.map((s) => (
                  <button type="button" key={s.id} className="chip py-1.5"
                    onClick={() => { setTyping(false); onChange({ id: s.id }); }}>
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs text-slate-500">ספק חדש יישמר מיד ויסומן &quot;ממתין לאישור&quot; של מנהל הפרויקט.</p>
          <button type="button" className="text-sm text-slate-500 underline" onClick={() => { setTyping(false); onChange(null); }}>ביטול</button>
        </div>
      )}
      {!typing && others.length > 0 && (
        <div className="mt-2">
          {!showAll ? (
            <button type="button" className="text-sm text-brand underline" onClick={() => setShowAll(true)}>הצג ספקים מקטגוריות אחרות</button>
          ) : (
            <select className="input" value={selectedOther?.id || ''} onChange={(e) => e.target.value && onChange({ id: e.target.value })}>
              <option value="">בחר ספק…</option>
              {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- צילום תעודה / תמונות ----------
export function PhotoCapture({
  files, onChange, kind, big, label,
}: {
  files: PendingFile[];
  onChange: (f: PendingFile[]) => void;
  kind: 'doc' | 'photo';
  big?: boolean;
  label: string;
}) {
  const cam = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const mine = files.filter((f) => f.kind === kind);
  const add = (list: FileList | null) => {
    if (list?.length) onChange([...files, ...toPending(list, kind)]);
  };
  return (
    <div className="space-y-2">
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <input ref={file} type="file" accept="image/*,application/pdf" multiple className="hidden"
        onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <div className="flex gap-2">
        <button type="button" onClick={() => cam.current?.click()}
          className={`btn flex-1 ${big ? 'border-2 border-dashed border-brand bg-brand/5 py-5 text-lg text-brand' : 'btn-secondary'}`}>
          📷 {mine.length ? (kind === 'doc' ? 'צלם עמוד נוסף' : 'עוד תמונה') : label}
        </button>
        <button type="button" onClick={() => file.current?.click()} className="btn-secondary px-4" aria-label="העלאת קובץ">
          📎
        </button>
      </div>
      {mine.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mine.map((p, i) => (
            <div key={p.id} className="relative h-20 w-20 overflow-hidden rounded-lg border bg-slate-100">
              {p.preview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={p.preview} alt="" className="h-full w-full object-cover" />
                : <div className="flex h-full items-center justify-center text-xs">PDF</div>}
              <span className="absolute bottom-0 right-0 bg-black/60 px-1 text-xs text-white">{i + 1}</span>
              <button type="button" className="absolute left-0 top-0 h-7 w-7 bg-black/60 text-white"
                onClick={() => onChange(files.filter((x) => x.id !== p.id))} aria-label="הסר">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- תיבת הערות עם הכתבה קולית ----------
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void; start: () => void; stop: () => void;
};

export function NotesBox({ value, onChange, label = 'הערות', placeholder, required }: {
  value: string; onChange: (v: string) => void; label?: string; placeholder?: string; required?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const base = useRef('');

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  function toggle() {
    if (listening) { rec.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C) return;
    const r = new C();
    r.lang = 'he-IL';
    r.interimResults = true;
    r.continuous = true;
    base.current = value ? value + ' ' : '';
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      onChange(base.current + text);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  }

  return (
    <div>
      <label className="label">{label} {required ? <span className="text-red-500">*</span> : <span className="font-normal text-slate-400">(לא חובה)</span>}</label>
      <div className="relative">
        <textarea className="input min-h-20 pe-12" rows={2} value={value} placeholder={placeholder || 'כתוב או הכתב בקול…'}
          onChange={(e) => onChange(e.target.value)} />
        {supported && (
          <button type="button" onClick={toggle} aria-label="הכתבה קולית"
            className={`absolute bottom-2 left-2 h-10 w-10 rounded-full text-xl ${listening ? 'animate-pulse bg-red-500 text-white' : 'bg-slate-100'}`}>
            🎤
          </button>
        )}
      </div>
    </div>
  );
}
