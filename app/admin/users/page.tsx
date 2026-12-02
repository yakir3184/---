'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { errorText, supabase } from '@/lib/supabase';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import type { Profile, ReportAccess, Role, SiteAccess } from '@/lib/types';
import { Badge, ErrorBox, Shell, Spinner, Toast } from '@/components/ui';

const STATUS: Record<string, { label: string; color: 'amber' | 'green' | 'red' | 'slate' }> = {
  pending: { label: 'ממתין לאישור', color: 'amber' },
  active: { label: 'פעיל', color: 'green' },
  rejected: { label: 'נדחה', color: 'slate' },
  blocked: { label: 'חסום', color: 'red' },
};
const ROLES: Record<Role, string> = { foreman: 'מנהל עבודה', pm: 'מנהל פרויקט', admin: 'מנהל מערכת' };

export default function UsersPage() {
  const { profile: me, loading } = useSession();
  const [users, setUsers] = useState<Profile[] | null>(null);
  const [access, setAccess] = useState<SiteAccess[]>([]);
  const [reports, setReports] = useState<ReportAccess[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, a, r] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('site_access').select('*'),
      supabase.from('report_access').select('*'),
    ]);
    setUsers((u.data as Profile[]) || []);
    setAccess((a.data as SiteAccess[]) || []);
    setReports((r.data as ReportAccess[]) || []);
  }, []);
  useEffect(() => { if (!loading) load(); }, [load, loading]);

  const order = ['pending', 'active', 'blocked', 'rejected'];
  const sorted = (users || []).slice().sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  return (
    <Shell title="משתמשים והרשאות" back="/admin/" pmOnly>
      {users === null ? <Spinner /> : sorted.map((u) => (
        <div key={u.id} className={`card ${u.status === 'pending' ? 'border-2 border-amber-300' : ''}`}>
          <button className="flex w-full items-center gap-3 text-right" onClick={() => setOpen(open === u.id ? null : u.id)}>
            <div className="flex-1">
              <div className="font-bold">{u.full_name || '(ללא שם)'} {u.id === me?.id && <span className="text-xs text-slate-400">(אני)</span>}</div>
              <div className="text-sm text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>{u.phone} {u.email}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge color={STATUS[u.status].color}>{STATUS[u.status].label}</Badge>
                {u.status === 'active' && <Badge color="blue">{ROLES[u.role]}</Badge>}
                {access.filter((a) => a.user_id === u.id).length > 0 && u.role === 'foreman' && (
                  <Badge>{access.filter((a) => a.user_id === u.id).length} אתרים</Badge>
                )}
              </div>
            </div>
            <span className="text-slate-400">{open === u.id ? '▲' : '▼'}</span>
          </button>
          {open === u.id && (
            <UserEditor user={u} access={access.filter((a) => a.user_id === u.id)} reports={reports.filter((r) => r.user_id === u.id)}
              isMe={u.id === me?.id} onDone={() => { load(); }} />
          )}
        </div>
      ))}
    </Shell>
  );
}

type ReportLevel = 'none' | 'view' | 'export';

function UserEditor({ user, access, reports, isMe, onDone }: {
  user: Profile; access: SiteAccess[]; reports: ReportAccess[]; isMe: boolean; onDone: () => void;
}) {
  const { sites } = useSession();
  const [role, setRole] = useState<Role>(user.role);
  const [siteSel, setSiteSel] = useState<Record<string, { on: boolean; until: string }>>(() =>
    Object.fromEntries(sites.map((s) => {
      const a = access.find((x) => x.site_id === s.id);
      return [s.id, { on: !!a, until: a?.valid_until || '' }];
    })));
  const initialLevel: ReportLevel = reports.length === 0 ? 'none' : reports.some((r) => r.can_export) ? 'export' : 'view';
  const [level, setLevel] = useState<ReportLevel>(initialLevel);
  const [reportAll, setReportAll] = useState(reports.length === 0 || reports.some((r) => r.site_id === null));
  const [reportSites, setReportSites] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(reports.filter((r) => r.site_id).map((r) => [r.site_id!, true])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function setStatus(status: Profile['status']) {
    if (isMe) return;
    const { error } = await supabase.from('profiles').update({ status }).eq('id', user.id);
    if (error) setError(errorText(error)); else onDone();
  }

  async function save(approve = false) {
    setBusy(true);
    setError(null);
    try {
      const upd: Partial<Profile> = { role };
      if (approve) upd.status = 'active';
      let r = await supabase.from('profiles').update(upd).eq('id', user.id);
      if (r.error) throw r.error;

      // גישה לאתרים
      const wanted = Object.entries(siteSel).filter(([, v]) => v.on);
      const toDelete = access.filter((a) => !siteSel[a.site_id]?.on).map((a) => a.id);
      if (toDelete.length) {
        r = await supabase.from('site_access').delete().in('id', toDelete);
        if (r.error) throw r.error;
      }
      if (wanted.length) {
        r = await supabase.from('site_access').upsert(
          wanted.map(([site_id, v]) => ({ user_id: user.id, site_id, valid_until: v.until || null })),
          { onConflict: 'user_id,site_id' });
        if (r.error) throw r.error;
      }

      // הרשאת דוחות
      r = await supabase.from('report_access').delete().eq('user_id', user.id);
      if (r.error) throw r.error;
      if (level !== 'none') {
        const rows: { user_id: string; site_id: string | null; can_export: boolean }[] = reportAll
          ? [{ user_id: user.id, site_id: null, can_export: level === 'export' }]
          : Object.entries(reportSites).filter(([, on]) => on).map(([site_id]) => ({ user_id: user.id, site_id, can_export: level === 'export' }));
        if (rows.length) {
          r = await supabase.from('report_access').insert(rows);
          if (r.error) throw r.error;
        }
      }
      setToast('✓ נשמר');
      setTimeout(() => setToast(null), 1200);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const activeSites = sites.filter((s) => s.status === 'active');

  return (
    <div className="mt-3 space-y-4 border-t pt-3">
      <Toast text={toast} />
      <div className="text-xs text-slate-400">נרשם: {fmtDateTime(user.created_at)}</div>

      <div>
        <label className="label">תפקיד</label>
        <div className="flex flex-wrap gap-2">
          {(['foreman', 'pm'] as Role[]).map((r) => (
            <button key={r} className={`chip ${role === r ? 'chip-on' : ''}`} disabled={isMe} onClick={() => setRole(r)}>{ROLES[r]}</button>
          ))}
        </div>
      </div>

      {role === 'foreman' && (
        <div>
          <label className="label">אתרים שהוא יכול לדווח בהם</label>
          <div className="space-y-2">
            {activeSites.map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2">
                  <input type="checkbox" className="h-6 w-6 accent-brand" checked={siteSel[s.id]?.on || false}
                    onChange={(e) => setSiteSel((x) => ({ ...x, [s.id]: { on: e.target.checked, until: x[s.id]?.until || '' } }))} />
                  <span className="font-semibold">{s.name}</span>
                </label>
                {siteSel[s.id]?.on && (
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    עד
                    <input type="date" className="rounded-lg border px-2 py-1 text-sm" dir="ltr" value={siteSel[s.id].until}
                      onChange={(e) => setSiteSel((x) => ({ ...x, [s.id]: { on: true, until: e.target.value } }))} />
                  </label>
                )}
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">&quot;עד&quot; – למחליף בזמן חופשה. הגישה נסגרת לבד אחרי התאריך. ריק = ללא הגבלה.</p>
          {access.some((a) => a.valid_until) && (
            <p className="text-xs text-slate-500">
              {access.filter((a) => a.valid_until).map((a) => `${sites.find((s) => s.id === a.site_id)?.name} עד ${fmtDate(a.valid_until)}`).join(' · ')}
            </p>
          )}
        </div>
      )}

      {role === 'foreman' && (
        <div>
          <label className="label">דוחות וסיכומים</label>
          <div className="flex flex-wrap gap-2">
            {([['none', 'אין גישה'], ['view', 'צפייה'], ['export', 'צפייה + יצוא']] as [ReportLevel, string][]).map(([k, l]) => (
              <button key={k} className={`chip ${level === k ? 'chip-on' : ''}`} onClick={() => setLevel(k)}>{l}</button>
            ))}
          </div>
          {level !== 'none' && (
            <div className="mt-2 space-y-1 rounded-xl bg-slate-50 p-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-5 w-5 accent-brand" checked={reportAll} onChange={(e) => setReportAll(e.target.checked)} />
                כל האתרים
              </label>
              {!reportAll && sites.map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input type="checkbox" className="h-5 w-5 accent-brand" checked={!!reportSites[s.id]}
                    onChange={(e) => setReportSites((x) => ({ ...x, [s.id]: e.target.checked }))} />
                  {s.name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      <ErrorBox error={error} />

      {user.status === 'pending' ? (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary" disabled={busy} onClick={() => save(true)}>✓ אשר</button>
          <button className="btn-secondary text-red-600" onClick={() => setStatus('rejected')}>✕ דחה</button>
        </div>
      ) : (
        <div className="space-y-2">
          <button className="btn-primary w-full" disabled={busy} onClick={() => save(false)}>שמור שינויים</button>
          {!isMe && (user.status === 'active'
            ? <button className="btn-secondary w-full text-red-600" onClick={() => window.confirm('לחסום את המשתמש?') && setStatus('blocked')}>⛔ חסום משתמש</button>
            : <button className="btn-secondary w-full" onClick={() => save(true)}>החזר לפעילות</button>)}
        </div>
      )}
    </div>
  );
}
