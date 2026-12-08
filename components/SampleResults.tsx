'use client';

import { useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { addDays, fmtDate, todayIL } from '@/lib/dates';
import type { EventRow, SampleResult } from '@/lib/types';

/** תאריך היציקה של דגימה (אם לא מולא – תאריך הדיווח) */
export function pourDate(e: EventRow): string {
  const d = e.data.pour_date;
  return typeof d === 'string' && d ? d : e.work_date;
}

export function dueDate(e: EventRow, age: 7 | 28): string {
  return addDays(pourDate(e), age);
}

/** האם מחכים לתוצאה שכבר הגיע זמנה */
export function isDue(e: EventRow, results: SampleResult[], age: 7 | 28): boolean {
  return !results.some((r) => r.age_days === age) && dueDate(e, age) <= todayIL();
}

/** כפתורי עבר / נכשל לבדיקת 7 ו-28 יום */
export function SampleResultsBox({
  e, results, canEdit, onChanged,
}: {
  e: EventRow;
  results: SampleResult[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [strength, setStrength] = useState<Record<number, string>>({});

  async function save(age: 7 | 28, result: 'pass' | 'fail') {
    if (result === 'fail' && !window.confirm(`לסמן שבדיקת ${age} יום נכשלה?\nייפתח חריג "בדיקה נכשלה" ומנהל הפרויקט יקבל התראה.`)) return;
    setBusy(true);
    setError(null);
    const s = strength[age]?.trim();
    const { error } = await supabase.from('sample_results').upsert(
      { event_id: e.id, site_id: e.site_id, age_days: age, result, strength: s ? Number(s) : null },
      { onConflict: 'event_id,age_days' },
    );
    setBusy(false);
    if (error) setError(errorText(error)); else onChanged();
  }

  return (
    <div className="space-y-2">
      {([7, 28] as const).map((age) => {
        const r = results.find((x) => x.age_days === age);
        const due = dueDate(e, age);
        const late = !r && due <= todayIL();
        return (
          <div key={age} className={`rounded-xl p-3 ${r ? (r.result === 'pass' ? 'bg-green-50' : 'bg-red-50') : late ? 'bg-amber-50' : 'bg-slate-50'}`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold">בדיקת {age} יום</div>
                <div className="text-xs text-slate-500">
                  {r ? <>{r.result === 'pass' ? '✅ עבר' : '❌ נכשל'}{r.strength != null && ` · חוזק ${r.strength}`}</>
                    : late ? `⏰ הגיע הזמן (${fmtDate(due)})` : `בתאריך ${fmtDate(due)}`}
                </div>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-2">
                  <button className={`chip px-3 py-2 ${r?.result === 'pass' ? 'chip-on' : ''}`} disabled={busy} onClick={() => save(age, 'pass')}>✅ עבר</button>
                  <button className={`chip px-3 py-2 ${r?.result === 'fail' ? 'border-red-600 bg-red-600 text-white' : ''}`} disabled={busy} onClick={() => save(age, 'fail')}>❌ נכשל</button>
                </div>
              )}
            </div>
            {canEdit && !r && (
              <input className="input mt-2 py-2" inputMode="decimal" dir="rtl" placeholder="חוזק שנמדד (לא חובה)"
                value={strength[age] || ''} onChange={(ev) => setStrength((s) => ({ ...s, [age]: ev.target.value.replace(/[^\d.]/g, '') }))} />
            )}
          </div>
        );
      })}
      {error && <div className="rounded-xl bg-red-50 p-2 text-sm text-red-700">{error}</div>}
    </div>
  );
}
