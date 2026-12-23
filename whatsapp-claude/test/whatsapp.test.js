import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import pino from 'pino';
import { Store } from '../src/store.js';
import { createTools } from '../src/tools.js';
import { WhatsApp } from '../src/whatsapp.js';

const DAN = '972501111111@s.whatsapp.net';
const inbound = (id, message, key = {}) => ({
  key: { remoteJid: DAN, id, fromMe: false, ...key }, messageTimestamp: 1_800_000_000, pushName: 'Dan', message,
});

/** A WhatsApp whose socket is a stand-in, so nothing reaches the network. */
async function connected(t) {
  const authDir = mkdtempSync(join(tmpdir(), 'wa-test-'));
  t.after(() => rmSync(authDir, { recursive: true, force: true }));
  writeFileSync(join(authDir, 'creds.json'), JSON.stringify({ me: { id: '1@s.whatsapp.net' }, account: {} }));
  const sent = [];
  const sock = {
    ev: new EventEmitter(),
    groupFetchAllParticipating: async () => ({ g: { id: '7@g.us', subject: 'אתר הרצליה' } }),
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options });
      return { key: { remoteJid: jid, id: `out${sent.length}`, fromMe: true }, messageTimestamp: 1_800_000_100, message: { conversation: content.text } };
    },
    end: async () => {},
  };
  const store = new Store(':memory:');
  const wa = new WhatsApp({ store, authDir, logger: pino({ level: 'silent' }), createSocket: () => sock });
  await wa.start();
  const emit = async (event, data) => { sock.ev.emit(event, data); await new Promise(r => setImmediate(r)); };
  await emit('connection.update', { connection: 'open' });
  t.after(() => wa.stop());
  return { wa, store, sent, emit, tools: createTools({ store, whatsapp: wa }) };
}

test('stores messages, edits and deletions, and skips noise', async t => {
  const { store, emit } = await connected(t);
  await emit('messages.upsert', { type: 'notify', messages: [
    inbound('a', { conversation: 'מתי מגיעים?' }),
    inbound('b', { imageMessage: { caption: 'הקיר' } }),
    inbound('c', { audioMessage: { ptt: true, seconds: 12 } }),
    inbound('d', { reactionMessage: { text: '👍' } }),
    inbound('e', { conversation: 'x' }, { remoteJid: 'status@broadcast' }),
    inbound('f', { viewOnceMessageV2: { message: { imageMessage: { caption: 'secret' } } } }),
  ] });
  assert.deepEqual(store.readChat(DAN).map(m => [m.id, m.kind, m.text]), [
    ['a', 'text', 'מתי מגיעים?'], ['b', 'image', 'הקיר'], ['c', 'voice', '12 seconds'], ['f', 'view_once', ''],
  ]);
  assert.ok(store.getMessage(DAN, 'b').raw.length);
  await emit('messages.update', [
    { key: { remoteJid: DAN, id: 'a' }, update: { message: { editedMessage: { message: { conversation: 'מתי באים?' } } } } },
    { key: { remoteJid: DAN, id: 'b' }, update: { message: null } },
    { key: { remoteJid: DAN, id: 'c' }, update: { status: 3 } },
  ]);
  assert.equal(store.getMessage(DAN, 'a').text, 'מתי באים?');
  assert.equal(store.getMessage(DAN, 'b').raw, null);
  assert.equal(store.getMessage(DAN, 'c').kind, 'voice');
});

test('history sync fills chats, names and number mappings', async t => {
  const { store, emit } = await connected(t);
  await emit('messaging-history.set', {
    chats: [], lidPnMappings: [{ lid: '55@lid', pn: DAN }], contacts: [{ id: '55@lid', name: 'דן' }],
    messages: [
      inbound('a', { conversation: 'היי' }, { remoteJid: '55@lid' }),
      inbound('g', { conversation: 'בוקר טוב' }, { remoteJid: '7@g.us', participant: '66@lid', participantAlt: '972502222222:3@s.whatsapp.net' }),
    ],
  });
  assert.deepEqual(store.listChats().map(c => c.name).sort(), ['אתר הרצליה', 'דן'].sort());
  assert.equal(store.readChat('7@g.us')[0].sender_id, '972502222222@s.whatsapp.net');
});

test('sends only to a known chat under its real name, and quotes', async t => {
  const { sent, emit, tools } = await connected(t);
  await emit('contacts.upsert', [{ id: DAN, name: 'דן' }]);
  await emit('messages.upsert', { type: 'notify', messages: [inbound('a', { conversation: 'מתי?' })] });
  await assert.rejects(tools.send_message({ chat_id: DAN, chat_name: 'משה', text: 'x' }), /does not match/);
  await assert.rejects(tools.send_message({ chat_id: '1@s.whatsapp.net', chat_name: '+1', text: 'x' }), /No such chat/);
  assert.equal(sent.length, 0);
  await tools.send_message({ chat_id: DAN, chat_name: 'דן', text: 'מחר', reply_to_message_id: 'a' });
  assert.equal(sent[0].jid, DAN);
  assert.equal(sent[0].options.quoted.key.id, 'a');
  assert.equal(tools.list_chats({ waiting_only: true }).chats.length, 0);
  for (let i = 0; i < 14; i++) await tools.send_message({ chat_id: DAN, chat_name: 'דן', text: 'x' });
  await assert.rejects(tools.send_message({ chat_id: DAN, chat_name: 'דן', text: 'x' }), /Limit/);
  assert.equal(sent.length, 15);
});

test('hidden chats cannot be read, sent to or linked to tasks', async t => {
  const { sent, emit, tools } = await connected(t);
  await emit('messages.upsert', { type: 'notify', messages: [inbound('a', { conversation: 'סוד' })] });
  tools.add_task({ title: 't', chat_id: DAN });
  tools.set_chat_hidden({ chat_id: DAN, hidden: true });
  assert.throws(() => tools.read_chat({ chat_id: DAN }), /hid/);
  assert.throws(() => tools.search_messages({ query: 'סוד', chat_id: DAN }), /hid/);
  assert.throws(() => tools.update_task({ task_id: 1 }), /No such task/);
  assert.equal(tools.list_tasks({ status: 'all' }).tasks.length, 0);
  await assert.rejects(tools.send_message({ chat_id: DAN, chat_name: 'x', text: 'x' }), /hid/);
  assert.ok(!JSON.stringify(tools.list_chats({ hidden: true })).includes('סוד'));
  assert.equal(sent.length, 0);
});

test('reconnects after a drop, but not after a logout or a takeover', async t => {
  const close = statusCode => ({ connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
  for (const [code, state] of [[428, 'connecting'], [401, 'needs_link'], [440, 'replaced']]) {
    const { wa, emit, tools } = await connected(t);
    await emit('messages.upsert', { type: 'notify', messages: [inbound('a', { conversation: 'x' })] });
    await emit('connection.update', close(code));
    assert.equal(wa.state, state);
    await assert.rejects(tools.send_message({ chat_id: DAN, chat_name: '~Dan (+972501111111)', text: 'x' }), /Nothing was sent/);
  }
});

test('pairs by code, and an unfinished pairing does not count as a login', async t => {
  const { wa, emit: emitOld } = await connected(t);
  await emitOld('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
  assert.equal(wa.state, 'needs_link');
  let creds;
  const ev = new EventEmitter();
  const emit = async (event, data) => { ev.emit(event, data); await new Promise(r => setImmediate(r)); };
  const make = wa.createSocket;
  wa.createSocket = config => {
    creds = config.auth.creds;
    return Object.assign({}, make(config), { ev, requestPairingCode: async phone => { creds.me = { id: phone }; return 'ABCD1234'; } });
  };
  const pairing = wa.pair('972501234567');
  while (!creds) await new Promise(r => setTimeout(r, 20));
  await new Promise(r => setImmediate(r));
  await emit('connection.update', { qr: 'x' });
  assert.equal(await pairing, 'ABCD1234');
  await emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
  assert.equal(wa.state, 'needs_link');
});

test('after waking up, waits for the messages that piled up', async t => {
  const { wa, emit } = await connected(t);
  let done = false;
  const settled = wa.settle(5000).then(() => { done = true; });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(done, false);
  await emit('connection.update', { receivedPendingNotifications: true });
  await settled;
  assert.equal(done, true);
});
