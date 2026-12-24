import { sql } from './db.js';
import { ok } from './errors.js';
import { requireUser } from './auth.js';
import { DEFAULT_AD_SETTINGS, getAdSettings } from './settings.js';

export async function getReferrals(req, res) {
  const user = await requireUser(req);
  const [rows, earned, settings] = await Promise.all([
    sql.query(`SELECT count(*)::int AS invited FROM vr_users WHERE invited_by = $1`, [user.id]),
    // العمولات الفعلية فقط؛ المسحوبة (revoked) لا تُحتسب.
    sql.query(
      `SELECT COALESCE(SUM(amount), 0)::float8 AS earnings FROM vr_referral_commissions
       WHERE referrer_id = $1 AND revoked_at IS NULL`,
      [user.id],
    ),
    getAdSettings(),
  ]);
  ok(res, { invited: Number(rows[0]?.invited ?? 0), earnings: Number(earned[0]?.earnings ?? 0), ratePercent: settings.referralPercent });
}

// عمولة الإحالة: تدفعها المنصة (لا تُخصم من المدعو). صف واحد لكل ربح بفتاحه الفريد earning_key.
// النسبة تُضبط من لوحة الإدارة (إعدادات ads ← referralPercent) والافتراضي 20%.
const REFERRAL_RATE_SQL = `(COALESCE((SELECT (value->>'referralPercent')::numeric FROM vr_platform_settings WHERE key = 'ads'), ${DEFAULT_AD_SETTINGS.referralPercent}) / 100)`;

/*
 * أجزاء CTE تُلحق بنفس استعلام المكافأة فتكون العمولة ذرّية معها.
 * source: استعلام يعيد (earning_key, user_id, reward) من صفوف صُرفت فعلًا في هذا الاستعلام.
 */
export function referralCommissionCtes(source) {
  return `commission AS (
    INSERT INTO vr_referral_commissions (earning_key, referrer_id, referred_id, amount)
    SELECT src.earning_key, referrer.id, referred.id, round(src.reward * ${REFERRAL_RATE_SQL}, 6)
    FROM (${source}) AS src(earning_key, user_id, reward)
    JOIN vr_users referred ON referred.id = src.user_id
    JOIN vr_users referrer ON referrer.id = referred.invited_by AND referrer.id <> referred.id
    WHERE referred.status <> 'محظور' AND referrer.status <> 'محظور'
      AND round(src.reward * ${REFERRAL_RATE_SQL}, 6) > 0
    ON CONFLICT (earning_key) DO NOTHING
    RETURNING referrer_id, amount
  ), commission_credit AS (
    UPDATE vr_users SET earned_balance = vr_users.earned_balance + totals.total
    FROM (SELECT referrer_id, SUM(amount) AS total FROM commission GROUP BY referrer_id) AS totals
    WHERE vr_users.id = totals.referrer_id
  )`;
}
