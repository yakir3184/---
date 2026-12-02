'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import type { Notification } from '@/lib/types';
import { Empty, Shell, Spinner } from '@/components/ui';

export default function NotificationsPage() {
  const [list, setList] = useState<Notification[] | null>(null);

  useEffect(() => {
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)
      .then(async ({ data }) => {
        setList((data as Notification[]) || []);
        const unread = (data || []).filter((n) => !n.read_at).map((n) => n.id);
        if (unread.length) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', unread);
      });
  }, []);

  return (
    <Shell title="התראות" back="/">
      {list === null ? <Spinner /> : list.length === 0 ? <Empty>אין התראות</Empty> : (
        <div className="space-y-2">
          {list.map((n) => (
            <Link key={n.id} href={n.link || '#'} className={`card block py-3 ${!n.read_at ? 'border-r-4 border-brand' : ''}`}>
              <div className="font-bold">{n.title}</div>
              {n.body && <div className="text-slate-700">{n.body}</div>}
              <div className="text-xs text-slate-400">{fmtDateTime(n.created_at)}</div>
            </Link>
          ))}
        </div>
      )}
    </Shell>
  );
}
