import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { call, ensureService, isRunning, stopService } from './client.js';
import { addToDesktop, desktopDirs } from './desktop-config.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function link() {
  let shown;
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    const { state, qr } = await call('control:qr');
    if (state === 'connected') return;
    if (state === 'needs_link') await call('control:link');
    if (qr && qr !== shown) {
      shown = qr;
      console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
      console.log('בטלפון: וואטסאפ > הגדרות > מכשירים מקושרים > קישור מכשיר, וסרוק את הקוד.');
      console.log('הקוד מתחלף כל כמה שניות. סרוק תמיד את האחרון.\n');
    }
    await sleep(1000);
  }
  throw new Error('החיבור לא הושלם תוך 5 דקות. בדוק את האינטרנט והרץ שוב: npm run setup');
}

const commands = {
  async setup() {
    await stopService(); // So that an update of the code takes effect.
    await ensureService();
    console.log('מתחבר לוואטסאפ...\n');
    await link();
    console.log('✓ וואטסאפ מחובר. ההיסטוריה האחרונה תסתנכרן ברקע בדקות הקרובות.\n');

    const script = fileURLToPath(new URL('./mcp.js', import.meta.url));
    const env = Object.fromEntries(['WHATSAPP_CLAUDE_DIR', 'WHATSAPP_CLAUDE_PORT'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
    const entry = { command: process.execPath, args: [script], ...(Object.keys(env).length && { env }) };
    const dirs = desktopDirs();
    for (const dir of dirs) {
      try {
        console.log(`✓ נוסף ל-Claude Desktop: ${addToDesktop(dir, entry)}`);
      } catch (err) {
        console.log(`לא הצלחתי לעדכן את ההגדרות של Claude Desktop (${err.message}). הוסף ידנית תחת mcpServers:`);
        console.log(JSON.stringify({ whatsapp: entry }, null, 2));
      }
    }
    if (dirs.length) console.log('  סגור את Claude Desktop לגמרי (Quit) ופתח אותו מחדש.');
    else console.log('Claude Desktop לא נמצא במחשב. התקן אותו והרץ שוב npm run setup.');
    console.log(`\nלשימוש ב-Claude Code:\n  claude mcp add --scope user whatsapp -- "${process.execPath}" "${script}"`);
  },

  async status() {
    console.log(await isRunning() ? await call('status') : 'השירות לא פועל. הוא יעלה לבד כשקלוד ייפתח וישתמש בו.');
  },

  async stop() {
    console.log(await stopService() ? 'השירות נעצר.' : 'השירות לא היה פעיל.');
  },

  async unlink() {
    await ensureService();
    for (let i = 0; i < 20 && (await call('status')).state === 'connecting'; i++) await sleep(1000);
    await call('control:unlink');
    await stopService();
    console.log('המכשיר נותק מוואטסאפ. ההודעות שנשמרו במחשב נשארו בתיקייה .whatsapp-claude בתיקיית הבית, ואפשר למחוק אותה.');
  },
};

const name = process.argv[2] || 'setup';
try {
  if (!commands[name]) throw new Error(`פקודה לא מוכרת: ${name}`);
  await commands[name]();
} catch (err) {
  console.error(`שגיאה: ${err.message}`);
  process.exitCode = 1;
}
