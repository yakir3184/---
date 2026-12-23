const MAX_IMAGE_BYTES = 700_000; // Claude Desktop refuses tool results of about 1 MB, and base64 adds a third.
const SEND_LIMIT = { count: 15, windowMs: 10 * 60_000 };

const when = ts => new Date(ts * 1000).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });

/** The tools as Claude sees them. Every method takes checked arguments and returns plain data. */
export function createTools({ store, whatsapp, linkHelp = 'Run "npm run setup" in the whatsapp-claude folder and scan the QR code.' }) {
  let sentAt = [];

  const message = m => ({
    message_id: m.id,
    time: when(m.ts),
    from: m.from_me ? 'me' : store.nameOf(m.sender_id || m.chat_id),
    ...(m.kind !== 'text' && { type: m.kind }),
    text: m.text,
  });

  const task = t => ({
    task_id: t.id, title: t.title, notes: t.notes, due: t.due, status: t.status,
    ...(t.chat_id && { chat_id: t.chat_id, chat: store.nameOf(t.chat_id) }),
  });

  function knownChat(chatId) {
    const id = store.canonical(chatId);
    if (!store.hasChat(id)) throw new Error('No such chat. Take chat_id from list_chats.');
    if (store.isHidden(id)) throw new Error('The user hid this chat from Claude.');
    return id;
  }

  function knownTask(id) {
    const t = store.getTask(id);
    if (!t || (t.chat_id && store.isHidden(t.chat_id))) throw new Error('No such task. Take task_id from list_tasks.');
    return t;
  }

  return {
    status: () => ({
      state: whatsapp.state,
      now: when(Date.now() / 1000),
      ...(whatsapp.state === 'needs_link' && { fix: linkHelp }),
      ...(whatsapp.state === 'replaced' && { fix: 'Another program uses the same login. Close it and restart this service.' }),
    }),

    list_chats: ({ query, kind, waiting_only, hidden, days, limit }) => ({
      state: whatsapp.state,
      chats: store.listChats({ query, kind, waitingOnly: waiting_only, hidden, days, limit }).map(c => ({
        chat_id: c.id,
        name: c.name,
        group: c.group,
        // For a hidden chat only the name is shown, so that it can be unhidden.
        ...(!hidden && { waiting_for_my_reply: c.waiting, last_message: message(c.last) }),
      })),
    }),

    read_chat: ({ chat_id, limit, before_message_id }) => {
      const id = knownChat(chat_id);
      const before = before_message_id && store.getMessage(id, before_message_id);
      if (before_message_id && !before) throw new Error('before_message_id is not in this chat.');
      return { chat_id: id, name: store.nameOf(id), messages: store.readChat(id, { limit, before: before?.ts }).map(message) };
    },

    search_messages: ({ query, chat_id, limit }) => ({
      results: store.search(query, { chatId: chat_id && knownChat(chat_id), limit })
        .map(m => ({ chat_id: m.chat_id, chat: store.nameOf(m.chat_id), ...message(m) })),
    }),

    view_image: async ({ chat_id, message_id }) => {
      const row = store.getMessage(knownChat(chat_id), message_id);
      if (!row?.raw) throw new Error('This message has no picture.');
      const data = await whatsapp.downloadImage(row);
      if (data.length > MAX_IMAGE_BYTES) throw new Error('The picture is too large to show here. Open it on the phone.');
      const mimeType = data[0] === 0x89 ? 'image/png' : data.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/jpeg';
      return { image: { data: data.toString('base64'), mimeType } };
    },

    send_message: async ({ chat_id, chat_name, text, reply_to_message_id }) => {
      const id = knownChat(chat_id);
      // The user approves by name, so the name on the approval must be the chat that gets the message.
      if (chat_name !== store.nameOf(id)) {
        throw new Error(`chat_name does not match. This chat_id is "${store.nameOf(id)}". Nothing was sent.`);
      }
      const replyTo = reply_to_message_id && store.getMessage(id, reply_to_message_id);
      if (reply_to_message_id && !replyTo) throw new Error('reply_to_message_id is not in this chat. Nothing was sent.');
      sentAt = sentAt.filter(t => t > Date.now() - SEND_LIMIT.windowMs);
      if (sentAt.length >= SEND_LIMIT.count) {
        throw new Error(`Limit of ${SEND_LIMIT.count} messages in 10 minutes reached, to protect the account from a spam block. Nothing was sent.`);
      }
      sentAt.push(Date.now());
      if (whatsapp.state !== 'connected') throw new Error(`WhatsApp is not connected (state: ${whatsapp.state}). Nothing was sent.`);
      try {
        return { sent: true, to: chat_name, message_id: await whatsapp.send(id, text, replyTo) };
      } catch (err) {
        throw new Error(`Sending failed (${err.message}). It may still have gone out: ask the user to look at the phone before trying again.`);
      }
    },

    set_chat_hidden: ({ chat_id, hidden }) => {
      if (!store.hasChat(chat_id)) throw new Error('No such chat. Take chat_id from list_chats.');
      store.setHidden(chat_id, hidden);
      return { chat: store.nameOf(store.canonical(chat_id)), hidden };
    },

    add_task: ({ title, notes, due, chat_id }) => task(store.addTask({ title, notes, due, chatId: chat_id && knownChat(chat_id) })),

    list_tasks: ({ status }) => ({ now: when(Date.now() / 1000), tasks: store.listTasks({ status }).map(task) }),

    update_task: ({ task_id, ...changes }) => {
      knownTask(task_id);
      return task(store.updateTask(task_id, changes));
    },
  };
}
