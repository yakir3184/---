'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { fmtDate, todayIL } from '@/lib/dates';
import type { DayClosure, EventRow, SampleResult } from '@/lib/types';
import { isDue } from '@/components/SampleResults';
import { Badge, Shell } from '@/components/ui';

interface SiteStat { events: number; missingDocs: number; incidents?: number; closure?: DayClosure['kind'] }

export default function AdminHome() {
  const { sites, loading, isPM } = useSession();
  const [stats, setStats] = useState<Record<string, SiteStat>>({});
  const [pendingUsers, setPendingUsers] = useState(0);
  const [pendingSuppliers, setPendingSuppliers] = useState(0);
  const [missingDocs, setMissingDocs] = useState(0);
  const [openIncidents, setOpenIncidents] = useState(0);
  const [dueSamples, setDueSamples] = useState(0);
  const today = todayIL();

  useEffect(() => {
    if (loading || !isPM) return;
    (async () => {
      // בדיקה אוטומטית: אירועים בלי תעודה יותר מ-48 שעות נפתחים כחריג
      await supabase.rpc('run_auto_checks');
      const [ev, cl, pu, ps, md, inc, smp, sres] = await Promise.all([
        supabase.from('events').select('site_id,doc_required,has_doc').eq('work_date', today).is('deleted_at', null),
        supabase.from('day_closures').select('site_id,kind').eq('work_date', today),
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('suppliers').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('events').select('id', { count: 'exact', head: true }).eq('doc_required', true).eq('has_doc', false).is('deleted_at', null),
        supabase.from('incidents').select('site_id').neq('status', 'closed'),
        supabase.from('events').select('*').eq('type_key', 'concrete_sample').is('deleted_at', null),
        supabase.from('sample_results').select('*'),
      ]);
      const s: Record<string, SiteStat> = {};
      for (const e of ev.data || []) {
        const x = (s[e.site_id] ||= { events: 0, missingDocs: 0 });
        x.events++;
        if (e.doc_required && !e.has_doc) x.missingDocs++;
      }
      for (const c of cl.data || []) (s[c.site_id] ||= { events: 0, missingDocs: 0 }).closure = c.kind;
      for (const i of inc.data || []) {
        const x = (s[i.site_id] ||= { events: 0, missingDocs: 0 });
        x.incidents = (x.incidents || 0) + 1;
      }
      setOpenIncidents(inc.data?.length || 0);
      const results = (sres.data as SampleResult[]) || [];
      setDueSamples(((smp.data as EventRow[]) || []).filter((e) => {
        const rs = results.filter((r) => r.event_id === e.id);
        return isDue(e, rs, 7) || isDue(e, rs, 28);
      }).length);
      setStats(s);
      setPendingUsers(pu.count || 0);
      setPendingSuppliers(ps.count || 0);
      setMissingDocs(md.count || 0);
    })();
  }, [loading, isPM, today]);

  const active = sites.filter((s) => s.status === 'active');

  return (
    <Shell title="מנהל פרויקט" subtitle={`מבט היום · ${fmtDate(today)}`} back="/" pmOnly>
      {(pendingUsers > 0 || pendingSuppliers > 0) && (
        <div className="space-y-2">
          {pendingUsers > 0 && (
            <Link href="/admin/users/" className="card flex items-center gap-3 border-2 border-amber-300 bg-amber-50 py-3">
              <span className="text-2xl">👤</span>
              <span className="flex-1 font-bold">{pendingUsers} משתמשים ממתינים לאישור</span>
              <span>←</span>
            </Link>
          )}
          {pendingSuppliers > 0 && (
            <Link href="/admin/suppliers/" className="card flex items-center gap-3 border-2 border-amber-300 bg-amber-50 py-3">
              <span className="text-2xl">🏷️</span>
              <span className="flex-1 font-bold">{pendingSuppliers} ספקים חדשים ממתינים לאישור</span>
              <span>←</span>
            </Link>
          )}
        </div>
      )}

      <h2 className="px-1 text-sm font-bold text-slate-500">האתרים היום</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {active.map((site) => {
          const st = stats[site.id] || { events: 0, missingDocs: 0 };
          const state = st.closure === 'closed' ? { t: '🔒 יום נסגר', c: 'green' as const }
            : st.closure === 'site_closed' ? { t: '🚧 אתר סגור היום', c: 'slate' as const }
            : st.events > 0 ? { t: 'יום פתוח', c: 'amber' as const }
            : { t: 'לא דווח', c: 'red' as const };
          return (
            <Link key={site.id} href={`/site/?id=${site.id}`} className="card space-y-2 active:bg-slate-50">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold">{site.name}</span>
                <Badge color={state.c}>{state.t}</Badge>
              </div>
              <div className="flex gap-2 text-sm">
                <Badge color="blue">{st.events} אירועים</Badge>
                {st.missingDocs > 0 && <Badge color="red">{st.missingDocs} תעודות חסרות</Badge>}
                {(st.incidents || 0) > 0 && <Badge color="red">⚠️ {st.incidents} חריגים פתוחים</Badge>}
              </div>
            </Link>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2 pt-2">
        <Tile href="/incidents/" icon="⚠️" label="חריגים" badge={openIncidents || undefined} />
        <Tile href="/admin/missing-docs/" icon="📄" label="תעודות חסרות" badge={missingDocs || undefined} />
        <Tile href="/samples/" icon="🧪" label="דגימות בטון" badge={dueSamples || undefined} />
        <Tile href="/summary/" icon="📊" label="סיכומים" />
        <Tile href="/reports/" icon="📑" label="דוחות ויצוא" />
        <Tile href="/admin/users/" icon="👥" label="משתמשים והרשאות" badge={pendingUsers || undefined} />
        <Tile href="/admin/sites/" icon="🏢" label="אתרים" />
        <Tile href="/admin/suppliers/" icon="🏷️" label="ספקים" badge={pendingSuppliers || undefined} />
        <Tile href="/admin/audit/" icon="🕓" label="יומן שינויים" />
      </div>
    </Shell>
  );
}

function Tile({ href, icon, label, badge }: { href: string; icon: string; label: string; badge?: number }) {
  return (
    <Link href={href} className="card relative flex flex-col items-center gap-1 py-5 text-center active:bg-slate-50">
      <span className="text-3xl">{icon}</span>
      <span className="font-semibold">{label}</span>
      {badge !== undefined && <span className="absolute left-2 top-2 rounded-full bg-red-500 px-2 text-sm font-bold text-white">{badge}</span>}
    </Link>
  );
}
