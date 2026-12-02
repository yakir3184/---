'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSession } from '@/lib/session';
import { Spinner } from '@/components/ui';

export default function PendingPage() {
  const { loading, session, profile, reload, signOut } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace('/login/');
    else if (profile?.status === 'active') router.replace('/');
  }, [loading, session, profile, router]);

  if (loading || !profile) return <Spinner />;

  const blocked = profile.status === 'blocked' || profile.status === 'rejected';
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-5 text-center">
      <div className="text-6xl">{blocked ? '⛔' : '⏳'}</div>
      <h1 className="text-2xl font-bold">{blocked ? 'אין גישה' : 'ממתין לאישור'}</h1>
      <p className="text-slate-600">
        {blocked
          ? 'הגישה שלך לאפליקציה לא אושרה או נחסמה. לפרטים פנה למנהל הפרויקט.'
          : `שלום ${profile.full_name}, הבקשה שלך נשלחה למנהל הפרויקט. אחרי שהוא יאשר אותך ויבחר לך אתרים, תוכל להתחיל לדווח.`}
      </p>
      {!blocked && <button className="btn-primary" onClick={() => reload()}>בדוק שוב</button>}
      <button className="btn-ghost" onClick={() => signOut()}>יציאה</button>
    </div>
  );
}
