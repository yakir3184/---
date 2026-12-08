'use client';

import Link from 'next/link';
import type { Incident } from '@/lib/types';
import { categoryIcon, categoryLabel, STATUS_COLORS, STATUS_LABELS } from '@/lib/incidents';
import { fmtDate } from '@/lib/dates';
import { fmtQty } from '@/lib/quantity';
import { Badge } from './ui';

export function IncidentCard({ i, siteName, supplierName }: { i: Incident; siteName?: string; supplierName?: string }) {
  return (
    <Link href={`/incident/?id=${i.id}`} className={`card flex gap-3 py-3 active:bg-slate-50 ${i.status !== 'closed' ? 'border-r-4 border-red-400' : ''}`}>
      <div className="text-2xl leading-8">{categoryIcon(i.category)}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <div className="truncate font-bold">
            {categoryLabel(i.category)}
            {supplierName && <span className="font-normal text-slate-600"> · {supplierName}</span>}
          </div>
          <div className="shrink-0 text-xs text-slate-500">{fmtDate(i.work_date)}</div>
        </div>
        <div className="line-clamp-2 text-sm text-slate-700">{i.description}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <Badge color={STATUS_COLORS[i.status]}>{STATUS_LABELS[i.status]}</Badge>
          {siteName && <Badge>{siteName}</Badge>}
          {i.est_cost != null && <Badge color="blue">₪{fmtQty(i.est_cost)}</Badge>}
          {i.auto_reason && <Badge color="slate">🤖 אוטומטי</Badge>}
          {i.status === 'closed' && i.resolution && <span className="truncate text-xs text-green-700">✓ {i.resolution}</span>}
        </div>
      </div>
    </Link>
  );
}
