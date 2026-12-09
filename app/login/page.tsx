'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { errorText, lastEmail, setRememberMe, supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { ErrorBox } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const { session, profile, loading } = useSession();
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  // המייל של הכניסה הקודמת ממולא מראש
  useEffect(() => { const m = lastEmail(); if (m) setEmail((cur) => cur || m); }, []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && session && profile) router.replace(profile.status === 'active' ? '/' : '/pending/');
  }, [loading, session, profile, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setRememberMe(remember, email.trim());
      } else if (mode === 'signup') {
        if (!name.trim()) throw new Error('צריך למלא שם מלא');
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim(), phone: phone.trim() } },
        });
        if (error) throw error;
        setRememberMe(true, email.trim());
        if (!data.session) setInfo('נשלח אליך מייל לאימות הכתובת. אחרי האימות, היכנס עם המייל והסיסמה.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${location.origin}/reset-password/`,
        });
        if (error) throw error;
        setInfo('אם המייל רשום, נשלח אליו קישור לבחירת סיסמה חדשה.');
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-5">
      <div className="mb-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-blue.png" alt="שנהבחן יזמות ובנייה" className="mx-auto mb-4 h-28 w-auto" />
        <h1 className="text-2xl font-bold text-brand">יומן עבודה</h1>
        <p className="text-slate-500">דיווח מהשטח, במקום אחד</p>
      </div>

      {mode !== 'forgot' && (
        <div className="mb-4 grid grid-cols-2 rounded-xl bg-slate-200 p-1">
          {(['login', 'signup'] as const).map((m) => (
            <button key={m} onClick={() => { setMode(m); setError(null); setInfo(null); }}
              className={`rounded-lg py-2.5 font-semibold ${mode === m ? 'bg-white text-brand shadow' : 'text-slate-600'}`}>
              {m === 'login' ? 'כניסה' : 'הרשמה'}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="card space-y-4">
        {mode === 'signup' && (
          <>
            <div>
              <label className="label">שם מלא</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </div>
            <div>
              <label className="label">טלפון</label>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" dir="ltr" placeholder="050-0000000" />
            </div>
          </>
        )}
        <div>
          <label className="label">מייל</label>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} name="email" id="email" autoComplete={mode === 'forgot' ? 'email' : 'username'} dir="ltr" required />
        </div>
        {mode !== 'forgot' && (
          <div>
            <label className="label">סיסמה</label>
            <input className="input" type="password" name="password" id="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} dir="ltr" minLength={6} required />
            {mode === 'signup' && <p className="mt-1 text-xs text-slate-500">לפחות 6 תווים</p>}
          </div>
        )}
        {mode === 'login' && (
          <label className="flex items-center gap-3 py-1 text-base">
            <input type="checkbox" className="h-6 w-6 accent-brand" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>זכור אותי <span className="text-sm text-slate-500">(להישאר מחובר בטלפון הזה)</span></span>
          </label>
        )}
        <ErrorBox error={error} />
        {info && <div className="rounded-xl bg-green-50 p-3 text-green-800">{info}</div>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? 'רגע…' : mode === 'login' ? 'כניסה' : mode === 'signup' ? 'הרשמה' : 'שלח קישור'}
        </button>
        {mode === 'login' && (
          <button type="button" className="btn-ghost w-full text-sm" onClick={() => setMode('forgot')}>שכחתי סיסמה</button>
        )}
        {mode === 'forgot' && (
          <button type="button" className="btn-ghost w-full text-sm" onClick={() => setMode('login')}>חזרה לכניסה</button>
        )}
      </form>
      {mode === 'signup' && (
        <p className="mt-4 text-center text-sm text-slate-500">אחרי ההרשמה, מנהל הפרויקט צריך לאשר אותך ולבחור לך אתרים.</p>
      )}
    </div>
  );
}
