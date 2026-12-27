import { randomInt, randomUUID } from 'node:crypto';
import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireAdmin, requireUser } from './auth.js';
import { announceWin } from './texts.js';

// القيم الافتراضية؛ تُعدّل من لوحة الإدارة وتُحفظ في vr_platform_settings (key = 'wheel').
const DEFAULTS = {
  stars: 5,
  invitesPerSpin: 2,
  prizes: [
    { amount: 0.01, weight: 40 }, { amount: 0.02, weight: 25 }, { amount: 0.03, weight: 15 },
    { amount: 0.05, weight: 10 }, { amount: 0.08, weight: 5 }, { amount: 0.1, weight: 3 }, { amount: 0.15, weight: 2 }, { amount: 0.2, weight: 2 },
  ],
};

async function getSettings() {
  const [row] = await sql.query(`SELECT value FROM vr_platform_settings WHERE key = 'wheel'`);
  const value = typeof row?.value === 'string' ? JSON.parse(row.value) : row?.value;
  const settings = { ...DEFAULTS, ...value };
  // إعدادات محفوظة قديمة بسبع جوائز: تُضاف الثامنة تلقائيًا.
  if (settings.prizes.length === 7) settings.prizes = [...settings.prizes, { amount: 0.15, weight: 2 }];
  return settings;
}

function drawPrize(prizes) {
  let n = randomInt(prizes.reduce((sum, p) => sum + p.weight, 0));
  return prizes.find((p) => (n -= p.weight) < 0).amount;
}

async function freeState(userId, invitesPerSpin) {
  const [row] = await sql.query(
    `SELECT (SELECT count(*)::int FROM vr_users WHERE invited_by = $1 AND status <> 'محظور') AS invited,
            (SELECT count(*)::int FROM vr_wheel_spins WHERE user_id = $1 AND kind = 'free') AS used,
            (SELECT wheel_bonus_spins FROM vr_users WHERE id = $1) AS bonus`,
    [userId],
  );
  const fromInvites = Math.max(0, Math.floor(row.invited / invitesPerSpin) - row.used);
  return { invited: row.invited, used: row.used, fromInvites, spins: fromInvites + Number(row.bonus || 0) };
}

export async function getWheel(req, res) {
  const user = await requireUser(req);
  const settings = await getSettings();
  const state = await freeState(user.id, settings.invitesPerSpin);
  ok(res, { ...settings, spins: state.spins, invited: state.invited });
}

export async function getWheelSettings(req, res) {
  await requireAdmin(req);
  ok(res, await getSettings());
}

export async function setWheelSettings(req, res) {
  await requireAdmin(req);
  const stars = Number(req.body?.stars);
  const invitesPerSpin = Number(req.body?.invitesPerSpin);
  const prizes = (Array.isArray(req.body?.prizes) ? req.body.prizes : [])
    .map((p) => ({ amount: Number(p?.amount), weight: Number(p?.weight) }));
  const inRange = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  if (!inRange(stars, 10000) || !inRange(invitesPerSpin, 1000)) throw new HttpError(400, 'سعر اللفة أو عدد الدعوات غير صالح');
  if (prizes.length !== 8
    || prizes.some((p) => !(p.amount >= 0.000001 && p.amount <= 100) || !Number.isInteger(p.weight) || p.weight < 0 || p.weight > 1000000)
    || !prizes.some((p) => p.weight > 0)) {
    throw new HttpError(400, 'يجب إدخال 8 جوائز صحيحة، ووزن واحد على الأقل أكبر من صفر');
  }
  const value = { stars, invitesPerSpin, prizes };
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ('wheel', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)],
  );
  ok(res, value);
}

// إضافة (أو خصم بقيمة سالبة) لفات لرصيد مستخدم، مع تسجيلها في سجل الإدارة.
export async function grantWheelSpins(req, res) {
  const admin = await requireAdmin(req);
  const userId = Number(req.body?.userId);
  const spins = Number(req.body?.spins);
  if (!Number.isSafeInteger(userId) || userId < 1 || !Number.isInteger(spins) || Math.abs(spins) > 1000) {
    throw new HttpError(400, 'أدخل عددًا صحيحًا بين -1000 و1000');
  }
  const [row] = await sql.query(
    `UPDATE vr_users SET wheel_bonus_spins = GREATEST(0, wheel_bonus_spins + $2) WHERE id = $1 RETURNING wheel_bonus_spins AS bonus`,
    [userId, spins],
  );
  if (!row) throw new HttpError(404, 'Not found');
  if (spins) {
    await sql.query(
      `INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status) VALUES ($1, 'wheel', $2, $3)`,
      [admin.id, String(userId), `spins:${spins};balance:${row.bonus}`],
    );
  }
  const state = await freeState(userId, (await getSettings()).invitesPerSpin);
  ok(res, { bonus: row.bonus, spins: state.spins });
}

export async function spinFree(req, res) {
  const user = await requireUser(req);
  const settings = await getSettings();
  const state = await freeState(user.id, settings.invitesPerSpin);
  if (state.spins < 1) throw new HttpError(409, 'No spins available');
  const prize = drawPrize(settings.prizes);
  // لفات الدعوة أولًا (الفهرس الفريد يمنع التكرار)، ثم لفات الإدارة (خصم ذرّي من الرصيد).
  const rows = state.fromInvites > 0
    ? await sql.query(
      `WITH spin AS (
         INSERT INTO vr_wheel_spins (id, user_id, kind, free_no, prize, status)
         VALUES ($1, $2, 'free', $3, $4, 'done') ON CONFLICT DO NOTHING RETURNING user_id, prize
       )
       UPDATE vr_users SET earned_balance = earned_balance + spin.prize FROM spin
       WHERE vr_users.id = spin.user_id RETURNING vr_users.id`,
      [randomUUID(), user.id, state.used + 1, prize],
    )
    : await sql.query(
      `WITH bonus AS (
         UPDATE vr_users SET wheel_bonus_spins = wheel_bonus_spins - 1, earned_balance = earned_balance + $3::numeric
         WHERE id = $2 AND wheel_bonus_spins > 0 RETURNING id
       )
       INSERT INTO vr_wheel_spins (id, user_id, kind, prize, status)
       SELECT $1, id, 'bonus', $3::numeric, 'done' FROM bonus RETURNING id`,
      [randomUUID(), user.id, prize],
    );
  if (!rows.length) throw new HttpError(409, 'No spins available');
  await announceWin(user.id, prize);
  ok(res, { prize, spins: state.spins - 1 });
}

export async function createWheelInvoice(req, res) {
  const user = await requireUser(req);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !process.env.TELEGRAM_WEBHOOK_SECRET) throw new HttpError(503, 'Stars payments are not configured');
  const id = randomUUID();
  const { stars } = await getSettings();
  await sql.query(`INSERT INTO vr_wheel_spins (id, user_id, kind, status, price_stars) VALUES ($1, $2, 'stars', 'pending', $3)`, [id, user.id, stars]);
  const response = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'عجلة الحظ', description: 'لفة واحدة في عجلة الحظ', payload: `wheel:${id}`,
      currency: 'XTR', prices: [{ label: 'لفة واحدة', amount: stars }],
    }),
  });
  const data = await response.json();
  if (!data.ok) throw new HttpError(502, 'Could not create the invoice');
  ok(res, { spinId: id, invoiceUrl: data.result });
}

export async function getWheelSpin(req, res, id) {
  const user = await requireUser(req);
  const [row] = await sql.query(
    `SELECT status, prize::float8 AS prize FROM vr_wheel_spins WHERE id = $1 AND user_id = $2`, [id, user.id]);
  if (!row) throw new HttpError(404, 'Not found');
  ok(res, row);
}

export async function canPayWheel(spinId, userId, amount) {
  const rows = await sql.query(
    `SELECT 1 FROM vr_wheel_spins WHERE id = $1 AND user_id = $2 AND status = 'pending' AND price_stars = $3`, [spinId, userId, amount]);
  return rows.length > 0;
}

// تُستدعى من الويبهوك فقط بعد تأكيد Telegram للدفع. تعيد false إذا وجب رد النجوم.
export async function settlePaidSpin(spinId, userId, chargeId) {
  const prize = drawPrize((await getSettings()).prizes);
  const rows = await sql.query(
    `WITH spin AS (
       UPDATE vr_wheel_spins SET status = 'done', prize = $3, charge_id = $4
       WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING user_id, prize
     )
     UPDATE vr_users SET earned_balance = earned_balance + spin.prize FROM spin
     WHERE vr_users.id = spin.user_id RETURNING vr_users.id`,
    [spinId, userId, prize, chargeId],
  );
  if (rows.length) {
    await announceWin(userId, prize);
    return true;
  }
  const same = await sql.query(`SELECT 1 FROM vr_wheel_spins WHERE charge_id = $1`, [chargeId]);
  return same.length > 0; // إعادة إرسال نفس التحديث
}
