// Background service: the only process that talks to WhatsApp and to the database.
// Several Claude windows may run at once, while WhatsApp allows one connection per login.
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import pino from 'pino';
import { AUTH_DIR, DB_FILE, PORT, ensureDataDir, getToken } from './config.js';
import { Store } from './store.js';
import { createTools } from './tools.js';
import { WhatsApp } from './whatsapp.js';

export function createHttpServer({ token, tools, whatsapp, shutdown }) {
  const expected = Buffer.from(`Bearer ${token}`);
  const control = {
    'control:qr': () => ({ state: whatsapp.state, qr: whatsapp.qr }),
    'control:link': async () => { await whatsapp.start({ link: true }); return { state: whatsapp.state }; },
    'control:unlink': async () => { await whatsapp.unlink(); return { state: whatsapp.state }; },
    'control:stop': () => { setImmediate(shutdown); return { stopping: true }; },
  };
  const handlers = new Map(Object.entries({ ...tools, ...control }));

  return createServer(async (req, res) => {
    const reply = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify(body));
    };
    const given = Buffer.from(req.headers.authorization || '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return reply(401, { error: 'Unauthorized' });
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const { method, args } = JSON.parse(Buffer.concat(chunks).toString());
      const handler = handlers.get(method);
      if (!handler) return reply(404, { error: `Unknown method ${method}` });
      reply(200, { result: await handler(args || {}) });
    } catch (err) {
      reply(400, { error: err.message });
    }
  });
}

function main() {
  ensureDataDir();
  const token = getToken();
  // The library logs message contents at its lower levels; keep to warnings.
  const logger = pino({ level: 'warn' }, pino.destination(2));
  const store = new Store(DB_FILE);
  const whatsapp = new WhatsApp({ store, authDir: AUTH_DIR, logger });
  const shutdown = async () => {
    setTimeout(() => process.exit(1), 5000).unref();
    server.close();
    await whatsapp.stop();
    store.close();
    process.exit(0);
  };
  const server = createHttpServer({ token, tools: createTools({ store, whatsapp }), whatsapp, shutdown });
  server.on('error', err => {
    // The port is the lock: if it is taken, another copy of the service already runs.
    if (err.code === 'EADDRINUSE') process.exit(0);
    throw err;
  });
  server.listen(PORT, '127.0.0.1', () => whatsapp.start());
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
