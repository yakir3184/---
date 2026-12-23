import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import pino from 'pino';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp, normalizePhone } from '../src/remote.js';
import { Store } from '../src/store.js';

const PASSWORD = 'correct horse battery';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

async function start(t, { store = new Store(':memory:'), password = PASSWORD } = {}) {
  const paired = [];
  const whatsapp = { state: 'needs_link', settle: async () => {}, pair: async n => { paired.push(n); whatsapp.state = 'scan_qr'; return 'ABCD1234'; } };
  // The port must be known before the app is built, because its address is part of the sign-in.
  const probe = (await import('node:http')).createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  const base = `http://localhost:${port}`;
  const server = createApp({ store, whatsapp, password, baseUrl: base, logger: pino({ level: 'silent' }) }).listen(port);
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const post = (path, fields) => fetch(base + path, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' });
  return { base, store, whatsapp, paired, post };
}

const register = (base, uri) => fetch(`${base}/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ client_name: 'Claude', redirect_uris: [uri], token_endpoint_auth_method: 'none' }),
});

async function signIn({ base, post }) {
  const { client_id } = await (await register(base, CALLBACK)).json();
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: CALLBACK, state: 's1', resource: `${base}/mcp`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const html = await (await fetch(`${base}/authorize?${query}`)).text();
  const id = html.match(/name="id" value="([^"]+)"/)[1];
  const wrong = await post('/approve', { id, password: 'nope' });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.headers.get('location'), null);
  const ok = await post('/approve', { id, password: PASSWORD });
  const target = new URL(ok.headers.get('location'));
  assert.equal(target.origin + target.pathname, CALLBACK);
  assert.equal(target.searchParams.get('state'), 's1');
  const grant = { grant_type: 'authorization_code', client_id, code: target.searchParams.get('code'), redirect_uri: CALLBACK };
  assert.equal((await post('/token', { ...grant, code_verifier: 'x'.repeat(43) })).status, 400);
  const tokens = await (await post('/token', { ...grant, code_verifier: verifier })).json();
  assert.equal((await post('/token', { ...grant, code_verifier: verifier })).status, 400, 'a code works once');
  return { client_id, tokens };
}

const bearer = token => ({ authorization: `Bearer ${token}` });
const mcp = (base, token) => fetch(`${base}/mcp`, {
  method: 'POST',
  headers: { ...(token && bearer(token)), 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});

test('Claude signs in with the password and uses the tools', async t => {
  const app = await start(t);
  app.store.saveMessage({ chatId: '9725@s.whatsapp.net', id: 'm', senderId: '9725@s.whatsapp.net', fromMe: false, ts: 1_800_000_000, kind: 'text', text: 'שלום' });
  const refused = await mcp(app.base);
  assert.equal(refused.status, 401);
  const metadata = refused.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1];
  assert.equal((await (await fetch(metadata)).json()).resource, `${app.base}/mcp`);

  const { client_id, tokens } = await signIn(app);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${app.base}/mcp`), { requestInit: { headers: bearer(tokens.access_token) } }));
  assert.equal((await client.listTools()).tools.length, 10);
  const result = await client.callTool({ name: 'list_chats', arguments: {} });
  assert.match(result.content[0].text, /שלום/);
  await client.close();

  assert.equal((await mcp(app.base, tokens.refresh_token)).status, 401, 'a refresh token is no access token');
  const renewed = await (await app.post('/token', { grant_type: 'refresh_token', client_id, refresh_token: tokens.refresh_token })).json();
  assert.equal((await mcp(app.base, renewed.access_token)).status, 200);
  assert.ok(!JSON.stringify(app.store.db.prepare('SELECT * FROM oauth_tokens').all()).includes(renewed.access_token));

  const restarted = await start(t, { store: app.store, password: 'another long password' });
  assert.equal((await mcp(restarted.base, renewed.access_token)).status, 401, 'a new password signs out');
});

test('only Claude can register', async t => {
  const { base } = await start(t);
  assert.equal((await register(base, 'https://evil.example/api/mcp/auth_callback')).status, 400);
  assert.equal((await register(base, 'https://claude.ai.evil.example/api/mcp/auth_callback')).status, 400);
});

test('linking from the phone needs the password and shows the code', async t => {
  const { base, whatsapp, paired, post } = await start(t);
  assert.equal((await post('/link', { password: 'nope', phone: '050-1234567' })).status, 403);
  assert.equal((await post('/link', { password: PASSWORD, phone: '12' })).status, 400);
  assert.deepEqual(paired, []);
  const res = await post('/link', { password: PASSWORD, phone: '050-1234567' });
  assert.deepEqual(paired, ['972501234567']);
  const url = base + res.headers.get('location');
  assert.match(await (await fetch(url)).text(), /ABCD-1234/);
  assert.equal((await fetch(`${base}/link/guess`)).status, 404);
  whatsapp.state = 'connected';
  const done = await (await fetch(url)).text();
  assert.match(done, /מחובר/);
  assert.ok(!done.includes('ABCD'));
});

test('password guesses are limited', async t => {
  const { post } = await start(t);
  const codes = [];
  for (let i = 0; i < 21; i++) codes.push((await post('/link', { password: `${i}` })).status);
  assert.equal(codes.at(-1), 429);
});

test('phone numbers in common spellings', () => {
  for (const n of ['0501234567', '+972 50-123-4567', '00972501234567', '9720501234567']) assert.equal(normalizePhone(n), '972501234567');
  assert.equal(normalizePhone('+1 (415) 555-0100'), '14155550100');
  assert.equal(normalizePhone('abc'), null);
});
