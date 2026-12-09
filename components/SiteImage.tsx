'use client';

import { useEffect, useRef, useState } from 'react';
import { removeSiteImage, siteImageUrls, uploadSiteImage } from '@/lib/files';
import { errorText, supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import type { Site } from '@/lib/types';

/** תמונה ממוזערת של האתר (הדמיה), או אימוג'י אם אין תמונה */
export function SiteThumb({ site, size = 64 }: { site: Site; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!site.image_path) { setUrl(null); return; }
    let live = true;
    siteImageUrls([site.image_path]).then((u) => { if (live) setUrl(u[site.image_path!] || null); });
    return () => { live = false; };
  }, [site.image_path]);

  const box = { width: size, height: size };
  if (!url) {
    return <span style={box} className="flex shrink-0 items-center justify-center rounded-xl bg-slate-100 text-3xl">🏢</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={site.name} style={box} className="shrink-0 rounded-xl object-cover shadow-sm" />;
}

/** בעריכת אתר: הוספה / החלפה / הסרה של תמונת ההדמיה. נשמר מיד. */
export function SiteImageEditor({ site: initial }: { site: Site }) {
  const { reload, sites } = useSession();
  // אחרי העלאה הרשימה מתרעננת – לוקחים את הגרסה העדכנית של האתר
  const site = sites.find((s) => s.id === initial.id) || initial;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const path = await uploadSiteImage(site.id, file);
      const { error } = await supabase.from('sites').update({ image_path: path }).eq('id', site.id);
      if (error) throw error;
      if (site.image_path) await removeSiteImage(site.image_path);
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    if (!site.image_path || !window.confirm('להסיר את התמונה של האתר?')) return;
    setBusy(true);
    const { error } = await supabase.from('sites').update({ image_path: null }).eq('id', site.id);
    if (error) setError(errorText(error)); else { await removeSiteImage(site.image_path); await reload(); }
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <div className="label">תמונת הדמיה של הבניין</div>
      <div className="flex items-center gap-3">
        <SiteThumb site={site} size={88} />
        <div className="flex flex-1 flex-col gap-2">
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'מעלה…' : site.image_path ? '🖼️ החלף תמונה' : '🖼️ הוסף תמונה'}
          </button>
          {site.image_path && !busy && (
            <button type="button" className="text-sm text-red-600 underline" onClick={remove}>הסר תמונה</button>
          )}
        </div>
      </div>
      {error && <div className="text-sm text-red-600">{error}</div>}
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}
