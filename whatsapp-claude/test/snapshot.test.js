// Needs a scratch Postgres database, whose snapshots it erases: TEST_DATABASE_URL=postgres://... npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import pino from 'pino';
import { Snapshots } from '../src/snapshot.js';
import { Store } from '../src/store.js';

const url = process.env.TEST_DATABASE_URL;
const message = id => ({ chatId: '9725@s.whatsapp.net', id, senderId: '9725@s.whatsapp.net', fromMe: false, ts: 1_800_000_000, kind: 'text', text: `טקסט ${id}` });

async function query(sql) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

function machine(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'wa-snap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const paths = { dbFile: join(dir, 'messages.db'), authDir: join(dir, 'auth') };
  return { dir, ...paths, snapshots: new Snapshots({ url, key: 'k'.repeat(20), logger: pino({ level: 'silent' }), ...paths, ...options }) };
}

test('data survives a move to an empty machine, encrypted, with one writer', { skip: !url }, async t => {
  await query('DROP TABLE IF EXISTS snapshots, lease');
  let stopped = false;
  const a = machine(t, { onTakeover: () => { stopped = true; } });
  await a.snapshots.restore();
  const storeA = new Store(a.dbFile);
  a.snapshots.start(storeA);
  mkdirSync(a.authDir);
  writeFileSync(join(a.authDir, 'creds.json'), '{"secret":"login"}');
  writeFileSync(join(a.authDir, 'creds.json.bak'), 'old');
  storeA.saveMessage(message('m1'));
  await a.snapshots.flush();

  const { rows } = await query('SELECT data FROM snapshots');
  assert.equal(rows.length, 2);
  for (const { data } of rows) assert.ok(!data.includes('login') && !data.includes('SQLite'));

  const b = machine(t);
  writeFileSync(b.dbFile, 'leftover');
  await b.snapshots.restore();
  const storeB = new Store(b.dbFile);
  b.snapshots.start(storeB);
  assert.equal(storeB.readChat('9725@s.whatsapp.net')[0].text, 'טקסט m1');
  assert.equal(readFileSync(join(b.authDir, 'creds.json'), 'utf8'), '{"secret":"login"}');
  assert.ok(!existsSync(join(b.authDir, 'creds.json.bak')));

  storeB.saveMessage(message('m2'));
  await b.snapshots.stop();
  storeA.saveMessage(message('stale'));
  await a.snapshots.stop();
  assert.ok(stopped, 'the old instance stops');

  const wrong = machine(t, { key: 'another key entirely' });
  await assert.rejects(wrong.snapshots.restore(), /DATA_KEY/);
  await wrong.snapshots.stop();

  const c = machine(t);
  await c.snapshots.restore();
  assert.deepEqual(new Store(c.dbFile).readChat('9725@s.whatsapp.net').map(m => m.id), ['m1', 'm2']);
  await c.snapshots.stop();
});

test('the real server saves on shutdown and comes back', { skip: !url }, async t => {
  await query('DROP TABLE IF EXISTS snapshots, lease');
  const port = 41000 + Math.floor(Math.random() * 8000);
  const run = async use => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-srv-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../src/remote.js', import.meta.url))], {
      env: { ...process.env, RENDER: 'true', DATABASE_URL: url, DATA_KEY: 'd'.repeat(20), SERVER_PASSWORD: 'p'.repeat(20), PUBLIC_URL: `http://localhost:${port}`, PORT: String(port), WHATSAPP_CLAUDE_DIR: dir },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exit = new Promise(r => child.on('exit', r));
    await Promise.race([new Promise(r => child.stdout.on('data', d => String(d).includes('Ready') && r())), exit]);
    await use();
    child.kill('SIGTERM');
    assert.equal(await exit, 0);
    return dir;
  };
  await run(() => fetch(`http://localhost:${port}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'none' }),
  }));
  const dir = await run(() => {});
  assert.equal(new Store(join(dir, 'messages.db')).db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').get().n, 1);
});
