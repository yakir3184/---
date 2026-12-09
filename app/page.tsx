'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { todayIL } from '@/lib/dates';
import { Badge, Empty, Shell } from '@/components/ui';
import { SiteThumb } from '@/components/SiteImage';

export default function Home() {
  const { profile, sites, isPM, reportSites, canReport, signOut, loading } = useSession();
  const [closed, setClosed] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});

  const mySites = sites.filter((s) => s.status === 'active' && canReport(s.id));
  const archive = sites.filter((s) => s.status === 'closed' || (!canReport(s.id) && s.status === 'active'));

  useEffect(() => {
    if (loading || !sites.length) return;
    const today = todayIL();
    supabase.from('day_closures').select('site_id,kind').eq('work_date', today).then(({ data }) =>
      setClosed(Object.fromEntries((data || []).map((d) => [d.site_id, d.kind]))));
    supabase.from('events').select('site_id').eq('work_date', today).is('deleted_at', null).then(({ data }) => {
      const c: Record<string, number> = {};
      for (const e of data || []) c[e.site_id] = (c[e.site_id] || 0) + 1;
      setCounts(c);
    });
  }, [loading, sites]);

  return (
    <Shell title="יומן עבודה" subtitle={profile ? `שלום ${profile.full_name}` : undefined}>
      {isPM && (
        <Link href="/admin/" className="card flex items-center gap-3 border-2 border-brand/20">
          <span className="text-3xl">📊</span>
          <div className="flex-1">
            <div className="text-lg font-bold">מסך מנהל פרויקט</div>
            <div className="text-sm text-slate-500">כל האתרים, אישורים, ספקים ודוחות</div>
          </div>
          <span className="text-slate-400">←</span>
        </Link>
      )}

      <h2 className="px-1 pt-2 text-sm font-bold text-slate-500">האתרים שלי</h2>
      {mySites.length === 0 && <Empty>עדיין אין לך אתרים פעילים. מנהל הפרויקט צריך לתת לך גישה.</Empty>}
      <div className="space-y-3">
        {mySites.map((s) => (
          <Link key={s.id} href={`/site/?id=${s.id}`} className="card flex items-center gap-3 active:bg-slate-50">
            <SiteThumb site={s} />
            <div className="flex-1">
              <div className="text-xl font-bold">{s.name}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {closed[s.id] === 'closed' && <Badge color="green">✓ היום נסגר</Badge>}
                {closed[s.id] === 'site_closed' && <Badge color="slate">אתר סגור היום</Badge>}
                {!closed[s.id] && <Badge color="amber">יום פתוח</Badge>}
                <Badge color="blue">{counts[s.id] || 0} דיווחים היום</Badge>
              </div>
            </div>
            <span className="text-slate-400">←</span>
          </Link>
        ))}
      </div>

      {!isPM && mySites.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <Link href="/incidents/" className="card flex items-center gap-2 py-3 font-bold"><span className="text-2xl">⚠️</span> חריגים</Link>
          <Link href="/samples/" className="card flex items-center gap-2 py-3 font-bold"><span className="text-2xl">🧪</span> דגימות</Link>
        </div>
      )}

      {reportSites.length > 0 && !isPM && (
        <div className="grid grid-cols-2 gap-2">
          <Link href="/summary/" className="card flex items-center gap-2 py-3 font-bold"><span className="text-2xl">📊</span> סיכומים</Link>
          <Link href="/reports/" className="card flex items-center gap-2 py-3 font-bold"><span className="text-2xl">📑</span> דוחות</Link>
        </div>
      )}

      {archive.length > 0 && (
        <details className="pt-2">
          <summary className="cursor-pointer px-1 text-sm font-bold text-slate-500">אתרים לצפייה בלבד / ארכיון ({archive.length})</summary>
          <div className="mt-2 space-y-2">
            {archive.map((s) => (
              <Link key={s.id} href={`/site/?id=${s.id}`} className="card flex items-center gap-3 py-3">
                <span className="flex-1 font-semibold">{s.name}</span>
                {s.status === 'closed' ? <Badge>סגור</Badge> : <Badge color="blue">צפייה</Badge>}
              </Link>
            ))}
          </div>
        </details>
      )}

      <button className="btn-ghost w-full text-sm text-slate-500" onClick={() => signOut()}>יציאה מהחשבון</button>
    </Shell>
  );
}
