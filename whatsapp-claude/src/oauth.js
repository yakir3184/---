// Sign-in for the hosted version: Claude gets a token only after the owner typed the password.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { InvalidClientMetadataError, InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';

const CALLBACKS = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']);
const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 180 * 86400;
const PENDING_MS = 10 * 60_000;

const now = () => Math.floor(Date.now() / 1000);
const secret = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(String(value)).digest('hex');

export const samePassword = (given, expected) =>
  timingSafeEqual(Buffer.from(hash(given ?? '')), Buffer.from(hash(expected)));

export class OAuth {
  /** showLogin(res, id) renders the password page for a waiting request. */
  constructor({ db, password, resource, showLogin }) {
    Object.assign(this, { db, password, resource, showLogin });
    this.waiting = new Map();
    this.codes = new Map();
    db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, info TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, password TEXT NOT NULL, expires INTEGER NOT NULL
      );
    `);
    // Changing the password signs everyone out.
    db.prepare('DELETE FROM oauth_tokens WHERE password != ? OR expires < ?').run(hash(password), now());

    this.clientsStore = {
      getClient: id => {
        const row = db.prepare('SELECT info FROM oauth_clients WHERE id = ?').get(id);
        return row && JSON.parse(row.info);
      },
      registerClient: client => {
        // Only Claude may receive a login, so nobody can lure the owner into approving another site.
        if (!client.redirect_uris.length || !client.redirect_uris.every(u => CALLBACKS.has(String(u)))) {
          throw new InvalidClientMetadataError('Only Claude can connect to this server');
        }
        db.prepare('DELETE FROM oauth_clients WHERE created < ? AND id NOT IN (SELECT client_id FROM oauth_tokens)').run(now() - 86400);
        db.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?)').run(client.client_id, JSON.stringify(client), now());
        return client;
      },
    };
  }

  async authorize(client, params, res) {
    for (const map of [this.waiting, this.codes]) {
      for (const [key, value] of map) if (value.until < Date.now()) map.delete(key);
    }
    const id = secret();
    this.waiting.set(id, { client, params, until: Date.now() + PENDING_MS });
    this.showLogin(res, id);
  }

  /** The owner typed the right password: returns the address to go back to. Null if the request expired. */
  approve(id) {
    const request = this.waiting.get(id);
    this.waiting.delete(id);
    if (!request || request.until < Date.now()) return null;
    const { client, params } = request;
    const code = secret();
    this.codes.set(code, { clientId: client.client_id, params, until: Date.now() + 60_000 });
    const url = new URL(params.redirectUri);
    url.searchParams.set('code', code);
    if (params.state) url.searchParams.set('state', params.state);
    return url.href;
  }

  findCode(client, code) {
    const entry = this.codes.get(code);
    if (!entry || entry.clientId !== client.client_id || entry.until < Date.now()) throw new InvalidGrantError('Invalid authorization code');
    return entry;
  }

  async challengeForAuthorizationCode(client, code) {
    return this.findCode(client, code).params.codeChallenge;
  }

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
    const { params } = this.findCode(client, code);
    this.codes.delete(code);
    if (redirectUri && redirectUri !== params.redirectUri) throw new InvalidGrantError('redirect_uri mismatch');
    return { ...this.issue('access', client, ACCESS_SECONDS), refresh_token: this.issue('refresh', client, REFRESH_SECONDS).access_token };
  }

  async exchangeRefreshToken(client, token) {
    const row = this.lookup('refresh', token);
    if (!row || row.client_id !== client.client_id) throw new InvalidGrantError('Invalid refresh token');
    // The same refresh token stays valid: replacing it would disconnect Claude whenever a reply gets lost.
    this.db.prepare('UPDATE oauth_tokens SET expires = ? WHERE hash = ?').run(now() + REFRESH_SECONDS, row.hash);
    return { ...this.issue('access', client, ACCESS_SECONDS), refresh_token: token };
  }

  async verifyAccessToken(token) {
    const row = this.lookup('access', token);
    if (!row) throw new InvalidTokenError('Invalid or expired token');
    return { token, clientId: row.client_id, scopes: [], expiresAt: row.expires, resource: this.resource };
  }

  async revokeToken(client, { token }) {
    this.db.prepare('DELETE FROM oauth_tokens WHERE hash = ? AND client_id = ?').run(hash(token), client.client_id);
  }

  lookup(kind, token) {
    return this.db.prepare('SELECT * FROM oauth_tokens WHERE hash = ? AND kind = ? AND expires > ?').get(hash(token), kind, now());
  }

  issue(kind, client, seconds) {
    const token = secret();
    this.db.prepare('DELETE FROM oauth_tokens WHERE expires < ?').run(now());
    this.db.prepare('INSERT INTO oauth_tokens VALUES (?, ?, ?, ?, ?)').run(hash(token), kind, client.client_id, hash(this.password), now() + seconds);
    return { access_token: token, token_type: 'bearer', expires_in: seconds };
  }
}
