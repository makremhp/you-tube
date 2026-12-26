import { randomInt, randomUUID } from 'node:crypto';
import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireUser } from './auth.js';

export const WHEEL_STARS = 5;
const INVITES_PER_SPIN = 2;
// الترتيب = ترتيب أقسام العجلة. weight = فرصة الظهور من 100.
export const PRIZES = [
  { amount: 0.01, weight: 40 }, { amount: 0.02, weight: 25 }, { amount: 0.03, weight: 15 },
  { amount: 0.05, weight: 10 }, { amount: 0.08, weight: 5 }, { amount: 0.1, weight: 3 }, { amount: 0.2, weight: 2 },
];

function drawPrize() {
  let n = randomInt(100);
  return PRIZES.find((p) => (n -= p.weight) < 0).amount;
}

async function freeState(userId) {
  const [row] = await sql.query(
    `SELECT (SELECT count(*)::int FROM vr_users WHERE invited_by = $1 AND status <> 'محظور') AS invited,
            (SELECT count(*)::int FROM vr_wheel_spins WHERE user_id = $1 AND kind = 'free') AS used`,
    [userId],
  );
  return { invited: row.invited, used: row.used, spins: Math.max(0, Math.floor(row.invited / INVITES_PER_SPIN) - row.used) };
}

export async function getWheel(req, res) {
  const user = await requireUser(req);
  const state = await freeState(user.id);
  ok(res, { prizes: PRIZES, stars: WHEEL_STARS, spins: state.spins, invited: state.invited, invitesPerSpin: INVITES_PER_SPIN });
}

export async function spinFree(req, res) {
  const user = await requireUser(req);
  const state = await freeState(user.id);
  if (state.spins < 1) throw new HttpError(409, 'No spins available');
  const prize = drawPrize();
  // الفهرس الفريد (user_id, free_no) يمنع صرف اللفة نفسها مرتين عند الضغط المتكرر.
  const rows = await sql.query(
    `WITH spin AS (
       INSERT INTO vr_wheel_spins (id, user_id, kind, free_no, prize, status)
       VALUES ($1, $2, 'free', $3, $4, 'done') ON CONFLICT DO NOTHING RETURNING user_id, prize
     )
     UPDATE vr_users SET earned_balance = earned_balance + spin.prize FROM spin
     WHERE vr_users.id = spin.user_id RETURNING vr_users.id`,
    [randomUUID(), user.id, state.used + 1, prize],
  );
  if (!rows.length) throw new HttpError(409, 'No spins available');
  ok(res, { prize, spins: state.spins - 1 });
}

export async function createWheelInvoice(req, res) {
  const user = await requireUser(req);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !process.env.TELEGRAM_WEBHOOK_SECRET) throw new HttpError(503, 'Stars payments are not configured');
  const id = randomUUID();
  await sql.query(`INSERT INTO vr_wheel_spins (id, user_id, kind, status) VALUES ($1, $2, 'stars', 'pending')`, [id, user.id]);
  const response = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'عجلة الحظ', description: 'لفة واحدة في عجلة الحظ', payload: `wheel:${id}`,
      currency: 'XTR', prices: [{ label: 'لفة واحدة', amount: WHEEL_STARS }],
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

export async function canPayWheel(spinId, userId) {
  const rows = await sql.query(
    `SELECT 1 FROM vr_wheel_spins WHERE id = $1 AND user_id = $2 AND status = 'pending'`, [spinId, userId]);
  return rows.length > 0;
}

// تُستدعى من الويبهوك فقط بعد تأكيد Telegram للدفع. تعيد false إذا وجب رد النجوم.
export async function settlePaidSpin(spinId, userId, chargeId) {
  const rows = await sql.query(
    `WITH spin AS (
       UPDATE vr_wheel_spins SET status = 'done', prize = $3, charge_id = $4
       WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING user_id, prize
     )
     UPDATE vr_users SET earned_balance = earned_balance + spin.prize FROM spin
     WHERE vr_users.id = spin.user_id RETURNING vr_users.id`,
    [spinId, userId, drawPrize(), chargeId],
  );
  if (rows.length) return true;
  const same = await sql.query(`SELECT 1 FROM vr_wheel_spins WHERE charge_id = $1`, [chargeId]);
  return same.length > 0; // إعادة إرسال نفس التحديث
}
