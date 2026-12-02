'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { ErrorBox } from '@/components/ui';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(errorText(error));
    else router.replace('/');
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-5">
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-xl font-bold">בחירת סיסמה חדשה</h1>
        <input className="input" type="password" minLength={6} required value={password} dir="ltr"
          onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy}>שמור סיסמה</button>
      </form>
    </div>
  );
}
