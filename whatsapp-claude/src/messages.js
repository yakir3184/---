import { jidNormalizedUser, normalizeMessageContent, proto } from 'baileys';

const VIEW_ONCE = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];

export const isRealChat = id => /@(s\.whatsapp\.net|lid|g\.us)$/.test(id || '');

/** Returns { kind, text } for a message a person would see in the chat, or null for protocol noise. */
export function describe(message) {
  if (!message) return null;
  const outer = message.ephemeralMessage?.message ?? message;
  if (VIEW_ONCE.some(k => outer[k]) || ['imageMessage', 'videoMessage', 'audioMessage'].some(k => outer[k]?.viewOnce)) {
    return { kind: 'view_once', text: '' };
  }
  const m = normalizeMessageContent(message);
  if (!m) return null;
  if (m.conversation) return { kind: 'text', text: m.conversation };
  if (m.extendedTextMessage) return { kind: 'text', text: m.extendedTextMessage.text || '' };
  if (m.imageMessage) return { kind: 'image', text: m.imageMessage.caption || '' };
  if (m.videoMessage) return { kind: 'video', text: m.videoMessage.caption || '' };
  if (m.audioMessage) return { kind: m.audioMessage.ptt ? 'voice' : 'audio', text: `${m.audioMessage.seconds || 0} seconds` };
  if (m.documentMessage) {
    const { fileName, caption } = m.documentMessage;
    return { kind: 'document', text: [fileName, caption !== fileName && caption].filter(Boolean).join(' - ') };
  }
  if (m.stickerMessage) return { kind: 'sticker', text: '' };
  const location = m.locationMessage || m.liveLocationMessage;
  if (location) {
    return { kind: 'location', text: [location.name, location.address, `${location.degreesLatitude},${location.degreesLongitude}`].filter(Boolean).join(' - ') };
  }
  if (m.contactMessage) return { kind: 'contact', text: m.contactMessage.displayName || '' };
  if (m.contactsArrayMessage) return { kind: 'contact', text: m.contactsArrayMessage.displayName || '' };
  const poll = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3;
  if (poll) return { kind: 'poll', text: `${poll.name}: ${(poll.options || []).map(o => o.optionName).join(' / ')}` };
  return null;
}

/** Phone-number/lid pairs that a message key reveals. */
export function pairsIn(key) {
  return [[key.remoteJid, key.remoteJidAlt], [key.participant, key.participantAlt]].flatMap(([a, b]) => {
    if (!a || !b) return [];
    const [x, y] = [jidNormalizedUser(a), jidNormalizedUser(b)];
    if (x.endsWith('@lid') && y.endsWith('@s.whatsapp.net')) return [{ lid: x, pn: y }];
    if (y.endsWith('@lid') && x.endsWith('@s.whatsapp.net')) return [{ lid: y, pn: x }];
    return [];
  });
}

export function toRecord(msg) {
  const chatId = msg.key?.remoteJid && jidNormalizedUser(msg.key.remoteJid);
  if (!isRealChat(chatId) || !msg.key.id) return null;
  const content = describe(msg.message);
  if (!content) return null;
  const fromMe = !!msg.key.fromMe;
  const participant = msg.key.participant || msg.participant;
  return {
    chatId,
    id: msg.key.id,
    senderId: fromMe ? null : participant ? jidNormalizedUser(participant) : chatId,
    fromMe,
    ts: Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000),
    ...content,
    // Pictures need their decryption keys to be downloaded later.
    raw: content.kind === 'image' ? proto.WebMessageInfo.encode(msg).finish() : null,
  };
}
