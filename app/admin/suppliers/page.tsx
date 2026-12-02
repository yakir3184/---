'use client';

import { useEffect, useState } from 'react';
import { useSession, usePeople } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { findSimilar } from '@/lib/fuzzy';
import type { Supplier } from '@/lib/types';
import { Badge, Empty, ErrorBox, Shell, Toast } from '@/components/ui';

export default function SuppliersPage() {
  const { suppliers, types, reloadSuppliers, loading } = useSession();
  const people = usePeople();
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    supabase.from('events').select('supplier_id').not('supplier_id', 'is', null).is('deleted_at', null).then(({ data }) => {
      const c: Record<string, number> = {};
      for (const e of data || []) c[e.supplier_id] = (c[e.supplier_id] || 0) + 1;
      setCounts(c);
    });
  }, [loading, suppliers]);

  const typeLabel = Object.fromEntries(types.map((t) => [t.key, t.label]));
  const pending = suppliers.filter((s) => s.status === 'pending');
  const approved = suppliers.filter((s) => s.status === 'approved'
    && (!search || s.name.includes(search)) && (!cat || s.categories.includes(cat)));

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 1500); };

  if (editing) {
    return (
      <Shell title={editing === 'new' ? 'ספק חדש' : editing.name} back="/admin/suppliers/" pmOnly>
        <SupplierEditor supplier={editing === 'new' ? null : editing}
          onDone={async () => { await reloadSuppliers(); setEditing(null); flash('✓ נשמר'); }} />
      </Shell>
    );
  }

  return (
    <Shell title="ספקים" back="/admin/" pmOnly>
      <Toast text={toast} />
      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold text-amber-700">ספקים חדשים ממתינים לאישור ({pending.length})</h2>
          {pending.map((s) => (
            <PendingSupplier key={s.id} s={s} all={suppliers.filter((x) => x.status === 'approved')}
              by={people[s.created_by || '']} count={counts[s.id] || 0} typeLabel={typeLabel}
              onDone={async (msg) => { await reloadSuppliers(); flash(msg); }} />
          ))}
        </section>
      )}

      <button className="btn-primary w-full" onClick={() => setEditing('new')}>＋ הוסף ספק</button>
      <div className="grid grid-cols-2 gap-2">
        <input className="input" placeholder="🔍 חיפוש" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">כל הקטגוריות</option>
          {types.filter((t) => t.has_supplier).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        {approved.map((s) => (
          <button key={s.id} className="card flex w-full items-center gap-2 py-3 text-right" onClick={() => setEditing(s)}>
            <div className="flex-1">
              <div className="font-bold">{s.name} {!s.active && <Badge>לא פעיל</Badge>}</div>
              <div className="text-xs text-slate-500">{s.categories.map((c) => typeLabel[c] || c).join(' · ')}{s.default_unit && ` · ${s.default_unit}`}</div>
            </div>
            <span className="text-xs text-slate-400">{counts[s.id] || 0} דיווחים</span>
          </button>
        ))}
        {approved.length === 0 && <Empty>לא נמצאו ספקים</Empty>}
      </div>
    </Shell>
  );
}

function PendingSupplier({ s, all, by, count, typeLabel, onDone }: {
  s: Supplier; all: Supplier[]; by?: string; count: number; typeLabel: Record<string, string>; onDone: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'view' | 'rename' | 'merge'>('view');
  const [name, setName] = useState(s.name);
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const similar = findSimilar(s.name, all, 4);

  async function approve(newName?: string) {
    const { error } = await supabase.from('suppliers').update({ status: 'approved', ...(newName ? { name: newName.trim() } : {}) }).eq('id', s.id);
    if (error) setError(errorText(error)); else onDone('✓ הספק אושר ונוסף לרשימה');
  }
  async function merge(into: string) {
    const { error } = await supabase.rpc('merge_supplier', { p_from: s.id, p_into: into });
    if (error) setError(errorText(error)); else onDone(`✓ אוחד. ${count} דיווחים הועברו`);
  }

  return (
    <div className="card space-y-3 border-2 border-amber-300">
      <div>
        <div className="text-lg font-bold">{s.name}</div>
        <div className="text-xs text-slate-500">
          {s.categories.map((c) => typeLabel[c] || c).join(', ')} · {by || ''} · {fmtDateTime(s.created_at)} · {count} דיווחים
        </div>
      </div>
      {similar.length > 0 && mode === 'view' && (
        <div className="rounded-lg bg-amber-50 p-2 text-sm">
          <span className="font-semibold">אולי זה: </span>
          {similar.map((x) => (
            <button key={x.id} className="chip ms-1 py-1 text-sm" onClick={() => window.confirm(`לאחד את "${s.name}" עם "${x.name}"?`) && merge(x.id)}>
              {x.name}
            </button>
          ))}
        </div>
      )}
      {mode === 'view' && (
        <div className="grid grid-cols-3 gap-2">
          <button className="btn-primary px-2 text-sm" onClick={() => approve()}>✓ אשר</button>
          <button className="btn-secondary px-2 text-sm" onClick={() => setMode('merge')}>🔗 אחד</button>
          <button className="btn-secondary px-2 text-sm" onClick={() => setMode('rename')}>✏️ תקן שם</button>
        </div>
      )}
      {mode === 'rename' && (
        <div className="space-y-2">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" onClick={() => approve(name)}>תקן ואשר</button>
            <button className="btn-ghost" onClick={() => setMode('view')}>ביטול</button>
          </div>
        </div>
      )}
      {mode === 'merge' && (
        <div className="space-y-2">
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">לאחד עם…</option>
            {similar.map((x) => <option key={x.id} value={x.id}>★ {x.name}</option>)}
            {all.filter((x) => !similar.includes(x)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" disabled={!target} onClick={() => merge(target)}>אחד</button>
            <button className="btn-ghost" onClick={() => setMode('view')}>ביטול</button>
          </div>
          <p className="text-xs text-slate-500">כל הדיווחים של &quot;{s.name}&quot; יעברו לספק שתבחר.</p>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function SupplierEditor({ supplier, onDone }: { supplier: Supplier | null; onDone: () => void }) {
  const { types } = useSession();
  const [name, setName] = useState(supplier?.name || '');
  const [cats, setCats] = useState<string[]>(supplier?.categories || []);
  const [unit, setUnit] = useState(supplier?.default_unit || '');
  const [phone, setPhone] = useState(supplier?.phone || '');
  const [active, setActive] = useState(supplier?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) { setError('צריך שם'); return; }
    const row = { name: name.trim(), categories: cats, default_unit: unit.trim() || null, phone: phone.trim() || null, active };
    const { error } = supplier
      ? await supabase.from('suppliers').update(row).eq('id', supplier.id)
      : await supabase.from('suppliers').insert({ ...row, status: 'approved' });
    if (error) setError(errorText(error)); else onDone();
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div><label className="label">שם אחיד *</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label">יחידת ברירת מחדל</label><input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder='מ"ק / ק"ג / משטחים' /></div>
          <div><label className="label">טלפון</label><input className="input" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
      </div>
      <div className="card">
        <label className="label">קטגוריות (באילו דיווחים הוא יופיע)</label>
        <div className="flex flex-wrap gap-2">
          {types.filter((t) => t.has_supplier).map((t) => {
            const on = cats.includes(t.key);
            return (
              <button key={t.key} className={`chip ${on ? 'chip-on' : ''}`}
                onClick={() => setCats(on ? cats.filter((c) => c !== t.key) : [...cats, t.key])}>
                {t.icon} {t.label}
              </button>
            );
          })}
        </div>
      </div>
      <label className="card flex items-center gap-3">
        <input type="checkbox" className="h-6 w-6 accent-brand" checked={active} onChange={(e) => setActive(e.target.checked)} />
        <span className="font-semibold">ספק פעיל</span>
      </label>
      <ErrorBox error={error} />
      <button className="btn-primary w-full py-4" onClick={save}>שמור</button>
    </div>
  );
}
