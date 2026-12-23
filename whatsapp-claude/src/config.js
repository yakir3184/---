import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DATA_DIR = process.env.WHATSAPP_CLAUDE_DIR || join(homedir(), '.whatsapp-claude');
export const AUTH_DIR = join(DATA_DIR, 'auth');
export const DB_FILE = join(DATA_DIR, 'messages.db');
export const LOG_FILE = join(DATA_DIR, 'service.log');
export const PORT = Number(process.env.WHATSAPP_CLAUDE_PORT || 47821);

export function ensureDataDir() {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  chmodSync(DATA_DIR, 0o700);
}

/** Shared secret between the background service and its local clients. */
export function getToken() {
  ensureDataDir();
  const file = join(DATA_DIR, 'token');
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const token = readFileSync(file, 'utf8').trim();
  if (!token) throw new Error(`Empty token file: ${file}. Delete it and try again.`);
  return token;
}
