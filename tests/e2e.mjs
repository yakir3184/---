// בדיקה מקצה לקצה בדפדפן של טלפון, מול Supabase מקומי ואתר סטטי מקומי.
// הרצה: npm run build && npm run test:e2e
import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

// Playwright מותקן גלובלית בסביבת הבדיקה (NODE_PATH)
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const OUT = process.env.SHOTS || 'test-results';
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });
const sql = (q) => execSync(`psql "${DB}" -tAc ${JSON.stringify(q)}`).toString().trim();

const run = Date.now();
const pmEmail = `pm${run}@test.local`;
sql(`update app_settings set value = '["${pmEmail}"]' where key='bootstrap_pm_emails'`);

const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'out'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

const browser = await chromium.launch();
const phone = devices['iPhone 13'];
let step = 0;
const shot = async (page, name) => page.screenshot({ path: path.join(OUT, `${String(++step).padStart(2, '0')}-${name}.png`), fullPage: true });

async function signup(ctx, email, name) {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login/`);
  await p.getByRole('button', { name: 'הרשמה' }).first().click();
  await p.locator('input[autocomplete=name]').fill(name);
  await p.locator('input[autocomplete=tel]').fill('050-1234567');
  await p.locator('input[type=email]').fill(email);
  await p.locator('input[type=password]').fill('Test-123456');
  await p.locator('form button.btn-primary').click();
  return p;
}

try {
  // ---------- מנהל פרויקט נרשם ----------
  const pmCtx = await browser.newContext({ ...phone, locale: 'he-IL', acceptDownloads: true });
  const pm = await signup(pmCtx, pmEmail, 'יקיר מנהל');
  await pm.getByText('מסך מנהל פרויקט').waitFor();
  await shot(pm, 'pm-home');

  // ---------- מנהל עבודה נרשם וממתין ----------
  const fmCtx = await browser.newContext({ ...phone, locale: 'he-IL' });
  await fmCtx.grantPermissions([]);
  const fmEmail = `fm${run}@test.local`;
  const fm = await signup(fmCtx, fmEmail, 'משה מנהל עבודה');
  await fm.getByRole('heading', { name: 'ממתין לאישור' }).waitFor();
  await shot(fm, 'foreman-pending');

  // ---------- מנהל הפרויקט מאשר ובוחר אתר ----------
  await pm.goto(`${BASE}/admin/`);
  await pm.getByText('משתמשים ממתינים לאישור').waitFor();
  await shot(pm, 'pm-dashboard');
  await pm.getByText('משתמשים ממתינים לאישור').click();
  await pm.getByText('משה מנהל עבודה').click();
  await pm.locator('label').filter({ hasText: 'מוהליבר 3' }).locator('input[type=checkbox]').check();
  await shot(pm, 'pm-approve-user');
  await pm.getByRole('button', { name: '✓ אשר' }).click();
  await pm.getByText('פעיל').first().waitFor();

  // ---------- מנהל הפרויקט מוסיף תמונת הדמיה לאתר ----------
  const render = path.join(OUT, 'render.png');
  await pm.screenshot({ path: render });
  await pm.goto(`${BASE}/admin/sites/`);
  await pm.getByRole('button', { name: /מוהליבר 3/ }).click();
  await pm.locator('input[type=file][accept="image/*"]').setInputFiles(render);
  await pm.getByRole('button', { name: /החלף תמונה/ }).waitFor();
  await pm.locator('img[alt="מוהליבר 3"]').waitFor();
  await shot(pm, 'site-image-editor');
  console.log('✔ PM added a rendering image to a site');

  // ---------- מנהל העבודה מדווח בטון עם תעודה ----------
  await fm.getByRole('button', { name: 'בדוק שוב' }).click();
  await fm.getByText('האתרים שלי').waitFor();
  await fm.locator('img[alt="מוהליבר 3"]').waitFor();
  await shot(fm, 'foreman-home');
  const t0 = Date.now();
  await fm.getByText('מוהליבר 3').click();
  await fm.getByText('דיווח חדש').waitFor();
  await shot(fm, 'site-page');
  await fm.getByRole('link', { name: /בטון$/ }).first().click();
  await fm.getByRole('button', { name: 'רדימיקס' }).click();
  await fm.locator('input[inputmode=decimal]').first().fill('12');
  await fm.getByRole('button', { name: 'ב-30' }).click();
  await fm.getByRole('button', { name: 'תקרה' }).click();
  await fm.getByRole('button', { name: '2', exact: true }).click();
  // צילום תעודה (בבדיקה: קובץ תמונה)
  const img = path.join(OUT, 'doc.png');
  await fm.screenshot({ path: img });
  await fm.locator('input[type=file][capture]').first().setInputFiles(img);
  await shot(fm, 'concrete-form');
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText('מה דווח היום').waitFor();
  await fm.getByText('📄 תעודה').waitFor();
  console.log(`✔ concrete report with doc photo: ${((Date.now() - t0) / 1000).toFixed(1)}s of automated clicks`);
  await shot(fm, 'site-after-report');

  // ---------- ספק חופשי ----------
  await fm.getByRole('link', { name: /משאבת בטון/ }).click();
  await fm.getByRole('button', { name: /ספק אחר/ }).click();
  await fm.getByPlaceholder('שם הספק').fill('אל מאצרי');
  await fm.getByText('התכוונת ל…?').waitFor();
  await shot(fm, 'free-supplier-suggestion');
  await fm.locator('input[inputmode=decimal]').first().fill('20');
  fm.once('dialog', (d) => d.accept()); // שמירה בלי אישור שאיבה
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText('ספק חדש – ממתין לאישור').waitFor();
  console.log('✔ free-text supplier saved immediately as pending');

  // ---------- אספקה: כמה פריטים בדיווח אחד ----------
  await fm.getByRole('link', { name: /אספקת חומרים/ }).click();
  await fm.getByRole('button', { name: 'סרסור' }).click();
  await fm.locator('input:not([inputmode]):not([type])').first().fill('בלוק פומיס');
  await fm.locator('input[inputmode=decimal]').first().fill('2');
  await fm.getByRole('button', { name: 'משטחים' }).first().click();
  await fm.getByRole('button', { name: '＋ פריט נוסף' }).click();
  await fm.locator('input:not([inputmode]):not([type])').nth(1).fill('שומשום');
  await fm.locator('input[inputmode=decimal]').nth(1).fill('4');
  await fm.getByRole('button', { name: 'בלות' }).nth(1).click();
  await shot(fm, 'supply-two-items');
  fm.once('dialog', (d) => d.accept());
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText(/בלוק פומיס · 2 משטחים/).waitFor();
  console.log('✔ supply: two items in one report');

  // ---------- קבלני משנה: כמה קבלנים בדיווח אחד ----------
  await fm.getByRole('link', { name: /קבלני משנה/ }).click();
  await fm.getByRole('button', { name: 'דוראר' }).first().click();
  await fm.locator('input[inputmode=decimal]').first().fill('5');
  await fm.getByRole('button', { name: '＋ קבלן נוסף' }).click();
  await fm.getByRole('button', { name: 'נאיף' }).nth(1).click();
  await fm.locator('input[inputmode=decimal]').nth(1).fill('3');
  await shot(fm, 'subcontractors');
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText(/דוראר · 5 עובדים/).waitFor();
  console.log('✔ subcontractors: two contractors in one report');

  // ---------- כלי צמ"ה: פטיש רק למיני, מטאטא רק לבובקט ----------
  await fm.getByRole('link', { name: /כלי צמ"ה/ }).click();
  await fm.getByRole('button', { name: 'מצרפי' }).click();
  await fm.getByRole('button', { name: 'מיני קטן' }).click();
  await fm.getByRole('button', { name: 'פטיש' }).waitFor();
  assert.equal(await fm.getByRole('button', { name: 'מטאטא' }).count(), 0);
  await fm.getByRole('button', { name: 'פטיש' }).click();
  await fm.getByRole('button', { name: '＋ כלי נוסף' }).click();
  await fm.getByRole('button', { name: 'בובקט זחל' }).nth(1).click();
  await fm.getByRole('button', { name: 'מטאטא' }).waitFor();
  assert.equal(await fm.getByRole('button', { name: 'פטיש' }).count(), 1);
  await fm.getByRole('button', { name: 'חצי יום' }).nth(1).click();
  await shot(fm, 'equipment');
  fm.once('dialog', (d) => d.accept());
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText(/מיני קטן · פטיש/).waitFor();
  console.log('✔ equipment: several machines, hammer/broom only with the right machine');

  // ---------- סרי לנקה: לא לפני 07:00, סיום מעוגל לרבע שעה ----------
  await fm.getByRole('link', { name: /סרי לנקה/ }).click();
  await fm.getByRole('button', { name: 'גונה' }).click();
  await fm.locator('input[type=time]').nth(0).fill('06:40');
  await fm.locator('input[type=time]').nth(1).fill('15:25');
  await shot(fm, 'srilanka');
  await fm.getByRole('button', { name: 'שמור דיווח' }).click();
  await fm.getByText(/גונה/).first().waitFor();
  const sri = sql(`select data->>'start_time' || '-' || (data->>'end_time') || '-' || (data->>'end_time_actual') from events where type_key='srilanka' order by created_at desc limit 1`);
  assert.equal(sri, '07:00-15:30-15:25');
  console.log('✔ Sri Lanka hours: 06:40 counted as 07:00, 15:25 rounded to 15:30');

  // ---------- סגירת יום ----------
  await fm.getByRole('link', { name: /סגירת יום/ }).click();
  await fm.getByText('לטפל או לאשר במודע').waitFor();
  const closeBtn = fm.getByRole('button', { name: '🔒 סגור יום' });
  assert.equal(await closeBtn.isDisabled(), true, 'close must be disabled with unmarked sections');
  await shot(fm, 'close-day-before');
  for (const b of await fm.getByRole('button', { name: 'אין היום' }).all()) await b.click();
  for (const c of await fm.locator('input[type=checkbox]').all()) await c.check();
  await fm.locator('textarea').first().fill('יציקת קירות קומה 3');
  assert.equal(await closeBtn.isDisabled(), false);
  await shot(fm, 'close-day-ready');
  await closeBtn.click();
  await fm.getByText('היום נסגר').first().waitFor();
  console.log('✔ day cannot be closed until every section is marked; then closes');
  await shot(fm, 'site-closed-day');

  // ---------- מנהל פרויקט: איחוד ספק ----------
  await pm.goto(`${BASE}/admin/suppliers/`);
  await pm.getByText('ספקים חדשים ממתינים לאישור').waitFor();
  await shot(pm, 'pm-pending-supplier');
  pm.once('dialog', (d) => d.accept());
  await pm.locator('.chip', { hasText: 'אלמצרי' }).first().click();
  await pm.getByText(/אוחד/).waitFor();
  console.log('✔ PM merged free supplier into existing one');

  // ---------- דוח ויצוא אקסל ----------
  await pm.goto(`${BASE}/reports/`);
  await pm.locator('summary', { hasText: 'רדימיקס' }).waitFor();
  await shot(pm, 'reports');
  const [download] = await Promise.all([pm.waitForEvent('download'), pm.getByRole('button', { name: /יצוא לאקסל/ }).click()]);
  const xlsx = path.join(OUT, 'monthly.xlsx');
  await download.saveAs(xlsx);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsx);
  const names = wb.worksheets.map((w) => w.name);
  assert.ok(names.includes('רדימיקס') && names.includes('אלמצרי') && names.includes('דוראר') && names.includes('נאיף'), names.join(','));
  const sarsur = wb.getWorksheet('סרסור').getSheetValues().filter((r) => r && (r[7] === 'בלוק פומיס' || r[7] === 'שומשום'));
  assert.equal(sarsur.length, 2, 'each supply item is its own row');
  const ws = wb.getWorksheet('רדימיקס');
  assert.equal(ws.views[0].rightToLeft, true);
  const totalRow = ws.getSheetValues().find((r) => r && r[1] === 'סה"כ');
  assert.equal(totalRow[8], 12);
  console.log('✔ Excel export: sheet per supplier, RTL, totals', names.join(' | '));

  // ---------- זכור אותי ----------
  for (const remember of [true, false]) {
    const c1 = await browser.newContext({ ...phone, locale: 'he-IL' });
    const p1 = await c1.newPage();
    await p1.goto(`${BASE}/login/`);
    await p1.locator('input[type=email]').fill(fmEmail);
    await p1.locator('input[type=password]').fill('Test-123456');
    if (!remember) await p1.getByRole('checkbox').uncheck();
    await p1.locator('form').getByRole('button', { name: 'כניסה' }).click();
    await p1.getByText('האתרים שלי').waitFor();
    if (remember) await shot(p1, 'logged-in');
    // סוגרים את האפליקציה ופותחים מחדש (זיכרון קבוע נשאר, זיכרון זמני נמחק)
    const state = await c1.storageState();
    await c1.close();
    const c2 = await browser.newContext({ ...phone, locale: 'he-IL', storageState: state });
    const p2 = await c2.newPage();
    await p2.goto(`${BASE}/`);
    if (remember) {
      await p2.getByText('האתרים שלי').waitFor();
      await p2.goto(`${BASE}/login/`);
    } else {
      await p2.waitForURL(/\/login\//);
    }
    await c2.close();
    console.log(remember ? '✔ remember me: still logged in after reopening' : '✔ without remember me: logged out after reopening');
  }

  // ---------- משתמש חסום ----------
  console.log('\nE2E passed. Screenshots in', OUT);
} catch (e) {
  console.error('✘ E2E failed:', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
