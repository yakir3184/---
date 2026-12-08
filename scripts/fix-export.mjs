// תיקון לבאג ב-Next.js 16 באתר סטטי:
// הבנייה שומרת קבצי מעבר-מסך בשם  admin/users/__next.admin/users/__PAGE__.txt
// אבל האפליקציה מבקשת אותם בשם   admin/users/__next.admin.users.__PAGE__.txt
// בלי התיקון – מעבר בין מסכים מקבל "לא נמצא" (404) והמסך נשאר ריק.
// הסקריפט יוצר עותק בשם שהאפליקציה מחפשת. רץ אוטומטית בסוף npm run build.
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'out';
let copied = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full !== path.join(OUT, '_next')) walk(full);
      continue;
    }
    const rel = path.relative(OUT, full).split(path.sep).join('/');
    const i = rel.indexOf('__next.');
    if (i === -1) continue;
    const rest = rel.slice(i);
    if (!rest.includes('/')) continue; // כבר בשם הנכון
    const target = path.join(OUT, rel.slice(0, i) + rest.replace(/\//g, '.'));
    if (!fs.existsSync(target)) {
      fs.copyFileSync(full, target);
      copied++;
    }
  }
}

walk(OUT);
console.log(`fix-export: ${copied} קבצים הועתקו`);
