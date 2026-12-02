'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { todayIL } from './dates';
import type { DaySection, EventType, Profile, ReportAccess, Site, SiteAccess, Supplier } from './types';

interface Ctx {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  isPM: boolean;
  isActive: boolean;
  sites: Site[];                 // כל האתרים שהמשתמש יכול לראות
  reportSites: Site[];           // אתרים שמותר לו לראות בהם דוחות
  canReport: (siteId: string) => boolean;
  canExport: (siteId: string) => boolean;
  types: EventType[];
  typeMap: Record<string, EventType>;
  sections: DaySection[];
  suppliers: Supplier[];
  reload: () => Promise<void>;
  reloadSuppliers: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [access, setAccess] = useState<SiteAccess[]>([]);
  const [reportAccess, setReportAccess] = useState<ReportAccess[]>([]);
  const [types, setTypes] = useState<EventType[]>([]);
  const [sections, setSections] = useState<DaySection[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const reloadSuppliers = useCallback(async () => {
    const { data } = await supabase.from('suppliers').select('*').neq('status', 'merged').order('name');
    setSuppliers((data as Supplier[]) || []);
  }, []);

  const loadAll = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setSites([]);
      setLoading(false);
      return;
    }
    const uid = s.user.id;
    const { data: p } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile(p as Profile | null);
    if (p?.status === 'active') {
      const [st, sa, ra, et, ds] = await Promise.all([
        supabase.from('sites').select('*').order('name'),
        supabase.from('site_access').select('*').eq('user_id', uid),
        supabase.from('report_access').select('*').eq('user_id', uid),
        supabase.from('event_types').select('*').order('sort'),
        supabase.from('day_sections').select('*').order('sort'),
      ]);
      setSites((st.data as Site[]) || []);
      setAccess((sa.data as SiteAccess[]) || []);
      setReportAccess((ra.data as ReportAccess[]) || []);
      setTypes((et.data as EventType[]) || []);
      setSections((ds.data as DaySection[]) || []);
      await reloadSuppliers();
    }
    setLoading(false);
  }, [reloadSuppliers]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      loadAll(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        setLoading(true);
        loadAll(s);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadAll]);

  const value = useMemo<Ctx>(() => {
    const isPM = !!profile && profile.status === 'active' && (profile.role === 'pm' || profile.role === 'admin');
    const today = todayIL();
    const activeAccess = (siteId: string) =>
      access.some((a) => a.site_id === siteId
        && (!a.valid_from || a.valid_from <= today)
        && (!a.valid_until || a.valid_until >= today));
    const canView = (siteId: string) => isPM || reportAccess.some((r) => r.site_id === null || r.site_id === siteId);
    return {
      loading,
      session,
      profile,
      isPM,
      isActive: profile?.status === 'active',
      sites,
      reportSites: sites.filter((s) => canView(s.id)),
      canReport: (siteId) => {
        const site = sites.find((s) => s.id === siteId);
        return !!site && site.status === 'active' && (isPM || activeAccess(siteId));
      },
      canExport: (siteId) => isPM || reportAccess.some((r) => r.can_export && (r.site_id === null || r.site_id === siteId)),
      types: types.filter((t) => t.active),
      typeMap: Object.fromEntries(types.map((t) => [t.key, t])),
      sections,
      suppliers,
      reload: () => loadAll(session),
      reloadSuppliers,
      signOut: async () => { await supabase.auth.signOut(); },
    };
  }, [loading, session, profile, sites, access, reportAccess, types, sections, suppliers, loadAll, reloadSuppliers]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): Ctx {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside provider');
  return c;
}

/** שמות המשתמשים (לתצוגת "מי דיווח") */
export function usePeople(): Record<string, string> {
  const [people, setPeople] = useState<Record<string, string>>({});
  useEffect(() => {
    supabase.from('people').select('id,full_name').then(({ data }) => {
      setPeople(Object.fromEntries((data || []).map((p: { id: string; full_name: string }) => [p.id, p.full_name])));
    });
  }, []);
  return people;
}
