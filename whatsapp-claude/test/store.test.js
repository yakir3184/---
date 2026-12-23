import assert from 'node:assert/strict';
import test from 'node:test';
import { Store } from '../src/store.js';

const DAN = '972501111111@s.whatsapp.net';
const msg = (o = {}) => ({ chatId: DAN, id: 'm1', senderId: DAN, fromMe: false, ts: 1_800_000_000, kind: 'text', text: 'שלום', ...o });

test('last message decides who waits, and deleted messages do not count', () => {
  const s = new Store(':memory:');
  s.saveMessage(msg());
  s.saveMessage(msg({ id: 'm2', fromMe: true, senderId: null, ts: 1_800_000_001, text: 'היי' }));
  assert.equal(s.listChats({ waitingOnly: true }).length, 0);
  s.deleteMessage(DAN, 'm2');
  const [chat] = s.listChats({ waitingOnly: true });
  assert.equal(chat.last.text, 'שלום');
});

test('a lid chat merges into the phone number chat', () => {
  const s = new Store(':memory:');
  s.saveContact({ id: '55@lid', notify: 'Dan' });
  s.saveMessage(msg({ chatId: '55@lid', senderId: '55@lid' }));
  s.setHidden('55@lid', true);
  s.link('55@lid', DAN);
  assert.ok(s.isHidden(DAN));
  s.setHidden('55@lid', false);
  s.saveMessage(msg({ chatId: '55@lid', senderId: '55@lid', id: 'm2' }));
  const chats = s.listChats();
  assert.equal(chats.length, 1);
  assert.equal(chats[0].name, '~Dan (+972501111111)');
  assert.equal(s.readChat(DAN).length, 2);
  assert.equal(s.readChat('55@lid')[0].sender_id, DAN);
});

test('finds chats by saved name and by local phone number', () => {
  const s = new Store(':memory:');
  s.saveMessage(msg());
  s.saveContact({ id: DAN, name: 'דן חשמלאי' });
  assert.equal(s.listChats({ query: 'חשמל' }).length, 1);
  assert.equal(s.listChats({ query: '050-111-1111' }).length, 1);
  assert.equal(s.listChats({ query: 'משה' }).length, 0);
});

test('search treats wildcards literally and skips hidden chats', () => {
  const s = new Store(':memory:');
  s.saveMessage(msg({ text: 'הנחה 10%' }));
  s.saveMessage(msg({ id: 'm2', text: 'הנחה 100' }));
  assert.equal(s.search('10%').length, 1);
  s.setHidden(DAN, true);
  assert.equal(s.search('הנחה').length, 0);
  assert.equal(s.listChats().length, 0);
});

test('tasks sort by due date with undated ones last', () => {
  const s = new Store(':memory:');
  s.addTask({ title: 'c' });
  s.addTask({ title: 'b', due: '2027-02-01' });
  const a = s.addTask({ title: 'a', due: '2027-01-01' });
  assert.deepEqual(s.listTasks().map(t => t.title), ['a', 'b', 'c']);
  s.updateTask(a.id, { status: 'done' });
  assert.deepEqual(s.listTasks().map(t => t.title), ['b', 'c']);
  assert.equal(s.getTask(a.id).due, '2027-01-01');
});
