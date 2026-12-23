import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LOG_FILE, PORT, getToken } from './config.js';

const SERVICE = fileURLToPath(new URL('./service.js', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isDown = err => err.cause?.code === 'ECONNREFUSED';

/** Call the background service. Rejects with a readable message. */
export async function call(method, args) {
  const res = await fetch(`http://127.0.0.1:${PORT}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ method, args }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await res.json().catch(() => null);
  if (!body || res.status === 401) throw new Error(`Port ${PORT} is used by another program. Set WHATSAPP_CLAUDE_PORT to a free port.`);
  if (body.error) throw new Error(body.error);
  return body.result;
}

export async function isRunning() {
  try {
    await call('status');
    return true;
  } catch (err) {
    if (isDown(err)) return false;
    throw err;
  }
}

/** Start the service if needed. It keeps running after Claude closes, so messages keep arriving. */
export async function ensureService() {
  if (await isRunning()) return;
  const log = openSync(LOG_FILE, 'w', 0o600);
  spawn(process.execPath, [SERVICE], { cwd: homedir(), detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  closeSync(log);
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    if (await isRunning()) return;
  }
  throw new Error(`The WhatsApp service did not start. See ${LOG_FILE}`);
}

export async function stopService() {
  if (!await isRunning()) return false;
  await call('control:stop');
  for (let i = 0; i < 40 && await isRunning(); i++) await sleep(250);
  return true;
}
