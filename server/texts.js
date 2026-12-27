import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireAdmin, requireUser, telegramRequest } from './auth.js';

const WIN_DEFAULT = '🎉 {username} ربح {amount}$ في عجلة الحظ!';
const escapeHtml = (v) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
export const fill = (template, values) =>
  escapeHtml(template).replace(/\{(\w+)\}/g, (all, key) => (key in values ? escapeHtml(values[key]) : all));

export async function getTexts() {
  const [row] = await sql.query(`SELECT value FROM vr_platform_settings WHERE key = 'texts'`);
  const value = typeof row?.value === 'string' ? JSON.parse(row.value) : row?.value;
  return { payoutChannel: '', winChannel: '', winText: WIN_DEFAULT, bot: {}, replace: [], ...value };
}

// يقبل https://t.me/name أو @name أو معرّفًا رقميًا -100…
export function toChatId(input) {
  const raw = String(input ?? '').trim();
  if (/^-?\d{5,20}$/.test(raw)) return raw;
  const handle = raw.replace(/^(https?:\/\/)?t\.me\//i, '').replace(/^@/, '').replace(/\/+$/, '');
  return /^[A-Za-z]\w{3,31}$/.test(handle) ? `@${handle}` : '';
}

// لا يُفشل اللفة أبدًا إذا تعذر الإرسال.
export async function announceWin(userId, amount) {
  try {
    const texts = await getTexts();
    const [user] = await sql.query(`SELECT * FROM vr_users WHERE id = $1`, [userId]);
    const name = user?.username ? `@${String(user.username).replace(/^@/, '')}` : (user?.first_name || `ID ${userId}`);
    const result = await telegramRequest('sendMessage', {
      chat_id: toChatId(texts.winChannel) || String(userId),
      text: fill(texts.winText || WIN_DEFAULT, { username: name, amount }),
      parse_mode: 'HTML',
    });
    if (!result.ok) console.error('wheel win message failed:', result.description);
  } catch (error) {
    console.error('wheel win message failed:', error.message);
  }
}

export async function getPublicTexts(req, res) {
  await requireUser(req);
  ok(res, { replace: (await getTexts()).replace });
}

export async function getAdminTexts(req, res) {
  await requireAdmin(req);
  const { defaultTexts } = await import('../api/telegram/bot-messages.js');
  ok(res, { ...(await getTexts()), items: defaultTexts() });
}

export async function setAdminTexts(req, res) {
  await requireAdmin(req);
  const body = req.body ?? {};
  const text = (v, max) => String(v ?? '').slice(0, max);
  for (const key of ['payoutChannel', 'winChannel']) {
    if (String(body[key] ?? '').trim() && !toChatId(body[key])) throw new HttpError(400, 'رابط القناة غير صالح');
  }
  const value = {
    payoutChannel: toChatId(body.payoutChannel),
    winChannel: toChatId(body.winChannel),
    winText: text(body.winText, 1000).trim() || WIN_DEFAULT,
    bot: Object.fromEntries(Object.entries(body.bot ?? {})
      .filter(([key, v]) => /^\w+:(ar|en)$/.test(key) && String(v).trim()).map(([key, v]) => [key, text(v, 3500)])),
    replace: (Array.isArray(body.replace) ? body.replace : []).slice(0, 2000)
      .map((r) => ({ from: text(r?.from, 600), to: text(r?.to, 600) })).filter((r) => r.from.trim()),
  };
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ('texts', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)],
  );
  ok(res, value);
}
