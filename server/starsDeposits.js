import { sql } from './db.js';
import { HttpError } from './errors.js';
import { telegramRequest } from './auth.js';
import { sendNotification } from '../api/telegram/bot-messages.js';

/*
 * إيداع Stars: الخادم هو من ينشئ الفاتورة وسجل الإيداع، والويبهوك وحده يعتمده بعد تأكيد Telegram للدفع.
 * payload الفاتورة = dep:<معرّف الإيداع>، و memo_tag = stars:<معرّف الإيداع>، ومعرّف عملية الدفع يُحفظ في blockchain_tx_id.
 */
export const STARS_PER_USD = 100;
export const STARS_MEMO_PREFIX = 'stars:';

export async function createStarsInvoice(depositId, amountUsd) {
  // بدون ويبهوك مضبوط لن يُعتمد الدفع، فلا ننشئ فاتورة أصلًا.
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_WEBHOOK_SECRET) {
    throw new HttpError(503, 'Stars payments are not configured');
  }
  const result = await telegramRequest('createInvoiceLink', {
    title: 'إيداع رصيد الإعلانات',
    description: `إيداع بقيمة ${amountUsd.toFixed(2)} دولار في VidReward`,
    payload: `dep:${depositId}`,
    currency: 'XTR',
    prices: [{ label: 'رصيد VidReward', amount: Math.round(amountUsd * STARS_PER_USD) }],
  });
  if (!result.ok || typeof result.result !== 'string') throw new HttpError(502, 'Could not create the invoice');
  return result.result;
}

export async function canPayStarsDeposit(depositId, userId, stars) {
  const rows = await sql.query(
    `SELECT 1 FROM vr_deposits
     WHERE id = $1::text AND user_id = $2::bigint AND method = 'stars' AND memo_tag = $3::text
       AND status = 'قيد المعالجة' AND credited = FALSE AND blockchain_tx_id IS NULL
       AND round(amount * ${STARS_PER_USD}) = $4::int`,
    [depositId, userId, `${STARS_MEMO_PREFIX}${depositId}`, stars],
  );
  return rows.length > 0;
}

// تعيد false إذا وجب رد النجوم. الاعتماد وإضافة الرصيد في استعلام ذرّي واحد.
export async function settleStarsDeposit(depositId, userId, stars, chargeId) {
  const rows = await sql.query(
    `WITH updated AS (
       UPDATE vr_deposits SET status = 'تم', credited = TRUE, blockchain_tx_id = $5::text
       WHERE id = $1::text AND user_id = $2::bigint AND method = 'stars' AND memo_tag = $3::text
         AND credited = FALSE AND blockchain_tx_id IS NULL
         AND round(amount * ${STARS_PER_USD}) = $4::int
       RETURNING user_id, amount
     )
     UPDATE vr_users SET advertiser_balance = advertiser_balance + updated.amount FROM updated
     WHERE vr_users.id = updated.user_id
     RETURNING updated.amount::float8 AS amount`,
    [depositId, userId, `${STARS_MEMO_PREFIX}${depositId}`, stars, chargeId],
  );
  if (!rows.length) {
    // إعادة إرسال Telegram لنفس التحديث لا تُعدّ دفعة ثانية.
    const same = await sql.query(`SELECT 1 FROM vr_deposits WHERE blockchain_tx_id = $1::text`, [chargeId]);
    return same.length > 0;
  }
  try {
    await sendNotification('deposit_confirmed', userId, {
      amount: Number(rows[0].amount).toFixed(2),
      currency: 'Stars',
      method: 'Telegram Stars',
      requestId: depositId,
      status: 'تم التأكيد',
    }, { eventId: `${depositId}:ناجح` });
  } catch {
    // فشل الإشعار لا يلغي اعتمادًا تم.
  }
  return true;
}
