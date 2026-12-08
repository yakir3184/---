'use client';

import Link from 'next/link';
import type { EventRow, EventType, Supplier } from '@/lib/types';
import { eventDescription, eventQuantity, eventReturned, fmtQty } from '@/lib/quantity';
import { fmtDate, fmtTime } from '@/lib/dates';
import { Badge } from './ui';
import { useSession } from '@/lib/session';

export function EventCard({
  e, type, supplier, reporter, showDate,
}: {
  e: EventRow;
  type?: EventType;
  supplier?: Supplier;
  reporter?: string;
  showDate?: boolean;
}) {
  const { qty, unit } = eventQuantity(type, e);
  const returned = eventReturned(type, e);
  const { suppliers } = useSession();
  const desc = eventDescription(type, e, (id) => suppliers.find((s) => s.id === id)?.name);
  return (
    <Link href={`/event/?id=${e.id}`} className="card flex gap-3 py-3 active:bg-slate-50">
      <div className="text-2xl leading-8">{type?.icon || '•'}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <div className="truncate font-bold">
            {type?.label}
            {supplier && <span className="font-normal text-slate-600"> · {supplier.name}</span>}
          </div>
          <div className="shrink-0 text-xs text-slate-500" dir="ltr">
            {showDate && `${fmtDate(e.work_date)} `}{fmtTime(e.event_time)}
          </div>
        </div>
        {(qty !== null || desc) && (
          <div className="truncate text-sm text-slate-700">
            {qty !== null && <b>{fmtQty(qty)} {unit}</b>}
            {qty !== null && desc && ' · '}
            {desc}
          </div>
        )}
        {e.notes && <div className="truncate text-sm text-slate-500">💬 {e.notes}</div>}
        <div className="mt-1 flex flex-wrap gap-1">
          {e.doc_required && !e.has_doc && <Badge color="red">⚠️ חסרה תעודה</Badge>}
          {e.has_doc && <Badge color="green">📄 תעודה{e.doc_number ? ` ${e.doc_number}` : ''}</Badge>}
          {returned !== null && <Badge color="amber">הוחזר {fmtQty(returned)}</Badge>}
          {e.supplier_id && supplier?.status === 'pending' && <Badge color="amber">ספק חדש – ממתין לאישור</Badge>}
          {e.is_late && <Badge color="slate">דווח באיחור</Badge>}
          {e.is_amended && <Badge color="blue">תוקן</Badge>}
          {reporter && <span className="text-xs text-slate-400">{reporter}</span>}
        </div>
      </div>
    </Link>
  );
}
