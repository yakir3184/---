'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { usePeople } from '@/lib/session';
import { fmtDateTime } from '@/lib/dates';
import { actionLabel, AuditRow, diff } from '@/lib/audit';
import { useNameResolver } from './AuditList';

/** היסטוריית השינויים של רשומה אחת (למנהל הפרויקט) */
export function AuditHistory({ table, rowId }: { table: string; rowId: string }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const people = usePeople();
  const names = useNameResolver();
  useEffect(() => {
    supabase.from('audit_log').select('*').eq('table_name', table).eq('row_id', rowId).order('changed_at')
      .then(({ data }) => setRows((data as AuditRow[]) || []));
  }, [table, rowId]);
  if (!rows || rows.length === 0) return null;
  return (
    <details className="card">
      <summary className="cursor-pointer font-bold">🕓 היסטוריית שינויים ({rows.length})</summary>
      <ol className="mt-3 space-y-3">
        {rows.map((r) => {
          const changes = r.action === 'UPDATE' ? diff(r, names) : [];
          return (
            <li key={r.id} className="border-r-2 border-slate-200 pr-3 text-sm">
              <div><b>{actionLabel(r)}</b> · {people[r.changed_by || ''] || 'המערכת'} · {fmtDateTime(r.changed_at)}</div>
              {changes.map((c, i) => (
                <div key={i} className="text-slate-600">
                  {c.field}: <span className="text-red-600 line-through">{c.before}</span> ← <span className="text-green-700">{c.after}</span>
                </div>
              ))}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
