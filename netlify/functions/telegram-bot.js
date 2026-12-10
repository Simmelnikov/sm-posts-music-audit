// Netlify Function: webhook for @SM_Posts_Music_Audit_bot.
// Visitors write to the bot, the bot forwards their messages to the owner (TELEGRAM_CHAT_ID).
// The owner can answer a client by replying to the forwarded message in Telegram.
// One-time setup after deploy: open https://<your-domain>/.netlify/functions/telegram-bot?setup=1
// Uses the same environment variables as send-telegram.js: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.

const crypto = require('crypto');

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const TEXTS = {
  ru: {
    hello: 'Здравствуйте! Это SM Posts Music Audit: мы вручную проверяем музыку в ваших Reels на риск штрафа за потенциальное нарушение авторского права.\n\nЧтобы оставить заявку, напишите одним сообщением:\n1. Как к вам обращаться\n2. Ссылку на аккаунт (Instagram, TikTok и т. п.)\n3. Что вас беспокоит, если есть вопрос\n\nПервые 5 роликов проверим бесплатно.',
    thanks: 'Спасибо! Заявка получена, мы ответим вам здесь в ближайшее время.',
  },
  en: {
    hello: 'Hello! This is SM Posts Music Audit: we check the music in your Reels by hand for the risk of a fine for potential copyright infringement.\n\nTo send a request, write in one message:\n1. Your name\n2. A link to your account (Instagram, TikTok, etc.)\n3. Your question, if you have one\n\nWe check your first 5 videos for free.',
    thanks: 'Thank you! We have received your request and will reply here soon.',
  },
  de: {
    hello: 'Hallo! Hier ist SM Posts Music Audit: Wir prüfen die Musik in Ihren Reels von Hand auf das Risiko einer Abmahnung wegen möglicher Urheberrechtsverletzung.\n\nFür eine Anfrage schreiben Sie uns in einer Nachricht:\n1. Ihren Namen\n2. Den Link zu Ihrem Account (Instagram, TikTok usw.)\n3. Ihre Frage, falls Sie eine haben\n\nDie ersten 5 Videos prüfen wir kostenlos.',
    thanks: 'Danke! Ihre Anfrage ist angekommen, wir antworten Ihnen hier in Kürze.',
  },
};
const langOf = (code) => {
  code = String(code || '').toLowerCase();
  if (code.startsWith('ru') || code.startsWith('uk') || code.startsWith('be')) return 'ru';
  if (code.startsWith('de')) return 'de';
  return 'en';
};

const ok = (body) => ({ statusCode: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: body || 'ok' });

exports.handler = async (event) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const owner = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !owner) {
    const missing = [!token && 'TELEGRAM_BOT_TOKEN', !owner && 'TELEGRAM_CHAT_ID'].filter(Boolean).join(', ');
    return { statusCode: 500, body: 'Bot is not configured, missing: ' + missing };
  }
  // Secret derived from the token: Telegram sends it back with every update, so strangers cannot call this webhook.
  const secret = crypto.createHash('sha256').update('webhook:' + token).digest('hex').slice(0, 48);
  const api = async (method, payload) => {
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    return res.json().catch(() => ({ ok: false }));
  };

  // One-time setup: register this function as the bot's webhook.
  if (event.httpMethod === 'GET') {
    if (!(event.queryStringParameters || {}).setup) return ok('Telegram bot webhook. Open with ?setup=1 to connect it.');
    const host = event.headers['x-forwarded-host'] || event.headers.host;
    const url = 'https://' + host + '/.netlify/functions/telegram-bot';
    const r = await api('setWebhook', { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
    return ok(r.ok ? 'Готово: бот подключён к ' + url : 'Ошибка Telegram: ' + (r.description || 'unknown'));
  }
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method not allowed' };
  if ((event.headers['x-telegram-bot-api-secret-token'] || '') !== secret) return { statusCode: 403, body: 'Forbidden' };

  let update;
  try { update = JSON.parse(event.body || '{}'); } catch (e) { return ok(); }
  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.type !== 'private') return ok();
  const chatId = String(msg.chat.id);

  // Owner: replying to a forwarded request sends the answer to that client.
  if (chatId === owner) {
    const src = msg.reply_to_message && (msg.reply_to_message.text || msg.reply_to_message.caption || '');
    const m = src && src.match(/#id(\d+)/);
    if (m) {
      const r = await api('copyMessage', { chat_id: m[1], from_chat_id: owner, message_id: msg.message_id });
      await api('sendMessage', { chat_id: owner, text: r.ok ? '✅ Ответ отправлен клиенту.' : '⚠️ Не удалось отправить: ' + (r.description || '') , reply_to_message_id: msg.message_id });
    } else if ((msg.text || '').startsWith('/start')) {
      await api('sendMessage', { chat_id: owner, text: 'Это ваш бот заявок. Сюда будут приходить заявки с сайта и из Telegram. Чтобы ответить клиенту, ответьте (Reply) на его заявку.' });
    }
    return ok();
  }

  const lang = langOf(msg.from && msg.from.language_code);
  const text = msg.text || '';
  if (text.startsWith('/start')) {
    await api('sendMessage', { chat_id: chatId, text: TEXTS[lang].hello });
    return ok();
  }

  const u = msg.from || {};
  const who = esc([u.first_name, u.last_name].filter(Boolean).join(' ')) + (u.username ? ' @' + esc(u.username) : '');
  const header = '<b>Заявка из Telegram</b>\n' + who + ' · язык: ' + lang.toUpperCase() + ' · #id' + chatId +
    '\n<i>Чтобы ответить, нажмите Reply на этом сообщении.</i>';
  if (text) {
    await api('sendMessage', { chat_id: owner, text: header + '\n\n' + esc(text).slice(0, 3500), parse_mode: 'HTML', disable_web_page_preview: true });
  } else {
    await api('sendMessage', { chat_id: owner, text: header, parse_mode: 'HTML' });
    await api('forwardMessage', { chat_id: owner, from_chat_id: chatId, message_id: msg.message_id });
  }
  await api('sendMessage', { chat_id: chatId, text: TEXTS[lang].thanks });
  return ok();
};
