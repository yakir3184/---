'use client';

import Link from 'next/link';
import { useCallback } from 'react';
import { useSession } from '@/lib/session';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { actionLabel, AuditRow, diff, rowLink, showValue, TABLE_LABELS } from '@/lib/audit';
import { categoryLabel, STATUS_LABELS } from '@/lib/incidents';
import { Badge } from './ui';

/** מתרגם מזהים לשמות (ספק, אתר, סוג דיווח…) */
export function useNameResolver() {
  const { suppliers, sites, typeMap } = useSession();
  return useCallback((field: string, v: unknown): string | undefined => {
    if (v === null || v === undefined || v === '') return undefined;
    if (field === 'supplier_id' || field === 'merged_into') return suppliers.find((s) => s.id === v)?.name;
    if (field === 'site_id') return sites.find((s) => s.id === v)?.name;
    if (field === 'type_key') return typeMap[String(v)]?.label;
    if (field === 'category') return categoryLabel(String(v));
    if (field === 'status' && String(v) in STATUS_LABELS) return STATUS_LABELS[v as keyof typeof STATUS_LABELS];
    if (field === 'result') return v === 'pass' ? 'עבר' : v === 'fail' ? 'נכשל' : undefined;
    if (field === 'deleted_at' || field.endsWith('_date')) return fmtDate(String(v));
    return undefined;
  }, [suppliers, sites, typeMap]);
}

function summary(r: AuditRow, names: ReturnType<typeof useNameResolver>): string {
  const d = (r.new_data || r.old_data || {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (d.type_key) parts.push(names('type_key', d.type_key) || String(d.type_key));
  if (d.category) parts.push(names('category', d.category) || '');
  if (d.supplier_id) parts.push(names('supplier_id', d.supplier_id) || '');
  if (d.name) parts.push(String(d.name));
  if (d.full_name) parts.push(String(d.full_name));
  if (d.site_id) parts.push(names('site_id', d.site_id) || '');
  if (d.work_date) parts.push(fmtDate(String(d.work_date)));
  if (r.table_name === 'sample_results') parts.push(`${d.age_days} יום – ${names('result', d.result)}`);
  if (r.table_name === 'app_settings') parts.push(String(d.key));
  return parts.filter(Boolean).join(' · ');
}

export function AuditList({ rows, people }: { rows: AuditRow[]; people: Record<string, string> }) {
  const names = useNameResolver();
  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const changes = r.action === 'UPDATE' ? diff(r, names) : [];
        const link = rowLink(r);
        const act = actionLabel(r);
        const reason = r.table_name === 'events' ? (r.new_data?.amendment_reason as string | undefined) : undefined;
        const body = (
          <div className="card space-y-1 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge color={act === 'נוצר' ? 'green' : act === 'נמחק' ? 'red' : act === 'תוקן' ? 'blue' : 'amber'}>{act}</Badge>
              <b>{TABLE_LABELS[r.table_name] || r.table_name}</b>
              <span className="text-slate-600">{summary(r, names)}</span>
            </div>
            <div className="text-xs text-slate-500">{people[r.changed_by || ''] || 'המערכת'} · {fmtDateTime(r.changed_at)}</div>
            {reason && act !== 'נוצר' && <div className="text-blue-700">סיבה: {reason}</div>}
            {changes.slice(0, 6).map((c, i) => (
              <div key={i} className="text-slate-600">
                {c.field}: <span className="text-red-600 line-through">{c.before}</span> ← <span className="text-green-700">{c.after}</span>
              </div>
            ))}
            {changes.length > 6 && <div className="text-xs text-slate-400">ועוד {changes.length - 6} שינויים</div>}
            {r.action === 'UPDATE' && changes.length === 0 && r.table_name === 'app_settings' && (
              <div className="text-slate-600">{showValue(r.new_data?.value)}</div>
            )}
          </div>
        );
        return link ? <Link key={r.id} href={link} className="block active:opacity-80">{body}</Link> : <div key={r.id}>{body}</div>;
      })}
    </div>
  );
}
