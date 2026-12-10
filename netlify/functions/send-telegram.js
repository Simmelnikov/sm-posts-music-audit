// Netlify Function: takes a lead from the site form and sends it to Telegram.
// Needs two environment variables in Netlify: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.

const esc = (s) => String(s || '').trim().slice(0, 1000)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ ok: false, error: 'Method not allowed' }) };
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    const missing = [!token && 'TELEGRAM_BOT_TOKEN', !chatId && 'TELEGRAM_CHAT_ID'].filter(Boolean).join(', ');
    return { statusCode: 500, body: JSON.stringify({ ok: false, error: 'Bot is not configured, missing: ' + missing }) };
  }

  let data;
  try { data = JSON.parse(event.body || '{}'); }
  catch (e) { return { statusCode: 400, body: JSON.stringify({ ok: false, error: 'Bad JSON' }) }; }

  // Honeypot: bots fill the hidden field, people do not.
  if (data['bot-field']) return { statusCode: 200, body: JSON.stringify({ ok: true }) };

  if (!String(data.account || '').trim() || !String(data.contact || '').trim()) {
    return { statusCode: 400, body: JSON.stringify({ ok: false, error: 'Account link and contact are required' }) };
  }

  const text = [
    '<b>Новая заявка: SM Posts Music Audit</b>',
    '',
    '<b>Имя:</b> ' + (esc(data.name) || '—'),
    '<b>Аккаунт:</b> ' + esc(data.account),
    '<b>Связь:</b> ' + esc(data.contact),
    '<b>Язык сайта:</b> ' + (esc(data.lang) || 'ru').toUpperCase(),
  ].join('\n');

  try {
    const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) {
      return { statusCode: 502, body: JSON.stringify({ ok: false, error: 'Telegram error: ' + (out.description || res.status) }) };
    }
    return { statusCode: 200, body: JSON.stringify({ ok: true }) };
  } catch (e) {
    return { statusCode: 502, body: JSON.stringify({ ok: false, error: 'Network error' }) };
  }
};
