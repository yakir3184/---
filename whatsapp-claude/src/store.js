import { chmodSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, name TEXT, notify TEXT);
  CREATE TABLE IF NOT EXISTS aliases (lid TEXT PRIMARY KEY, pn TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS hidden (chat_id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS messages (
    chat_id TEXT NOT NULL, id TEXT NOT NULL, sender_id TEXT, from_me INTEGER NOT NULL,
    ts INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, raw BLOB,
    PRIMARY KEY (chat_id, id)
  );
  CREATE INDEX IF NOT EXISTS messages_by_time ON messages (chat_id, ts);
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT, due TEXT,
    chat_id TEXT, status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL, updated INTEGER NOT NULL
  );
`;

const now = () => Math.floor(Date.now() / 1000);
const isGroup = id => id.endsWith('@g.us');
const likePattern = s => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    if (file !== ':memory:') chmodSync(file, 0o600);
    this.statements = new Map();
  }

  sql(text) {
    if (!this.statements.has(text)) this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text);
  }

  transaction(fn) {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close() {
    this.db.close();
  }

  /** WhatsApp may address one person by phone number or by an anonymous "lid"; use the number when known. */
  canonical(id) {
    if (!id) return id;
    return this.sql('SELECT pn FROM aliases WHERE lid = ?').get(id)?.pn ?? id;
  }

  /** Record that a lid and a phone number are the same person, and merge what was stored under the lid. */
  link(lid, pn) {
    if (this.sql('SELECT pn FROM aliases WHERE lid = ?').get(lid)?.pn === pn) return;
    this.sql('INSERT INTO aliases VALUES (?, ?) ON CONFLICT(lid) DO UPDATE SET pn = excluded.pn').run(lid, pn);
    this.sql('UPDATE OR REPLACE messages SET chat_id = ? WHERE chat_id = ?').run(pn, lid);
    this.sql('UPDATE messages SET sender_id = ? WHERE sender_id = ?').run(pn, lid);
    this.sql('UPDATE tasks SET chat_id = ? WHERE chat_id = ?').run(pn, lid);
    this.sql('UPDATE OR REPLACE hidden SET chat_id = ? WHERE chat_id = ?').run(pn, lid);
    const old = this.sql('SELECT * FROM contacts WHERE id = ?').get(lid);
    if (old) {
      this.sql('DELETE FROM contacts WHERE id = ?').run(lid);
      const known = this.sql('SELECT * FROM contacts WHERE id = ?').get(pn);
      this.saveContact({ id: pn, name: known?.name ?? old.name, notify: known?.notify ?? old.notify });
    }
  }

  saveContact({ id, name, notify }) {
    if (!id || (!name && !notify)) return;
    this.sql(`INSERT INTO contacts VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET
      name = COALESCE(excluded.name, name), notify = COALESCE(excluded.notify, notify)`)
      .run(this.canonical(id), name || null, notify || null);
  }

  saveMessage(m) {
    this.sql(`INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(chat_id, id) DO NOTHING`)
      .run(this.canonical(m.chatId), m.id, this.canonical(m.senderId) ?? null, m.fromMe ? 1 : 0,
        m.ts, m.kind, m.text, m.raw ?? null);
  }

  editMessage(chatId, id, text) {
    this.sql('UPDATE messages SET text = ? WHERE chat_id = ? AND id = ?').run(text, this.canonical(chatId), id);
  }

  deleteMessage(chatId, id) {
    this.sql(`UPDATE messages SET kind = 'deleted', text = '', raw = NULL WHERE chat_id = ? AND id = ?`)
      .run(this.canonical(chatId), id);
  }

  deleteChat(chatId) {
    this.sql('DELETE FROM messages WHERE chat_id = ?').run(this.canonical(chatId));
  }

  getMessage(chatId, id) {
    return this.sql('SELECT * FROM messages WHERE chat_id = ? AND id = ?').get(this.canonical(chatId), id);
  }

  nameOf(id) {
    if (!id) return null;
    const c = this.sql('SELECT * FROM contacts WHERE id = ?').get(id);
    if (c?.name) return c.name;
    const number = id.endsWith('@s.whatsapp.net') ? `+${id.split('@')[0]}` : null;
    // "~" marks a name the other person chose for themselves, as WhatsApp does.
    if (c?.notify) return `~${c.notify}${number ? ` (${number})` : ''}`;
    return number ?? (isGroup(id) ? 'Unnamed group' : 'Unknown contact');
  }

  isHidden(chatId) {
    return !!this.sql('SELECT 1 FROM hidden WHERE chat_id = ?').get(this.canonical(chatId));
  }

  setHidden(chatId, hidden) {
    const id = this.canonical(chatId);
    if (hidden) this.sql('INSERT OR IGNORE INTO hidden VALUES (?)').run(id);
    else this.sql('DELETE FROM hidden WHERE chat_id = ?').run(id);
  }

  hasChat(chatId) {
    return !!this.sql('SELECT 1 FROM messages WHERE chat_id = ? LIMIT 1').get(this.canonical(chatId));
  }

  listChats({ query, kind = 'all', waitingOnly = false, hidden = false, days, limit = 30 } = {}) {
    const rows = this.sql(`SELECT * FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY chat_id ORDER BY ts DESC, rowid DESC) AS newest
        FROM messages WHERE kind != 'deleted'
      ) WHERE newest = 1 AND ts >= ? AND (chat_id IN (SELECT chat_id FROM hidden)) = ?
      ORDER BY ts DESC`).all(days ? now() - days * 86400 : 0, hidden ? 1 : 0);
    const needle = query?.toLowerCase();
    const digits = query?.replace(/\D/g, '').replace(/^0/, '');
    return rows
      .map(r => ({ id: r.chat_id, name: this.nameOf(r.chat_id), group: isGroup(r.chat_id), last: r, waiting: !r.from_me }))
      .filter(c => kind === 'all' || c.group === (kind === 'group'))
      .filter(c => !waitingOnly || c.waiting)
      .filter(c => !needle || c.name.toLowerCase().includes(needle) || (digits.length >= 4 && c.id.includes(digits)))
      .slice(0, limit);
  }

  readChat(chatId, { limit = 40, before } = {}) {
    return this.sql('SELECT * FROM messages WHERE chat_id = ? AND ts < ? ORDER BY ts DESC, rowid DESC LIMIT ?')
      .all(this.canonical(chatId), before ?? Number.MAX_SAFE_INTEGER, limit).reverse();
  }

  search(query, { chatId, limit = 30 } = {}) {
    const id = chatId ? this.canonical(chatId) : null;
    return this.sql(`SELECT * FROM messages WHERE text LIKE ? ESCAPE '\\' AND (? IS NULL OR chat_id = ?)
      AND chat_id NOT IN (SELECT chat_id FROM hidden) ORDER BY ts DESC LIMIT ?`)
      .all(likePattern(query), id, id, limit);
  }

  addTask({ title, notes, due, chatId }) {
    const { lastInsertRowid } = this.sql('INSERT INTO tasks (title, notes, due, chat_id, created, updated) VALUES (?, ?, ?, ?, ?, ?)')
      .run(title, notes ?? null, due ?? null, chatId ? this.canonical(chatId) : null, now(), now());
    return this.getTask(Number(lastInsertRowid));
  }

  getTask(id) {
    return this.sql('SELECT * FROM tasks WHERE id = ?').get(id);
  }

  updateTask(id, { title, notes, due, status }) {
    this.sql(`UPDATE tasks SET title = COALESCE(?, title), notes = COALESCE(?, notes), due = COALESCE(?, due),
      status = COALESCE(?, status), updated = ? WHERE id = ?`)
      .run(title ?? null, notes ?? null, due ?? null, status ?? null, now(), id);
    return this.getTask(id);
  }

  listTasks({ status = 'open' } = {}) {
    return this.sql(`SELECT * FROM tasks WHERE (? = 'all' OR status = ?)
      AND (chat_id IS NULL OR chat_id NOT IN (SELECT chat_id FROM hidden))
      ORDER BY due IS NULL, due, id LIMIT 200`).all(status, status);
  }
}
