'use client';

import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, todayIL } from '@/lib/dates';
import type { Site } from '@/lib/types';
import { Badge, ErrorBox, Shell } from '@/components/ui';
import { SiteImageEditor, SiteThumb } from '@/components/SiteImage';

export default function SitesPage() {
  const { sites, reload } = useSession();
  const [editing, setEditing] = useState<Site | 'new' | null>(null);
  const active = sites.filter((s) => s.status === 'active');
  const closed = sites.filter((s) => s.status === 'closed');

  if (editing) {
    return (
      <Shell title={editing === 'new' ? 'פתיחת אתר חדש' : `עריכת ${editing.name}`} back="/admin/sites/" pmOnly>
        <SiteEditor site={editing === 'new' ? null : editing} onDone={async () => { await reload(); setEditing(null); }} />
      </Shell>
    );
  }

  return (
    <Shell title="אתרים" back="/admin/" pmOnly>
      <button className="btn-primary w-full py-4" onClick={() => setEditing('new')}>＋ פתיחת אתר חדש</button>
      <h2 className="px-1 text-sm font-bold text-slate-500">פעילים ({active.length})</h2>
      {active.map((s) => <SiteRow key={s.id} s={s} onEdit={() => setEditing(s)} />)}
      {closed.length > 0 && <h2 className="px-1 pt-2 text-sm font-bold text-slate-500">ארכיון – אתרים סגורים ({closed.length})</h2>}
      {closed.map((s) => <SiteRow key={s.id} s={s} onEdit={() => setEditing(s)} />)}
    </Shell>
  );
}

function SiteRow({ s, onEdit }: { s: Site; onEdit: () => void }) {
  return (
    <button className="card flex w-full items-center gap-3 text-right" onClick={onEdit}>
      <SiteThumb site={s} size={48} />
      <div className="flex-1">
        <div className="font-bold">{s.name}</div>
        <div className="text-sm text-slate-500">{[s.address, s.city].filter(Boolean).join(', ')}{s.start_date && ` · התחלה ${fmtDate(s.start_date)}`}</div>
      </div>
      {s.status === 'closed' ? <Badge>סגור {s.closed_at && fmtDate(s.closed_at.slice(0, 10))}</Badge> : <Badge color="green">פעיל</Badge>}
    </button>
  );
}

function ListEditor({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setText('');
  };
  return (
    <div>
      <label className="label">{label}</label>
      <div className="mb-2 flex flex-wrap gap-2">
        {value.map((v) => (
          <span key={v} className="chip flex items-center gap-1 py-1.5">
            {v}
            <button type="button" className="text-slate-400" onClick={() => onChange(value.filter((x) => x !== v))}>✕</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="הוסף…"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" className="btn-secondary" onClick={add}>הוסף</button>
      </div>
    </div>
  );
}

function SiteEditor({ site, onDone }: { site: Site | null; onDone: () => void }) {
  const [name, setName] = useState(site?.name || '');
  const [address, setAddress] = useState(site?.address || '');
  const [city, setCity] = useState(site?.city || 'רחובות');
  const [startDate, setStartDate] = useState(site?.start_date || todayIL());
  const [floors, setFloors] = useState<string[]>(site?.floors || []);
  const [elements, setElements] = useState<string[]>(site?.elements || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (site) return;
    supabase.from('app_settings').select('key,value').in('key', ['default_floors', 'default_elements']).then(({ data }) => {
      for (const d of data || []) {
        if (d.key === 'default_floors') setFloors(d.value as string[]);
        if (d.key === 'default_elements') setElements(d.value as string[]);
      }
    });
  }, [site]);

  async function save() {
    if (!name.trim()) { setError('צריך שם לאתר'); return; }
    setBusy(true);
    const row = { name: name.trim(), address: address.trim() || null, city: city.trim() || null, start_date: startDate || null, floors, elements };
    const { error } = site
      ? await supabase.from('sites').update(row).eq('id', site.id)
      : await supabase.from('sites').insert(row);
    setBusy(false);
    if (error) setError(errorText(error)); else onDone();
  }

  async function setStatus(status: 'active' | 'closed') {
    if (!site) return;
    const msg = status === 'closed'
      ? `לסגור את ${site.name}?\nאי אפשר יהיה לדווח בו, אבל כל ההיסטוריה והדוחות יישארו זמינים. אפשר לפתוח מחדש.`
      : `לפתוח מחדש את ${site.name}?`;
    if (!window.confirm(msg)) return;
    const { error } = await supabase.from('sites').update(
      status === 'closed' ? { status, closed_at: new Date().toISOString(), end_date: todayIL() } : { status, closed_at: null, end_date: null },
    ).eq('id', site.id);
    if (error) setError(errorText(error)); else onDone();
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div><label className="label">שם האתר *</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="לדוגמה: הרצל 20" /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label">כתובת</label><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
          <div><label className="label">עיר</label><input className="input" value={city} onChange={(e) => setCity(e.target.value)} /></div>
        </div>
        <div><label className="label">תאריך התחלה</label><input type="date" dir="ltr" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
      </div>
      <div className="card">
        {site ? <SiteImageEditor site={site} /> : <div className="text-sm text-slate-500">🖼️ תמונת הדמיה של הבניין – אפשר להוסיף אחרי פתיחת האתר.</div>}
      </div>
      <div className="card space-y-4">
        <ListEditor label="קומות" value={floors} onChange={setFloors} />
        <ListEditor label="אלמנטים" value={elements} onChange={setElements} />
      </div>
      <ErrorBox error={error} />
      <button className="btn-primary w-full py-4" disabled={busy} onClick={save}>{site ? 'שמור' : 'פתח אתר'}</button>
      {site && (site.status === 'active'
        ? <button className="btn-secondary w-full text-red-600" onClick={() => setStatus('closed')}>סגור אתר (העבר לארכיון)</button>
        : <button className="btn-secondary w-full" onClick={() => setStatus('active')}>פתח את האתר מחדש</button>)}
    </div>
  );
}
