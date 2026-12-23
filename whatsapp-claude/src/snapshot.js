// Free servers lose their disk whenever they fall asleep. This keeps an encrypted copy of the
// local files in Postgres and puts them back on the next start.
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import pg from 'pg';

const [zip, unzip] = [promisify(gzip), promisify(gunzip)];

export class Snapshots {
  constructor({ url, key, dbFile, authDir, logger, onTakeover = () => {} }) {
    Object.assign(this, { dbFile, authDir, logger, onTakeover });
    this.key = createHash('sha256').update(key).digest();
    this.owner = randomUUID();
    this.saved = {};
    this.pool = new pg.Pool({ connectionString: url, max: 1, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 });
    // The database also falls asleep and then drops idle connections.
    this.pool.on('error', err => logger.warn({ err }, 'database connection dropped'));
  }

  async encrypt(name, data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv).setAAD(Buffer.from(name));
    const body = Buffer.concat([cipher.update(await zip(data)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  async decrypt(name, blob) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, blob.subarray(0, 12)).setAAD(Buffer.from(name));
      decipher.setAuthTag(blob.subarray(12, 28));
      return await unzip(Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]));
    } catch {
      throw new Error('The saved data cannot be opened with this DATA_KEY. Restore the old DATA_KEY, or empty the database to start over.');
    }
  }

  /** Become the only instance allowed to save, then bring the files back. */
  async restore() {
    await this.pool.query('CREATE TABLE IF NOT EXISTS snapshots (name TEXT PRIMARY KEY, data BYTEA NOT NULL)');
    await this.pool.query('CREATE TABLE IF NOT EXISTS lease (id INTEGER PRIMARY KEY, owner TEXT NOT NULL)');
    await this.pool.query('INSERT INTO lease VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET owner = excluded.owner', [this.owner]);
    const { rows } = await this.pool.query('SELECT name, data FROM snapshots');
    const files = {};
    for (const { name, data } of rows) files[name] = await this.decrypt(name, data);
    for (const suffix of ['', '-wal', '-shm']) rmSync(this.dbFile + suffix, { force: true });
    rmSync(this.authDir, { recursive: true, force: true });
    if (files.messages) writeFileSync(this.dbFile, files.messages, { mode: 0o600 });
    if (files.auth) {
      mkdirSync(this.authDir, { recursive: true, mode: 0o700 });
      for (const [name, text] of Object.entries(JSON.parse(files.auth))) writeFileSync(join(this.authDir, name), text, { mode: 0o600 });
    }
  }

  /** Begin saving changes of the opened store. */
  start(store) {
    this.store = store;
    this.saved = { auth: this.authVersion(), messages: this.messagesVersion() };
    // The login keys change with every message and a stale copy breaks decryption, so they are saved sooner.
    this.timers = [this.repeat(['auth'], 3000), this.repeat(['messages'], 15_000)];
  }

  repeat(names, ms) {
    return setInterval(() => this.flush(names).catch(err => this.logger.error({ err }, 'saving failed, will try again')), ms);
  }

  authFiles() {
    try {
      return readdirSync(this.authDir).filter(f => f.endsWith('.json')).sort();
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  authVersion() {
    const stats = this.authFiles().map(f => [f, statSync(join(this.authDir, f), { throwIfNoEntry: false })?.mtimeMs]);
    return createHash('sha256').update(JSON.stringify(stats)).digest('hex');
  }

  messagesVersion() {
    return this.store.db.prepare('SELECT total_changes() AS n').get().n;
  }

  readAuth() {
    const files = {};
    for (const f of this.authFiles()) files[f] = readFileSync(join(this.authDir, f), 'utf8');
    return Buffer.from(JSON.stringify(files));
  }

  readMessages() {
    const copy = `${this.dbFile}.copy`;
    rmSync(copy, { force: true });
    this.store.db.prepare('VACUUM INTO ?').run(copy);
    const data = readFileSync(copy);
    rmSync(copy);
    return data;
  }

  /** Save what changed. Calls run one after another. */
  flush(names = ['auth', 'messages']) {
    const run = async () => {
      for (const name of names) {
        if (this.lost) return;
        const [version, data] = name === 'auth' ? [this.authVersion(), () => this.readAuth()] : [this.messagesVersion(), () => this.readMessages()];
        if (version === this.saved[name]) continue;
        const { rowCount } = await this.pool.query(`INSERT INTO snapshots SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM lease WHERE owner = $3)
          ON CONFLICT (name) DO UPDATE SET data = excluded.data`, [name, await this.encrypt(name, data()), this.owner]);
        if (!rowCount) {
          this.lost = true;
          this.logger.warn('a newer instance took over');
          this.onTakeover();
          return;
        }
        this.saved[name] = version;
      }
    };
    this.queue = (this.queue ?? Promise.resolve()).catch(() => {}).then(run);
    return this.queue;
  }

  async stop() {
    this.timers?.forEach(clearInterval);
    try {
      if (this.store) await this.flush();
    } finally {
      await this.pool.end();
    }
  }
}
