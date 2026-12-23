const escape = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const page = (title, body, refresh) => `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 17px/1.5 system-ui; max-width: 26rem; margin: 0 auto; padding: 2rem 1.25rem; }
  h1 { font-size: 1.5rem; }
  label { display: block; margin: 1rem 0 .25rem; font-weight: 600; }
  input { width: 100%; box-sizing: border-box; font: inherit; padding: .7rem; border: 1px solid #888; border-radius: .6rem; }
  button { width: 100%; margin-top: 1.25rem; font: inherit; font-weight: 600; padding: .8rem; border: 0; border-radius: .6rem; background: #0b6e4f; color: #fff; }
  .code { font: 700 2rem ui-monospace, monospace; letter-spacing: .12em; text-align: center; direction: ltr; margin: 1.5rem 0; user-select: all; -webkit-user-select: all; }
  .error { color: #c62828; font-weight: 600; } li { margin: .4rem 0; }
  @media (prefers-color-scheme: dark) { .error { color: #ff8a80; } }
</style></head><body><h1>${title}</h1>${body}</body></html>`;

const error = text => (text ? `<p class="error" role="alert">${escape(text)}</p>` : '');
const password = `<label for="p">סיסמת השרת</label>
  <input id="p" name="password" type="password" autocomplete="current-password" required>`;

export const loginPage = (id, message) => page('חיבור Claude לוואטסאפ', `${error(message)}
  <p>אחרי האישור, Claude יוכל לקרוא את הוואטסאפ שלך ולשלוח הודעות בשמך.</p>
  <form method="post" action="/approve"><input type="hidden" name="id" value="${escape(id)}">${password}
  <button>אישור החיבור</button></form>`);

export const linkForm = message => page('קישור וואטסאפ', `${error(message)}
  <form method="post" action="/link">${password}
  <label for="n">מספר הוואטסאפ שלך</label>
  <input id="n" name="phone" type="tel" autocomplete="tel" dir="ltr" placeholder="050-1234567" required>
  <button>קבלת קוד קישור</button></form>`);

export const codePage = code => page('הקוד שלך', `
  <p class="code">${escape(`${code.slice(0, 4)}-${code.slice(4)}`)}</p>
  <ol><li>פתח את וואטסאפ: הגדרות > מכשירים מקושרים > קישור מכשיר.</li>
  <li>בחר בקישור באמצעות מספר טלפון, במקום סריקת קוד.</li>
  <li>הקלד את הקוד וחזור לכאן. הדף מתעדכן לבד.</li></ol>`, 5);

export const donePage = () => page('וואטסאפ מחובר ✓', `
  <p>ההיסטוריה האחרונה מסתנכרנת בדקות הקרובות. עכשיו אפשר לחבר את Claude.</p>`);

export const messagePage = (title, text) => page(title, `<p>${escape(text)}</p><p><a href="/">לדף הקישור</a></p>`);
