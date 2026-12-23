import { rmSync } from 'node:fs';
import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, fetchLatestWaWebVersion,
  isLidUser, isPnUser, jidNormalizedUser, proto, useMultiFileAuthState,
} from 'baileys';
import { describe, pairsIn, toRecord } from './messages.js';

/**
 * Keeps one linked-device connection open and copies what arrives into the store.
 * States: needs_link, connecting, scan_qr, connected, replaced.
 */
export class WhatsApp {
  constructor({ store, authDir, logger, createSocket = makeWASocket }) {
    Object.assign(this, { store, authDir, logger, createSocket });
    this.state = 'needs_link';
    this.qr = null;
    this.failures = 0;
    this.caughtUp = false;
    this.stopped = false;
  }

  async start({ link = false } = {}) {
    if (this.stopped || this.starting || this.sock) return;
    clearTimeout(this.retry);
    this.starting = true;
    try {
      let { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      // "account" exists only once the phone approved; "me" is already set while a pairing code waits.
      if (!state.creds.account) {
        this.forgetLogin();
        if (!link) return;
        ({ state, saveCreds } = await useMultiFileAuthState(this.authDir));
      }
      this.state = 'connecting';
      // An outdated client version is refused; without an answer, fall back to the one Baileys ships.
      const latest = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (this.stopped) return;
      const sock = this.createSocket({
        auth: state,
        logger: this.logger,
        ...(latest?.isLatest && { version: latest.version }),
        browser: Browsers.macOS('Desktop'),
        // Stay "offline" so the phone keeps getting notifications.
        markOnlineOnConnect: false,
        syncFullHistory: false,
        getMessage: async key => {
          const m = key.remoteJid && this.store.getMessage(jidNormalizedUser(key.remoteJid), key.id);
          return m?.from_me && m.kind === 'text' ? { conversation: m.text } : undefined;
        },
      });
      this.sock = sock;
      this.listen(sock, saveCreds, state.creds);
    } catch (err) {
      this.logger.error({ err }, 'could not start the connection');
      this.reconnectLater();
    } finally {
      this.starting = false;
    }
  }

  reconnectLater() {
    if (this.stopped) return;
    this.state = 'connecting';
    const delay = Math.min(2000 * 2 ** this.failures++, 300_000);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.start(), delay);
  }

  listen(sock, saveCreds, creds) {
    // Events of a socket that was already replaced must not touch the current state.
    const on = (event, handler) => sock.ev.on(event, async data => {
      if (this.sock !== sock) return;
      try {
        await handler(data);
      } catch (err) {
        this.logger.error({ err, event }, 'event handler failed');
      }
    });

    on('creds.update', saveCreds);

    on('connection.update', async ({ connection, qr, lastDisconnect, receivedPendingNotifications }) => {
      if (receivedPendingNotifications !== undefined) this.caughtUp = receivedPendingNotifications;
      if (qr) {
        this.state = 'scan_qr';
        this.qr = qr;
      }
      if (connection === 'open') {
        this.state = 'connected';
        this.qr = null;
        this.failures = 0;
        const groups = await sock.groupFetchAllParticipating();
        this.store.transaction(() => {
          for (const g of Object.values(groups)) this.store.saveContact({ id: g.id, name: g.subject });
        });
      }
      if (connection === 'close') {
        this.qr = null;
        this.caughtUp = false;
        this.sock = null;
        const code = lastDisconnect?.error?.output?.statusCode;
        this.logger.warn({ code }, 'connection closed');
        if (code === DisconnectReason.loggedOut) this.forgetLogin();
        else if (code === DisconnectReason.connectionReplaced) this.state = 'replaced';
        else if (creds.account) this.reconnectLater();
        else this.state = 'needs_link';
      }
    });

    on('messaging-history.set', ({ contacts, messages, lidPnMappings }) => this.store.transaction(() => {
      for (const p of lidPnMappings || []) this.savePair(p.lid, p.pn);
      for (const c of contacts || []) this.saveContact(c);
      for (const m of messages || []) this.saveMessage(m);
    }));

    on('messages.upsert', ({ messages }) => this.store.transaction(() => {
      for (const m of messages) this.saveMessage(m);
    }));

    on('messages.update', updates => {
      for (const { key, update } of updates) {
        if (!key.remoteJid) continue;
        const chatId = jidNormalizedUser(key.remoteJid);
        const edited = update.message?.editedMessage?.message;
        if (edited) this.store.editMessage(chatId, key.id, describe(edited)?.text ?? '');
        else if (update.message === null) this.store.deleteMessage(chatId, key.id);
        else if (update.message) this.saveMessage({ ...update, key }); // Arrived undecryptable, readable now.
      }
    });

    on('messages.delete', change => {
      if (change.all) this.store.deleteChat(jidNormalizedUser(change.jid));
      else for (const k of change.keys) this.store.deleteMessage(jidNormalizedUser(k.remoteJid), k.id);
    });

    on('lid-mapping.update', ({ lid, pn }) => this.savePair(lid, pn));
    on('contacts.upsert', list => list.forEach(c => this.saveContact(c)));
    on('contacts.update', list => list.forEach(c => this.saveContact(c)));
    for (const event of ['groups.upsert', 'groups.update']) {
      on(event, list => list.forEach(g => this.store.saveContact({ id: g.id, name: g.subject })));
    }
  }

  savePair(lid, pn) {
    if (isLidUser(lid) && isPnUser(pn)) this.store.link(jidNormalizedUser(lid), jidNormalizedUser(pn));
  }

  saveContact(c) {
    if (!c.id) return;
    this.savePair(c.lid || c.id, c.phoneNumber || c.id);
    this.store.saveContact({ id: jidNormalizedUser(c.id), name: c.name, notify: c.notify || c.verifiedName });
  }

  saveMessage(msg) {
    if (!msg?.key) return;
    for (const { lid, pn } of pairsIn(msg.key)) this.store.link(lid, pn);
    let record;
    try {
      record = toRecord(msg);
    } catch (err) {
      // One malformed message must not lose the batch it came in.
      this.logger.error({ err }, 'skipped an unreadable message');
    }
    if (!record) return;
    this.store.saveMessage(record);
    if (!record.fromMe && msg.pushName) this.store.saveContact({ id: record.senderId, notify: msg.pushName });
  }

  async send(chatId, text, replyTo) {
    const quoted = replyTo && {
      key: { remoteJid: chatId, id: replyTo.id, fromMe: !!replyTo.from_me, participant: chatId.endsWith('@g.us') ? replyTo.sender_id ?? undefined : undefined },
      message: { conversation: replyTo.text || `[${replyTo.kind}]` },
    };
    const sent = await this.sock.sendMessage(chatId, { text }, quoted ? { quoted } : {});
    this.saveMessage(sent);
    return sent.key.id;
  }

  async downloadImage(row) {
    if (this.state !== 'connected') throw new Error(`WhatsApp is not connected (state: ${this.state}).`);
    const msg = proto.WebMessageInfo.decode(row.raw);
    return downloadMediaMessage(msg, 'buffer', {}, {
      logger: this.logger,
      reuploadRequest: this.sock.updateMediaMessage,
    });
  }

  /** Wait, within reason, until messages that arrived while this server slept are in the store. */
  async settle(ms = 25_000) {
    const until = Date.now() + ms;
    while (Date.now() < until && (this.state === 'connecting' || (this.state === 'connected' && !this.caughtUp))) {
      await new Promise(r => setTimeout(r, 200));
    }
  }

  /** Link without a second screen: returns a code to type into WhatsApp on the phone itself. */
  async pair(phone) {
    if (this.state === 'connected') throw new Error('וואטסאפ כבר מחובר.');
    await this.start({ link: true });
    // The code can be requested once WhatsApp offers to link, which shows as a QR code.
    for (let i = 0; i < 100 && this.state === 'connecting'; i++) await new Promise(r => setTimeout(r, 200));
    if (this.state !== 'scan_qr') throw new Error('אין תשובה מוואטסאפ. נסה שוב בעוד דקה.');
    return this.sock.requestPairingCode(phone);
  }

  forgetLogin() {
    rmSync(this.authDir, { recursive: true, force: true });
    this.state = 'needs_link';
  }

  async unlink() {
    if (this.state !== 'connected') throw new Error('Not connected, so the link can only be removed on the phone: Settings > Linked devices.');
    await this.sock.logout();
    this.sock = null;
    this.forgetLogin();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    const sock = this.sock;
    this.sock = null;
    await sock?.end(undefined);
  }
}
