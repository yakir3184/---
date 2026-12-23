// The real chain: MCP client > mcp.js > background service > database. Never linked, so WhatsApp is not contacted.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const dir = mkdtempSync(join(tmpdir(), 'wa-mcp-'));
const port = 40000 + Math.floor(Math.random() * 9000);
process.env.WHATSAPP_CLAUDE_DIR = dir;
process.env.WHATSAPP_CLAUDE_PORT = String(port);
const { stopService } = await import('../src/client.js');
const { Store } = await import('../src/store.js');
const { addToDesktop, desktopDirs } = await import('../src/desktop-config.js');

async function connect() {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../src/mcp.js', import.meta.url))], env: { ...process.env },
  }));
  return client;
}
const json = r => JSON.parse(r.content[0].text);

test('two Claude windows share one service', async t => {
  t.after(async () => { await stopService(); rmSync(dir, { recursive: true, force: true }); });
  const seed = new Store(join(dir, 'messages.db'));
  seed.saveMessage({ chatId: '9725@s.whatsapp.net', id: 'm', senderId: '9725@s.whatsapp.net', fromMe: false, ts: 1_800_000_000, kind: 'text', text: 'שלום' });
  seed.close();

  const [a, b] = await Promise.all([connect(), connect()]);
  t.after(() => Promise.all([a.close(), b.close()]));
  const [sa, sb] = await Promise.all([a, b].map(c => c.callTool({ name: 'status', arguments: {} })));
  assert.equal(json(sa).state, 'needs_link');
  assert.equal(json(sb).state, 'needs_link');

  assert.equal((await a.listTools()).tools.length, 10);
  assert.equal((await a.listPrompts()).prompts.length, 3);
  assert.equal(json(await a.callTool({ name: 'list_chats', arguments: {} })).chats[0].last_message.text, 'שלום');
  await a.callTool({ name: 'add_task', arguments: { title: 'להזמין ברזל', due: '2027-01-05' } });
  assert.equal(json(await b.callTool({ name: 'list_tasks', arguments: {} })).tasks[0].title, 'להזמין ברזל');
  const send = await a.callTool({ name: 'send_message', arguments: { chat_id: '9725@s.whatsapp.net', chat_name: '+9725', text: 'היי' } });
  assert.ok(send.isError);
  assert.match(send.content[0].text, /Nothing was sent/);

  const noToken = await fetch(`http://127.0.0.1:${port}`, { method: 'POST', body: '{"method":"list_chats"}' });
  assert.equal(noToken.status, 401);
  if (process.platform !== 'win32') {
    for (const f of ['token', 'messages.db', 'service.log']) assert.equal(statSync(join(dir, f)).mode & 0o077, 0, f);
  }
});

test('Claude Desktop settings keep what was there', t => {
  const home = mkdtempSync(join(tmpdir(), 'wa-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const store = join(home, 'AppData', 'Local', 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude');
  mkdirSync(store, { recursive: true });
  assert.deepEqual(desktopDirs({ platform: 'win32', home, env: {} }), [store]);
  const file = join(store, 'claude_desktop_config.json');
  writeFileSync(file, '\uFEFF{"theme":"dark","mcpServers":{"other":{"command":"x"}}}');
  addToDesktop(store, { command: 'node', args: [] });
  const config = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(config.theme, 'dark');
  assert.deepEqual(Object.keys(config.mcpServers), ['other', 'whatsapp']);
  writeFileSync(file, '{broken');
  assert.throws(() => addToDesktop(store, {}));
  assert.equal(readFileSync(file, 'utf8'), '{broken');
});
