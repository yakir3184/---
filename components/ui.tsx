'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export function Spinner({ label = 'טוען…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-500">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-brand" />
      <span>{label}</span>
    </div>
  );
}

function Bell() {
  const [count, setCount] = useState(0);
  const { session } = useSession();
  useEffect(() => {
    if (!session) return;
    const load = () =>
      supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
        .then(({ count }) => setCount(count || 0));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [session]);
  return (
    <Link href="/notifications/" className="relative flex h-10 w-10 items-center justify-center rounded-full text-xl active:bg-white/10" aria-label="התראות">
      🔔
      {count > 0 && (
        <span className="absolute -top-0.5 -left-0.5 min-w-5 rounded-full bg-red-500 px-1 text-center text-xs font-bold leading-5 text-white">{count}</span>
      )}
    </Link>
  );
}

/** מסגרת עמוד: כותרת עליונה + בדיקת הרשאה */
/** לוגו החברה בקטן בראש כל דף (הקובץ: public/logo.png). אם אין קובץ – לא מוצג כלום */
function Logo() {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" alt="לוגו" className="h-9 w-auto max-w-24 shrink-0 rounded bg-white/95 object-contain p-0.5" onError={() => setOk(false)} />;
}

export function Shell({
  title, subtitle, back, children, pmOnly, footer,
}: {
  title: string;
  subtitle?: string;
  back?: string | boolean;
  children: React.ReactNode;
  pmOnly?: boolean;
  footer?: React.ReactNode;
}) {
  const { loading, session, profile, isPM } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace('/login/');
    else if (profile && profile.status !== 'active') router.replace('/pending/');
  }, [loading, session, profile, router]);

  let body: React.ReactNode = children;
  if (loading || !session || !profile || profile.status !== 'active') body = <Spinner />;
  else if (pmOnly && !isPM) body = <div className="card text-center">העמוד הזה מיועד למנהל הפרויקט בלבד.</div>;

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="sticky top-0 z-20 bg-brand text-white shadow" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-14 items-center gap-2 px-3">
          {back && (
            <button
              onClick={() => (typeof back === 'string' ? router.push(back) : router.back())}
              className="flex h-10 w-10 items-center justify-center rounded-full text-2xl active:bg-white/10"
              aria-label="חזרה"
            >
              →
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold leading-tight">{title}</h1>
            {subtitle && <div className="truncate text-xs text-white/80">{subtitle}</div>}
          </div>
          {session && profile?.status === 'active' && <Bell />}
          <Logo />
        </div>
      </header>
      <main className="flex-1 space-y-4 p-3 pb-44">{body}</main>
      {footer && !loading && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-2xl border-t border-slate-200 bg-white/95 px-3 pt-3 backdrop-blur">
          {footer}
        </div>
      )}
    </div>
  );
}

export function Badge({ children, color = 'slate' }: { children: React.ReactNode; color?: 'slate' | 'red' | 'green' | 'amber' | 'blue' }) {
  const c = {
    slate: 'bg-slate-100 text-slate-700',
    red: 'bg-red-100 text-red-700',
    green: 'bg-green-100 text-green-700',
    amber: 'bg-amber-100 text-amber-800',
    blue: 'bg-blue-100 text-blue-700',
  }[color];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{error}</div>;
}

export function Toast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="fixed inset-x-0 top-20 z-50 flex justify-center px-4">
      <div className="rounded-xl bg-slate-900 px-4 py-3 text-white shadow-lg">{text}</div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-500">{children}</div>;
}
