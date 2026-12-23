// The hosted version: one public process that Claude's cloud, and so the phone app, can reach.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import pino from 'pino';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AUTH_DIR, DB_FILE, ensureDataDir } from './config.js';
import { buildMcpServer } from './mcp-server.js';
import { OAuth, samePassword } from './oauth.js';
import { codePage, donePage, linkForm, loginPage, messagePage } from './pages.js';
import { Snapshots } from './snapshot.js';
import { Store } from './store.js';
import { createTools } from './tools.js';
import { WhatsApp } from './whatsapp.js';

/** International digits, reading a number that starts with one 0 as Israeli. Null if it is no phone number. */
export function normalizePhone(input) {
  const digits = String(input ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^0/, '972').replace(/^9720/, '972');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export function createApp({ store, whatsapp, password, baseUrl, logger }) {
  const resource = new URL('/mcp', baseUrl);
  const tools = createTools({ store, whatsapp, linkHelp: `Open ${new URL('/', baseUrl)} on the phone and link WhatsApp.` });
  const oauth = new OAuth({ db: store.db, password, resource, showLogin: (res, id) => res.send(loginPage(id)) });
  const tickets = new Map();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.send('ok'));
  app.use((_req, res, next) => {
    res.set({
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'strict-transport-security': 'max-age=31536000',
      'cache-control': 'no-store',
    });
    next();
  });
  app.use(mcpAuthRouter({ provider: oauth, issuerUrl: new URL(baseUrl), resourceServerUrl: resource, resourceName: 'WhatsApp' }));

  const form = [
    rateLimit({
      windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
      handler: (_req, res) => res.status(429).send(messagePage('יותר מדי ניסיונות', 'חכה רבע שעה ונסה שוב.')),
    }),
    express.urlencoded({ extended: false, limit: '4kb' }),
  ];

  app.post('/approve', ...form, (req, res) => {
    const { id, password: given } = req.body ?? {};
    if (!samePassword(given, password)) return res.status(403).send(loginPage(id ?? '', 'הסיסמה שגויה.'));
    const target = oauth.approve(id);
    if (!target) return res.status(400).send(messagePage('הבקשה פגה', 'חזור ל-Claude ולחץ שוב על חיבור.'));
    res.redirect(303, target);
  });

  app.get('/', (_req, res) => res.send(linkForm()));

  app.post('/link', ...form, async (req, res) => {
    const { password: given, phone } = req.body ?? {};
    if (!samePassword(given, password)) return res.status(403).send(linkForm('הסיסמה שגויה.'));
    const number = normalizePhone(phone);
    if (!number) return res.status(400).send(linkForm('מספר הטלפון לא תקין.'));
    if (whatsapp.state === 'connected') return res.send(donePage());
    try {
      const code = await whatsapp.pair(number);
      // The code page has an address of its own, so that it can refresh without the password.
      const ticket = randomBytes(24).toString('base64url');
      tickets.clear();
      tickets.set(ticket, code);
      res.redirect(303, `/link/${ticket}`);
    } catch (err) {
      logger.error({ err }, 'pairing failed');
      res.status(502).send(linkForm(`הקישור נכשל: ${err.message}`));
    }
  });

  app.get('/link/:ticket', (req, res) => {
    const code = tickets.get(req.params.ticket);
    if (!code) return res.status(404).send(messagePage('הקוד פג', 'בקש קוד חדש.'));
    if (whatsapp.state === 'connected') return res.send(donePage());
    if (whatsapp.state === 'needs_link') return res.send(messagePage('הקוד פג', 'בקש קוד חדש.'));
    res.send(codePage(code));
  });

  const auth = requireBearerAuth({
    verifier: oauth, expectedResource: resource, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
  });
  app.post('/mcp', auth, express.json({ limit: '1mb' }), async (req, res) => {
    // Stateless: each request gets its own server, so a restart does not break Claude's connection.
    const server = buildMcpServer(async (name, args) => {
      await whatsapp.settle();
      return tools[name](args);
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', auth, (_req, res) => res.status(405).set('allow', 'POST').end());

  app.use((err, _req, res, _next) => {
    logger.error({ err }, 'request failed');
    if (!res.headersSent) res.status(err.status || 500).send(messagePage('שגיאה', 'נסה שוב.'));
  });
  return app;
}

async function main() {
  const { SERVER_PASSWORD: password = '', PUBLIC_URL, RENDER_EXTERNAL_HOSTNAME, PORT = '10000', DATABASE_URL, DATA_KEY = '' } = process.env;
  const baseUrl = PUBLIC_URL || (RENDER_EXTERNAL_HOSTNAME && `https://${RENDER_EXTERNAL_HOSTNAME}`);
  if (password.length < 16) throw new Error('Set SERVER_PASSWORD to at least 16 characters.');
  if (!baseUrl) throw new Error('Set PUBLIC_URL to the public https address of this server.');
  if (DATABASE_URL && DATA_KEY.length < 16) throw new Error('Set DATA_KEY to at least 16 characters.');
  // Without this, a free server would forget the WhatsApp login each time it sleeps.
  if (process.env.RENDER && !DATABASE_URL && !process.env.HAS_DISK) throw new Error('Set DATABASE_URL to a Postgres address, or HAS_DISK=1 if a disk is attached.');
  ensureDataDir();
  const logger = pino({ level: 'warn' });
  const snapshots = DATABASE_URL && new Snapshots({
    url: DATABASE_URL, key: DATA_KEY, dbFile: DB_FILE, authDir: AUTH_DIR, logger, onTakeover: () => whatsapp.stop(),
  });
  await snapshots?.restore();
  const store = new Store(DB_FILE);
  const whatsapp = new WhatsApp({ store, authDir: AUTH_DIR, logger });
  const app = createApp({ store, whatsapp, password, baseUrl, logger });
  snapshots?.start(store);
  const server = app.listen(Number(PORT), '0.0.0.0', err => {
    if (err) throw err;
    console.log(`Ready at ${baseUrl}`);
    whatsapp.start();
  });
  let stopping;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 25_000).unref();
    server.close();
    try {
      await whatsapp.stop();
      await snapshots?.stop();
      store.close();
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'could not save before stopping');
      process.exit(1);
    }
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
