import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { newIdentifier, readMoney, readNonNegativeInteger, readPositiveInteger, readText } from './validation.js';
import { isAdmin, requireAdmin, telegramRequest } from './auth.js';
import { MAX_DEPOSIT_AMOUNT, MONETAG_ADS_PER_REWARD, MONETAG_ADS_PER_REWARD_MAX, normalizeDepositSettings, normalizeWithdrawalSettings } from './config.js';
import { getWithdrawalSettings } from './wallet.js';
import { referralCommissionCtes } from './referrals.js';
import { THUMBNAIL_URL } from './campaigns.js';
import { enqueueJob } from './notificationJobs.js';
import { getTexts } from './texts.js';
import { postWithdrawalProof } from './chat.js';
import { getAdSettings, getDepositSettings, getTaskRewardSettings, getYoutubeSettings, normalizeAdSettings, normalizePackagePricing, normalizeTaskRewardSettings, YOUTUBE_DURATIONS } from './settings.js';
import { notifyCampaignStatus, notifyTaskAdvertiser, sendAdminChannelNotification, sendNotification } from '../api/telegram/bot-messages.js';

function paymentMethodLabel(method) {
  return ({ binance: 'Binance', web3: 'Web3', stars: 'Telegram Stars' })[method] ?? String(method ?? '—');
}

function moneyLabel(amount) {
  const value = Number(amount);
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

async function recordAdminAction(adminId, collection, recordId, status) {
  try {
    await sql.query(
      `INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
       VALUES ($1, $2, $3, $4)`,
      [adminId, collection, String(recordId), status],
    );
  } catch (error) {
    console.error('Admin audit log write failed:', error instanceof Error ? error.message : 'unknown');
  }
}

const ADMIN_USER_COLUMNS = `id::float8 AS id,
              TRIM(CONCAT(first_name, ' ', COALESCE(last_name, ''))) AS name,
              COALESCE(username, '') AS username,
              COALESCE(photo_url, '') AS "photoUrl",
              advertiser_balance::float8 AS "advertiserBalance",
              earned_balance::float8 AS "earnedBalance",
              status,
              banned_by_system AS "bannedBySystem",
              to_char(created_at, 'YYYY-MM-DD') AS "joinedAt",
              to_char(last_active_at, 'YYYY-MM-DD HH24:MI') AS "lastLogin",
              to_char(last_active_at, 'YYYY-MM-DD HH24:MI') AS "lastActive",
              COALESCE(invited_by::text, '—') AS "invitedBy"`;

// أرقام «نظرة عامة» تُحسب في قاعدة البيانات على كل السجلات (لا على القوائم المحدودة المرسلة للوحة).
async function adminOverview({ telegramTaskReward, tiktokTaskReward }, { platformShare }) {
  const [totals] = await sql.query(
    `SELECT
       (SELECT count(*) FROM vr_users)::int AS users,
       (SELECT count(*) FROM vr_users WHERE banned_by_system)::int AS "bannedBySystem",
       (SELECT COALESCE(sum(earned_balance), 0) FROM vr_users)::float8 AS "userEarnings",
       (SELECT count(*) FROM vr_campaigns WHERE status = 'نشط')::int AS "activeCampaigns",
       (SELECT count(*) FROM vr_campaigns WHERE status = 'أوقفتها الميزانية')::int AS "budgetStopped",
       (SELECT COALESCE(sum(amount), 0) FROM vr_deposits WHERE status = 'تم')::float8 AS "depositsUsdt"`,
  );
  // YouTube: حصة المنصة من الميزانية. TikTok: (الميزانية/المستهدف − المكافأة) × المكتمل.
  // Telegram: الميزانية − (المكافأة × المستهدف).
  const [net] = await sql.query(
    `WITH campaigns AS (
       SELECT c.id, c.platform, c.status,
              GREATEST(0, COALESCE(c.campaign_budget, c.price, 0)) AS budget,
              GREATEST(0, COALESCE(c.target_count, 0)) AS target,
              COALESCE(NULLIF(c.platform_share, 0), $1::numeric) AS share,
              GREATEST(0, c.completed_count) AS completed,
              p.total AS proofs, p.approved
       FROM vr_campaigns c
       LEFT JOIN LATERAL (
         SELECT count(*) AS total, count(*) FILTER (WHERE status = 'approved') AS approved
         FROM vr_completions WHERE campaign_id = c.id AND proof_image IS NOT NULL
       ) p ON TRUE
     )
     SELECT
       COALESCE(sum(budget * share / 100) FILTER (WHERE platform = 'youtube' AND status <> 'مرفوض'), 0)::float8 AS youtube,
       COALESCE(sum((budget / NULLIF(target, 0) - $2::numeric) * LEAST(target, CASE WHEN proofs > 0 THEN approved ELSE completed END))
         FILTER (WHERE platform = 'tiktok' AND budget > 0 AND target > 0), 0)::float8 AS tiktok,
       COALESCE(sum(GREATEST(0, budget - $3::numeric * target))
         FILTER (WHERE platform = 'telegram' AND budget > 0 AND target > 0 AND status <> 'مرفوض'), 0)::float8 AS telegram
     FROM campaigns`,
    [platformShare, tiktokTaskReward, telegramTaskReward],
  );
  return {
    ...totals,
    platformShare,
    tiktokReward: tiktokTaskReward,
    telegramReward: telegramTaskReward,
    net: { ...net, total: net.youtube + net.tiktok + net.telegram },
  };
}

export async function adminState(req, res) {
  await requireAdmin(req);
  const [users, deposits, withdrawals, campaigns, proofs, suspicious, adminAudit, settings] = await Promise.all([
    sql.query(`SELECT ${ADMIN_USER_COLUMNS} FROM vr_users ORDER BY created_at DESC LIMIT 1000`),
    sql.query(
      `SELECT id, user_id::float8 AS "userId", amount::float8 AS amount,
              CASE method WHEN 'stars' THEN 'Stars' ELSE 'USDT' END AS method,
              memo_tag AS "memoTag", blockchain_tx_id AS "txId", destination AS wallet, credited, reason,
              CASE status WHEN 'تم' THEN 'ناجح' WHEN 'قيد المعالجة' THEN 'قيد المعالجة' ELSE 'فاشل' END AS status,
              to_char(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM vr_deposits ORDER BY created_at DESC LIMIT 1000`,
    ),
    sql.query(
      `SELECT id, user_id::float8 AS "userId", amount::float8 AS amount,
              CASE method WHEN 'binance' THEN 'Binance' ELSE 'Web3' END AS method,
              destination,
              CASE status WHEN 'تم' THEN 'معتمد' WHEN 'مرفوض' THEN 'مرفوض' ELSE 'قيد المراجعة' END AS status,
              to_char(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM vr_withdrawals ORDER BY created_at DESC LIMIT 1000`,
    ),
    sql.query(
      `SELECT 'CMP-' || id::text AS id, id::text AS "campaignId", owner_id::float8 AS "userId", title,
              CASE platform WHEN 'youtube' THEN 'YouTube' WHEN 'tiktok' THEN 'TikTok' ELSE 'Telegram' END AS platform,
              link AS "videoUrl", duration,
              COALESCE(campaign_budget, price)::float8 AS budget,
              COALESCE(campaign_budget, price)::float8 AS price,
              target_count AS "targetCount", requested_views AS "requestedViews",
              completed_count AS "completedCount", joined_count AS "joinedCount", views::float8 AS views,
              cpm::float8 AS cpm, platform_share::float8 AS "platformShare", ${THUMBNAIL_URL} AS image,
              CASE status WHEN 'نشط' THEN 'نشطة' WHEN 'موقوف' THEN 'موقوفة' WHEN 'مسودة' THEN 'بانتظار المراجعة' ELSE status END AS status
       FROM vr_campaigns c ORDER BY created_at DESC LIMIT 1000`,
    ),
    sql.query(
      `SELECT 'PRF-' || comp.campaign_id::text || '-' || comp.user_id::text AS id,
              comp.campaign_id::text AS "campaignId", comp.user_id::float8 AS "userId",
              'TASK-' || comp.campaign_id::text AS "taskId",
              CASE c.platform WHEN 'tiktok' THEN 'متابعة TikTok' ELSE 'اشتراك قناة' END AS "taskType",
              comp.reward::float8 AS reward,
              CASE comp.status WHEN 'approved' THEN 'معتمد' WHEN 'rejected' THEN 'مرفوض' ELSE 'قيد المراجعة' END AS status
       FROM vr_completions comp JOIN vr_campaigns c ON c.id = comp.campaign_id
       WHERE comp.proof_image IS NOT NULL
       ORDER BY comp.started_at DESC LIMIT 1000`,
    ),
    sql.query(
      `SELECT 'SIG-' || id::text AS id, user_id::float8 AS "userId", attempt, status,
              to_char(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM vr_suspicious_signals ORDER BY created_at DESC LIMIT 1000`,
    ),
    sql.query(
      `SELECT audit.id::text AS id, audit.admin_id::float8 AS "adminId",
              audit.collection, audit.record_id AS "recordId", audit.new_status AS "newStatus",
              to_char(audit.created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM vr_admin_audit_log AS audit
       ORDER BY audit.created_at DESC LIMIT 500`,
    ),
    sql.query(`SELECT value::text AS maintenance FROM vr_platform_settings WHERE key = 'maintenance'`),
  ]);
  // إثباتات نظام النشر تظهر في نفس صفحة «إثباتات المهام» بمعرّف PUB-<id>.
  const publishProofs = await sql.query(
    `SELECT 'PUB-' || id::text AS id, '' AS "campaignId", user_id::float8 AS "userId",
            'PUBLISH-' || id::text AS "taskId", 'نظام النشر' AS "taskType",
            reward::float8 AS reward,
            CASE status WHEN 'approved' THEN 'معتمد' WHEN 'rejected' THEN 'مرفوض' ELSE 'قيد المراجعة' END AS status,
            COALESCE(rejection_reason, '') AS "rejectionReason"
     FROM vr_publish_proofs ORDER BY created_at DESC LIMIT 500`,
  );
  proofs.push(...publishProofs);
  const taskRewardSettings = await getTaskRewardSettings();
  const youtubeSettings = await getYoutubeSettings();
  const overview = await adminOverview(taskRewardSettings, youtubeSettings);
  ok(res, {
    overview,
    users, deposits, withdrawals, campaigns, proofs, suspicious, adminAudit,
    maintenance: settings[0]?.maintenance === 'true',
    withdrawalSettings: await getWithdrawalSettings(),
    depositSettings: await getDepositSettings(),
    adSettings: await getAdSettings(),
    taskRewardSettings,
    youtubeSettings,
  });
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function readNotificationImage(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, 'صيغة الصورة غير صالحة');
  const match = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value.trim());
  if (!match) throw new HttpError(400, 'الصورة يجب أن تكون بصيغة JPG أو PNG');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length) throw new HttpError(400, 'الصورة فارغة');
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'حجم الصورة أكبر من 5MB');
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!isJpeg && !isPng) throw new HttpError(400, 'محتوى الملف ليس صورة صالحة');
  return { bytes, mime: isPng ? 'image/png' : 'image/jpeg', filename: isPng ? 'notification.png' : 'notification.jpg' };
}

export async function sendAdminNotification(req, res) {
  const admin = await requireAdmin(req);
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new HttpError(503, 'رمز البوت TELEGRAM_BOT_TOKEN غير مضبوط على الخادم');
  const body = req.body ?? {};
  const title = readText(body.title, 120);
  const message = readText(body.message, 3500);
  if (!title || !message) throw new HttpError(400, 'أدخل عنوان الإشعار ونصه');
  const image = readNotificationImage(body.image);

  let recipients;
  let skipped = 0;
  if (body.recipientMode === 'all') {
    const rows = await sql.query(`SELECT id::text AS id FROM vr_users WHERE status <> 'محظور' ORDER BY id`);
    recipients = rows.map((row) => row.id);
    if (!recipients.length) throw new HttpError(400, 'لا يوجد مستخدمون مسجّلون غير محظورين');
  } else if (body.recipientMode === 'ids' && Array.isArray(body.userIds)) {
    const suppliedIds = [...new Set(body.userIds.map((id) => String(id).trim()))];
    if (suppliedIds.some((id) => !/^\d{1,20}$/.test(id))) throw new HttpError(400, 'معرّفات Telegram يجب أن تكون أرقامًا فقط');
    if (!suppliedIds.length || suppliedIds.length > 500) throw new HttpError(400, 'أدخل من 1 إلى 500 معرّف Telegram');
    const eligible = await sql.query(
      `SELECT id::text AS id FROM vr_users WHERE id = ANY($1::bigint[]) AND status <> 'محظور'`,
      [suppliedIds],
    );
    recipients = eligible.map((row) => row.id);
    skipped = suppliedIds.length - recipients.length;
    if (!recipients.length) throw new HttpError(400, 'لا يوجد بين المعرّفات المدخلة أي مستخدم مسجّل وغير محظور');
  } else {
    throw new HttpError(400, 'اختر المستلمين');
  }

  const buttonText = readText(body.buttonText, 40);
  const buttonUrl = typeof body.buttonUrl === 'string' ? body.buttonUrl.trim() : '';
  let replyMarkup;
  if (Boolean(buttonText) !== Boolean(buttonUrl)) throw new HttpError(400, 'أدخل نص الزر ورابطه معًا أو اتركهما فارغين');
  if (buttonText && buttonUrl) {
    let parsed;
    try { parsed = new URL(buttonUrl); } catch { throw new HttpError(400, 'رابط الزر غير صالح'); }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new HttpError(400, 'رابط الزر غير صالح');
    replyMarkup = { inline_keyboard: [[{ text: buttonText, url: parsed.toString() }]] };
  }

  await enqueueJob('broadcast', `broadcast:${newIdentifier('NTF')}`, {
    text: `${title}\n\n${message}`,
    replyMarkup: replyMarkup ?? null,
    image: image ? { data: image.bytes.toString('base64'), mime: image.mime, filename: image.filename } : null,
    ids: body.recipientMode === 'ids' ? recipients : null,
  });
  await recordAdminAction(admin.id, 'notifications', 'broadcast', `queued:${recipients.length}${image ? ';image' : ''}`);
  ok(res, { targeted: recipients.length, sent: 0, failed: 0, skipped, withImage: Boolean(image), errors: [], queued: true });
}

// يرسل ملف ads.txt إلى محادثة المشرف نفسه مع البوت (التنزيل من داخل Telegram لا يعمل).
export async function sendAdCodesFile(req, res) {
  const admin = await requireAdmin(req);
  const content = req.body?.content;
  if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, 'لا توجد أكواد لإرسالها');
  if (content.length > 1_000_000) throw new HttpError(413, 'حجم الملف أكبر من المسموح');
  const form = new FormData();
  form.append('chat_id', String(admin.id));
  form.append('document', new Blob([content], { type: 'text/plain;charset=utf-8' }), 'ads.txt');
  const result = await telegramRequest('sendDocument', null, { form });
  if (!result.ok) {
    console.error('Ad codes file delivery failed:', result.errorCode, result.description);
    throw new HttpError(502, 'تعذر إرسال الملف. تأكد أنك ضغطت Start في محادثة البوت ثم حاول مجددًا.');
  }
  ok(res, { sent: true });
}

export async function setMaintenance(req, res) {
  const admin = await requireAdmin(req);
  if (typeof req.body?.enabled !== 'boolean') throw new HttpError(400, 'Invalid maintenance setting');
  const rows = await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('maintenance', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
     RETURNING value::text AS value`,
    [JSON.stringify(req.body.enabled)],
  );
  await recordAdminAction(admin.id, 'settings', 'maintenance', req.body.enabled ? 'enabled' : 'disabled');
  ok(res, { maintenance: rows[0]?.value === 'true' });
}

export async function setDepositSettings(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const starsDepositMin = readMoney(body.starsDepositMin, 1, MAX_DEPOSIT_AMOUNT);
  const web3DepositMin = readMoney(body.web3DepositMin, 1, MAX_DEPOSIT_AMOUNT);
  if (starsDepositMin === null || web3DepositMin === null) {
    throw new HttpError(400, `Deposit minimums must be between 1 and ${MAX_DEPOSIT_AMOUNT}`);
  }

  const depositSettings = normalizeDepositSettings({ starsDepositMin, web3DepositMin });
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('deposit', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(depositSettings)],
  );
  await recordAdminAction(admin.id, 'settings', 'deposit-minimums', JSON.stringify(depositSettings));
  ok(res, depositSettings);
}

export async function setWithdrawalSettings(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const binanceWithdrawMin = readMoney(body.binanceWithdrawMin, 0.000001, 100000);
  const web3WithdrawMin = readMoney(body.web3WithdrawMin, 0.000001, 100000);
  if (binanceWithdrawMin === null || web3WithdrawMin === null) {
    throw new HttpError(400, 'Withdrawal minimums must be positive amounts no greater than 100000 USDT');
  }

  const withdrawalSettings = normalizeWithdrawalSettings({ binanceWithdrawMin, web3WithdrawMin });
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('withdrawal', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(withdrawalSettings)],
  );
  await recordAdminAction(admin.id, 'settings', 'withdrawal-minimums', JSON.stringify(withdrawalSettings));
  ok(res, withdrawalSettings);
}

export async function setAdSettings(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const monetagDailyLimit = readNonNegativeInteger(body.monetagDailyLimit, 1_000_000);
  const adsteraDailyLimit = readNonNegativeInteger(body.adsteraDailyLimit, 1_000_000);
  const monetagReward = readMoney(body.monetagReward, 0.000001, 1000);
  const monetagAdsPerReward = readPositiveInteger(body.monetagAdsPerReward ?? MONETAG_ADS_PER_REWARD, MONETAG_ADS_PER_REWARD_MAX);
  const adsteraReward = readMoney(body.adsteraReward, 0.000001, 1000);
  if (monetagDailyLimit === null || adsteraDailyLimit === null || monetagReward === null || adsteraReward === null) {
    throw new HttpError(400, 'الحد اليومي يجب أن يكون عددًا صحيحًا (0 أو أكثر) والسعر رقمًا موجبًا');
  }
  if (monetagAdsPerReward === null) {
    throw new HttpError(400, `عدد إعلانات Monetag لكل مكافأة يجب أن يكون عددًا صحيحًا من 1 إلى ${MONETAG_ADS_PER_REWARD_MAX}`);
  }
  // الحقول الجديدة: إن لم تُرسل تبقى القيمة المحفوظة كما هي، وإن كانت خارج المدى يُرفض الطلب.
  const current = await getAdSettings();
  const browseCardCount = Number(body.browseCardCount ?? current.browseCardCount);
  const browseRefreshSeconds = Number(body.browseRefreshSeconds ?? current.browseRefreshSeconds);
  const browseSeconds = Number(body.browseSeconds ?? current.browseSeconds);
  const referralPercent = Number(body.referralPercent ?? current.referralPercent);
  if (!Number.isInteger(browseCardCount) || browseCardCount < 1 || browseCardCount > 100) {
    throw new HttpError(400, 'عدد الكروت الإعلانية يجب أن يكون من 1 إلى 100');
  }
  if (!Number.isInteger(browseSeconds) || browseSeconds < 5 || browseSeconds > 600) {
    throw new HttpError(400, 'مدة مهمة التصفح يجب أن تكون من 5 إلى 600 ثانية');
  }
  if (!Number.isInteger(browseRefreshSeconds) || browseRefreshSeconds < 2 || browseRefreshSeconds > 300) {
    throw new HttpError(400, 'توقيت التحديث يجب أن يكون من 2 إلى 300 ثانية');
  }
  if (!Number.isFinite(referralPercent) || referralPercent < 0 || referralPercent > 100) {
    throw new HttpError(400, 'نسبة الإحالة يجب أن تكون من 0 إلى 100');
  }
  const adSettings = normalizeAdSettings({ monetagDailyLimit, monetagReward, monetagAdsPerReward, adsteraDailyLimit, adsteraReward, browseCardCount, browseSeconds, browseRefreshSeconds, referralPercent });
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('ads', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(adSettings)],
  );
  await recordAdminAction(admin.id, 'settings', 'ads', JSON.stringify(adSettings));
  ok(res, adSettings);
}

export async function setTaskRewardSettings(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const telegramTaskReward = readMoney(body.telegramTaskReward, 0.000001, 1000);
  const tiktokTaskReward = readMoney(body.tiktokTaskReward, 0.000001, 1000);
  if (telegramTaskReward === null || tiktokTaskReward === null) {
    throw new HttpError(400, 'مكافأة المهمة يجب أن تكون رقمًا موجبًا');
  }
  const taskRewardSettings = normalizeTaskRewardSettings({ telegramTaskReward, tiktokTaskReward });
  await sql.query(
    `WITH saved AS (
       INSERT INTO vr_platform_settings (key, value, updated_at)
       VALUES ('task_rewards', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
       RETURNING key
     )
     UPDATE vr_campaigns
     SET reward = CASE platform WHEN 'telegram' THEN $2::numeric ELSE $3::numeric END
     WHERE platform IN ('telegram', 'tiktok') AND EXISTS (SELECT 1 FROM saved)`,
    [JSON.stringify(taskRewardSettings), taskRewardSettings.telegramTaskReward, taskRewardSettings.tiktokTaskReward],
  );
  await recordAdminAction(admin.id, 'settings', 'task-rewards', JSON.stringify(taskRewardSettings));
  ok(res, taskRewardSettings);
}

export async function setYoutubeSettings(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const current = await getYoutubeSettings();
  let viewerShare = current.viewerShare;
  const cpmOptions = {};
  for (const duration of YOUTUBE_DURATIONS) {
    if (current.cpmOptions[duration] !== undefined) cpmOptions[duration] = current.cpmOptions[duration];
  }
  if (body.viewerShare !== undefined) {
    const value = Number(body.viewerShare);
    if (!Number.isFinite(value) || value < 1 || value > 99) throw new HttpError(400, 'حصة المشاهد يجب أن تكون بين 1% و99% (والباقي للمنصة)');
    viewerShare = Number(value.toFixed(4));
  }
  if (body.cpmOptions !== undefined) {
    if (!body.cpmOptions || typeof body.cpmOptions !== 'object' || Array.isArray(body.cpmOptions)) throw new HttpError(400, 'أسعار CPM غير صالحة');
    for (const duration of YOUTUBE_DURATIONS) {
      if (body.cpmOptions[duration] === undefined) continue;
      const value = Number(body.cpmOptions[duration]);
      if (!Number.isFinite(value) || value < 0.01 || value > 1000) throw new HttpError(400, 'سعر CPM يجب أن يكون بين 0.01$ و1000$');
      cpmOptions[duration] = Number(value.toFixed(6));
    }
  }
  const saved = { viewerShare, cpmOptions };
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('youtube', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(saved)],
  );
  await recordAdminAction(admin.id, 'settings', 'youtube', JSON.stringify(saved));
  ok(res, await getYoutubeSettings());
}

export async function setPackagePricing(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const rewardSettings = await getTaskRewardSettings();
  const next = normalizePackagePricing(body);
  // القيمة المرسلة يجب أن تكون صالحة كما هي: التطبيع يعيد الافتراضي عند الخطأ، فنقارن لنرفض بدل أن نحفظ قيمًا غير التي أُرسلت.
  for (const platform of ['telegram', 'tiktok']) {
    const sent = body[platform];
    const same = Array.isArray(sent) && sent.length === next[platform].length
      && sent.every((tier, index) => Number(tier?.value) === next[platform][index].value
        && Math.abs(Number(tier?.price) - next[platform][index].price) < 0.0000005);
    if (!same) throw new HttpError(400, 'أسعار الباقات غير صالحة: يجب 4 باقات بعدد صحيح موجب وسعر لا يقل عن 0.01$');
    const reward = platform === 'telegram' ? rewardSettings.telegramTaskReward : rewardSettings.tiktokTaskReward;
    if (next[platform].some((tier) => tier.price / tier.value < reward)) {
      throw new HttpError(400, 'سعر الباقة لا يغطي مكافأة المهمة لكل مشترك/متابع');
    }
  }
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ('package_pricing', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(next)],
  );
  await recordAdminAction(admin.id, 'settings', 'package-pricing', JSON.stringify(next));
  ok(res, next);
}

export async function adminAdStats(req, res) {
  await requireAdmin(req);
  const today = `(now() AT TIME ZONE 'UTC')::date`;
  const [monetag, monetagRewards, adstera, daily] = await Promise.all([
    sql.query(
      `SELECT
         (COUNT(*) FILTER (WHERE (first_valued_at AT TIME ZONE 'UTC')::date = ${today})
          + COUNT(*) FILTER (WHERE (second_valued_at AT TIME ZONE 'UTC')::date = ${today})
          + COALESCE(SUM(GREATEST(steps_completed - 2, 0)) FILTER (WHERE day = ${today}), 0))::int AS "viewedToday",
         (COUNT(first_valued_at) + COUNT(second_valued_at)
          + COALESCE(SUM(GREATEST(steps_completed - 2, 0)), 0))::int AS "viewedTotal"
       FROM vr_monetag_ad_sessions`,
    ),
    sql.query(
      `SELECT COALESCE(SUM(count) FILTER (WHERE day = ${today}), 0)::int AS "pairsToday",
              COUNT(DISTINCT user_id) FILTER (WHERE day = ${today})::int AS "usersToday",
              COALESCE(SUM(count), 0)::int AS "pairsTotal"
       FROM vr_monetag_ad_rewards`,
    ),
    sql.query(
      `SELECT COALESCE(SUM(count) FILTER (WHERE day = ${today}), 0)::int AS "tasksToday",
              COUNT(DISTINCT user_id) FILTER (WHERE day = ${today})::int AS "usersToday",
              COALESCE(SUM(count), 0)::int AS "tasksTotal",
              COUNT(DISTINCT user_id)::int AS "usersTotal"
       FROM vr_ad_rewards`,
    ),
    sql.query(
      `WITH days AS (
         SELECT (${today} - g)::date AS day FROM generate_series(0, 6) AS g
       )
       SELECT to_char(days.day, 'YYYY-MM-DD') AS day,
              (SELECT COUNT(*) FROM vr_monetag_ad_sessions s WHERE (s.first_valued_at AT TIME ZONE 'UTC')::date = days.day)::int
              + (SELECT COUNT(*) FROM vr_monetag_ad_sessions s WHERE (s.second_valued_at AT TIME ZONE 'UTC')::date = days.day)::int
              + (SELECT COALESCE(SUM(GREATEST(s.steps_completed - 2, 0)), 0) FROM vr_monetag_ad_sessions s WHERE s.day = days.day)::int AS "monetagAds",
              COALESCE((SELECT SUM(count) FROM vr_monetag_ad_rewards r WHERE r.day = days.day), 0)::int AS "monetagPairs",
              COALESCE((SELECT SUM(count) FROM vr_ad_rewards r WHERE r.day = days.day), 0)::int AS "browseTasks"
       FROM days ORDER BY days.day DESC`,
    ),
  ]);
  ok(res, {
    day: new Date().toISOString().slice(0, 10),
    monetag: {
      viewedToday: Number(monetag[0]?.viewedToday ?? 0),
      viewedTotal: Number(monetag[0]?.viewedTotal ?? 0),
      pairsToday: Number(monetagRewards[0]?.pairsToday ?? 0),
      pairsTotal: Number(monetagRewards[0]?.pairsTotal ?? 0),
      usersToday: Number(monetagRewards[0]?.usersToday ?? 0),
    },
    browsing: {
      tasksToday: Number(adstera[0]?.tasksToday ?? 0),
      tasksTotal: Number(adstera[0]?.tasksTotal ?? 0),
      usersToday: Number(adstera[0]?.usersToday ?? 0),
      usersTotal: Number(adstera[0]?.usersTotal ?? 0),
    },
    daily,
  });
}

export async function deleteCampaignAsAdmin(req, res, campaignId) {
  const admin = await requireAdmin(req);
  let rows;
  try {
    // completions تُحذف تلقائيًا (ON DELETE CASCADE) وطلبات الحملة يُفصل ارتباطها (SET NULL).
    rows = await sql.query(`DELETE FROM vr_campaigns WHERE id = $1 RETURNING id::text AS id`, [campaignId]);
  } catch (error) {
    console.error('Delete campaign failed:', error instanceof Error ? error.message : 'unknown');
    throw new HttpError(409, 'تعذر حذف الحملة لوجود سجلات مرتبطة بها. يمكنك إيقافها بدلًا من ذلك.');
  }
  if (!rows.length) throw new HttpError(404, 'Not found');
  await recordAdminAction(admin.id, 'campaigns', `CMP-${campaignId}`, 'deleted');
  ok(res, { id: rows[0].id });
}

export async function deleteUser(req, res, userId) {
  const admin = await requireAdmin(req);
  if (isAdmin(userId)) throw new HttpError(400, 'لا يمكن حذف حساب مدير');
  const pending = await sql.query(
    `SELECT 1 FROM vr_withdrawals WHERE user_id = $1 AND status = 'قيد المعالجة' LIMIT 1`,
    [userId],
  );
  if (pending.length) throw new HttpError(409, 'لا يمكن حذف مستخدم لديه طلب سحب قيد المراجعة. عالج الطلب أولًا.');
  let rows;
  try {
    // جملة واحدة = عملية ذرّية: تُحذف بيانات المستخدم وحسابه معًا أو لا يُحذف شيء.
    rows = await sql.query(
      `WITH snapshot AS (
              SELECT advertiser_balance, earned_balance FROM vr_users WHERE id = $1
            ), d_audit AS (
              INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
              SELECT $2::bigint, 'users', $1::text,
                     'deleted;adv:' || advertiser_balance::text || ';earned:' || earned_balance::text
              FROM snapshot
            ), d_claims AS (DELETE FROM vr_monetag_reward_claims WHERE user_id = $1),
            d_credits AS (DELETE FROM vr_monetag_reward_credits WHERE user_id = $1),
            d_sessions AS (DELETE FROM vr_monetag_ad_sessions WHERE user_id = $1),
            d_monetag AS (DELETE FROM vr_monetag_ad_rewards WHERE user_id = $1),
            d_adstera AS (DELETE FROM vr_ad_rewards WHERE user_id = $1),
            d_signals AS (DELETE FROM vr_suspicious_signals WHERE user_id = $1),
            d_completions AS (DELETE FROM vr_completions WHERE user_id = $1),
            d_deposits AS (DELETE FROM vr_deposits WHERE user_id = $1),
            d_withdrawals AS (DELETE FROM vr_withdrawals WHERE user_id = $1),
            d_requests AS (DELETE FROM vr_campaign_requests WHERE owner_id = $1),
            d_campaigns AS (DELETE FROM vr_campaigns WHERE owner_id = $1)
       DELETE FROM vr_users WHERE id = $1 RETURNING id::text AS id`,
      [userId, admin.id],
    );
  } catch (error) {
    console.error('Delete user failed:', error instanceof Error ? error.message : 'unknown');
    throw new HttpError(409, 'تعذر حذف المستخدم لوجود سجلات مرتبطة به. يمكنك حظره بدلًا من ذلك.');
  }
  if (!rows.length) throw new HttpError(404, 'Not found');
  ok(res, { id: rows[0].id });
}

export async function adminAction(req, res, collection, id) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const status = readText(body.status, 40);

  if (collection === 'users') {
    const userId = readPositiveInteger(id, Number.MAX_SAFE_INTEGER);
    if (!userId) throw new HttpError(400, 'Invalid request');
    const has = (key) => Object.hasOwn(body, key) && body[key] !== undefined;
    const readBalance = (key) => {
      if (!has(key)) return undefined;
      const raw = body[key];
      if ((typeof raw !== 'number' && typeof raw !== 'string') || raw === '') return null;
      return readMoney(raw, 0, 100000000);
    };
    const hasStatus = has('status');
    const advertiserBalance = readBalance('advertiserBalance');
    const earnedBalance = readBalance('earnedBalance');
    const fullName = has('name') ? readText(body.name, 160) : undefined;
    const [firstName, ...lastNameParts] = fullName?.split(/\s+/) ?? [];
    const lastName = fullName ? (lastNameParts.join(' ') || null) : undefined;
    const username = has('username')
      ? (body.username === '' ? '' : readText(body.username, 64)?.replace(/^@/, '') ?? null)
      : undefined;
    if ((hasStatus && !['نشط', 'محظور'].includes(status))
      || (has('advertiserBalance') && advertiserBalance === null)
      || (has('earnedBalance') && earnedBalance === null)
      || (has('name') && !firstName)
      || (has('username') && username === null)
      || (!hasStatus && advertiserBalance === undefined && earnedBalance === undefined && firstName === undefined && username === undefined)) {
      throw new HttpError(400, 'Invalid request');
    }
    // لا يُسمح بحظر مدير حتى لا يفقد المشرف وصوله إلى لوحة الإدارة.
    if (hasStatus && status === 'محظور' && isAdmin(userId)) throw new HttpError(400, 'لا يمكن حظر حساب مدير');
    // السجل يُكتب في نفس العملية الذرّية مع تعديل الرصيد ويحتوي القيم قبل وبعد (تعديل الرصيد يدويًا أخطر عملية إدارية).
    const rows = await sql.query(
      `WITH before AS (
         SELECT id, advertiser_balance, earned_balance FROM vr_users WHERE id = $1 FOR UPDATE
       ), updated AS (
         UPDATE vr_users SET
           status = COALESCE($2::text, status),
           banned_by_system = CASE WHEN $2::text = 'نشط' THEN FALSE ELSE banned_by_system END,
           advertiser_balance = COALESCE($3::numeric, advertiser_balance),
           earned_balance = COALESCE($4::numeric, earned_balance),
           first_name = COALESCE($5::text, first_name),
           last_name = CASE WHEN $5::text IS NOT NULL THEN $6::text ELSE last_name END,
           username = COALESCE($7::text, username)
         WHERE id = (SELECT id FROM before)
         RETURNING ${ADMIN_USER_COLUMNS}
       ), audit AS (
         INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
         SELECT $8::bigint, 'users', $1::text,
                COALESCE($2::text, 'updated')
                  || ';adv:' || before.advertiser_balance::text || '->' || COALESCE($3::numeric, before.advertiser_balance)::numeric(18,6)::text
                  || ';earned:' || before.earned_balance::text || '->' || COALESCE($4::numeric, before.earned_balance)::numeric(18,6)::text
         FROM before
       )
       SELECT * FROM updated`,
      [userId, hasStatus ? status : null, advertiserBalance ?? null, earnedBalance ?? null, firstName ?? null, lastName ?? null, username ?? null, admin.id],
    );
    if (!rows.length) throw new HttpError(404, 'Not found');
    ok(res, rows[0]);
    return;
  }

  if (collection === 'withdrawals') {
    if (!['معتمد', 'مرفوض'].includes(status)) throw new HttpError(400, 'Invalid request');
    const stored = status === 'معتمد' ? 'تم' : 'مرفوض';
    const rows = await sql.query(
      `WITH updated AS (
         UPDATE vr_withdrawals SET status = $2,
           blockchain_tx_id = COALESCE($3, blockchain_tx_id)
         WHERE id = $1 AND status = 'قيد المعالجة'
         RETURNING id, user_id, amount, method, destination, blockchain_tx_id
       ), refund AS (
         UPDATE vr_users SET earned_balance = earned_balance + (SELECT amount FROM updated)
         WHERE $2 = 'مرفوض' AND id = (SELECT user_id FROM updated)
         RETURNING id
       ), audit AS (
         INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
         SELECT $4::bigint, 'withdrawals', $1::text, $5::text FROM updated
       )
       SELECT id, user_id::text AS "userId", amount::float8 AS amount, method,
              destination, blockchain_tx_id AS "transactionId"
       FROM updated`,
      [id, stored, readText(body.txId, 200), admin.id, status],
    );
    if (!rows.length) throw new HttpError(409, 'Request already processed');
    const withdrawal = rows[0];
    const userRows = await sql.query(
      `SELECT first_name AS "firstName", username FROM vr_users WHERE id = $1`,
      [withdrawal.userId],
    );
    const userInfo = userRows[0] ?? {};
    await sendNotification(stored === 'مرفوض' ? 'withdrawal_rejected' : 'withdrawal_approved', withdrawal.userId, {
      amount: moneyLabel(withdrawal.amount),
      currency: 'USDT',
      method: paymentMethodLabel(withdrawal.method),
      address: withdrawal.destination,
      requestId: withdrawal.id,
      status: stored,
      transactionId: withdrawal.transactionId,
      reason: stored === 'مرفوض' ? readText(body.reason, 300) : '',
    }, { eventId: `${withdrawal.id}:${stored}` });
    const proofChannel = (await getTexts()).payoutChannel || process.env.TELEGRAM_PAYMENT_PROOFS_CHAT_ID || '@VidrewardPayments';
    // كارت المحادثة يظهر عند كل اعتماد؛ TXID اختياري.
    if (stored === 'تم') {
      await postWithdrawalProof(withdrawal.userId, { amount: moneyLabel(withdrawal.amount), currency: 'USDT', txid: withdrawal.transactionId || '' });
    }
    if (stored === 'تم' && withdrawal.transactionId && proofChannel) {
      await sendAdminChannelNotification('payment_proof_admin', proofChannel, {
        firstName: userInfo.firstName,
        username: userInfo.username ? `@${userInfo.username}` : '',
        telegramId: withdrawal.userId,
        amount: moneyLabel(withdrawal.amount),
        currency: 'USDT',
        method: paymentMethodLabel(withdrawal.method),
        address: withdrawal.destination,
        requestId: withdrawal.id,
        transactionId: withdrawal.transactionId,
        date: new Date().toISOString(),
      }, `withdrawal_${withdrawal.id}_reference_${withdrawal.transactionId}`);
    }
    ok(res, { id });
    return;
  }

  if (collection === 'deposits') {
    if (!['ناجح', 'فاشل'].includes(status)) throw new HttpError(400, 'Invalid request');
    let depositRows;
    if (status === 'ناجح') {
      // إيداعات Stars الجديدة يعتمدها الويبهوك فقط بعد دفع فعلي.
      const automatic = await sql.query(`SELECT 1 FROM vr_deposits WHERE id = $1 AND method = 'stars' AND memo_tag LIKE 'stars:%'`, [id]);
      if (automatic.length) throw new HttpError(409, 'Stars deposits are confirmed automatically after payment');
      const txId = readText(body.txId, 200);
      if (txId) {
        // معرّف المعاملة الخارجية لا يُعتمد إلا مرة واحدة (الفهرس الفريد في db.js شبكة أمان إضافية).
        const reused = await sql.query(
          `SELECT 1 FROM vr_deposits WHERE credited = TRUE AND id <> $1 AND lower(blockchain_tx_id) = lower($2) LIMIT 1`,
          [id, txId],
        );
        if (reused.length) throw new HttpError(409, 'Transaction ID already used for another deposit');
      }
      try {
        depositRows = await sql.query(
          `WITH updated AS (
             UPDATE vr_deposits SET status = 'تم', credited = TRUE, blockchain_tx_id = COALESCE($2, blockchain_tx_id)
             WHERE id = $1 AND credited = FALSE
             RETURNING id, user_id, amount, method, reason
           ), credit AS (
             UPDATE vr_users SET advertiser_balance = advertiser_balance + (SELECT amount FROM updated)
             WHERE id = (SELECT user_id FROM updated)
             RETURNING id
           ), audit AS (
             INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
             SELECT $3::bigint, 'deposits', $1::text, $4::text FROM updated
           )
           SELECT id, user_id::text AS "userId", amount::float8 AS amount, method,
                  reason FROM updated`,
          [id, txId, admin.id, status],
        );
      } catch (error) {
        if (String(error?.code ?? '') === '23505') throw new HttpError(409, 'Transaction ID already used for another deposit');
        throw error;
      }
      if (!depositRows.length) throw new HttpError(409, 'Deposit already processed');
    } else {
      depositRows = await sql.query(
        `WITH updated AS (
           UPDATE vr_deposits SET status = 'تم الإلغاء', reason = COALESCE($2, reason), credited = FALSE
           WHERE id = $1
           RETURNING id, user_id, amount, method, reason,
                     (SELECT credited FROM vr_deposits WHERE id = $1) AS was_credited
         ), reverse AS (
           UPDATE vr_users SET advertiser_balance = GREATEST(0, advertiser_balance - (SELECT amount FROM updated))
           WHERE id = (SELECT user_id FROM updated) AND (SELECT was_credited FROM updated)
           RETURNING id
         ), audit AS (
           INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
           SELECT $3::bigint, 'deposits', $1::text, $4::text FROM updated
         )
         SELECT id, user_id::text AS "userId", amount::float8 AS amount, method,
                reason FROM updated`,
        [id, readText(body.reason, 300), admin.id, status],
      );
      if (!depositRows.length) throw new HttpError(404, 'Not found');
    }
    const deposit = depositRows[0];
    await sendNotification(status === 'ناجح' ? 'deposit_confirmed' : 'deposit_rejected', deposit.userId, {
      amount: moneyLabel(deposit.amount),
      currency: deposit.method === 'stars' ? 'Stars' : 'USDT',
      method: paymentMethodLabel(deposit.method),
      requestId: deposit.id,
      status: status === 'ناجح' ? 'تم التأكيد' : 'مرفوض',
      reason: deposit.reason ?? readText(body.reason, 300) ?? '',
    }, { eventId: `${deposit.id}:${status}` });
    ok(res, { id });
    return;
  }

  if (collection === 'proofs') {
    if (!['معتمد', 'مرفوض'].includes(status)) throw new HttpError(400, 'Invalid request');
    const publishMatch = /^PUB-(\d+)$/.exec(id);
    if (publishMatch) {
      const nextPublish = status === 'معتمد' ? 'approved' : 'rejected';
      const reason = nextPublish === 'rejected' ? (readText(body.rejectionReason, 300) ?? null) : null;
      const rows = await sql.query(
        `WITH updated AS (
           UPDATE vr_publish_proofs SET status = $2, reviewed_at = now(), rejection_reason = $3
           WHERE id = $1 AND status = 'pending'
           RETURNING reward, user_id
         ), credit AS (
           UPDATE vr_users SET earned_balance = earned_balance + (SELECT reward FROM updated)
           WHERE $2 = 'approved' AND id = (SELECT user_id FROM updated)
           RETURNING id
         ), ${referralCommissionCtes(`SELECT 'publish:' || $1::bigint, credit.id, updated.reward FROM credit, updated`)}, audit AS (
           INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
           SELECT $4::bigint, 'proofs', $5::text, $6::text FROM updated
         )
         SELECT user_id::text AS "userId", reward::float8 AS reward FROM updated`,
        [publishMatch[1], nextPublish, reason, admin.id, id, status],
      );
      if (!rows.length) throw new HttpError(409, 'Proof already reviewed');
      await sendNotification(nextPublish === 'approved' ? 'proof_accepted' : 'proof_rejected', rows[0].userId, {
        taskTitle: 'نشر محتوى',
        proofId: id,
        reward: moneyLabel(rows[0].reward),
        reason,
      }, { eventId: `${id}:${nextPublish}` });
      ok(res, { id });
      return;
    }
    const match = /^PRF-(\d+)-(\d+)$/.exec(id);
    if (!match) throw new HttpError(400, 'Invalid request');
    const next = status === 'معتمد' ? 'approved' : 'rejected';
    const rows = await sql.query(
      `WITH updated AS (
         UPDATE vr_completions SET status = $3, completed_at = now()
         WHERE campaign_id = $1 AND user_id = $2 AND status = 'pending'
         RETURNING reward, user_id, campaign_id, completed_at
       ), credit AS (
         UPDATE vr_users SET earned_balance = earned_balance + (SELECT reward FROM updated)
         WHERE $3 = 'approved' AND id = (SELECT user_id FROM updated)
         RETURNING id
       ), ${referralCommissionCtes(`SELECT 'proof:' || $1::bigint || ':' || credit.id, credit.id, updated.reward FROM credit, updated`)}, bump AS (
         UPDATE vr_campaigns SET completed_count = completed_count + 1
         WHERE $3 = 'approved' AND id = $1 AND EXISTS (SELECT 1 FROM updated)
         RETURNING id
       ), released AS (
         UPDATE vr_campaigns SET joined_count = GREATEST(0, joined_count - 1)
         WHERE $3 = 'rejected' AND id = $1 AND EXISTS (SELECT 1 FROM updated)
         RETURNING id
       ), audit AS (
         INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
         SELECT $4::bigint, 'proofs', $5::text, $6::text FROM updated
       )
       SELECT user_id::text AS "userId", campaign_id::text AS "campaignId",
              reward::float8 AS reward, completed_at AS "completedAt" FROM updated`,
      [match[1], match[2], next, admin.id, id, status],
    );
    if (!rows.length) throw new HttpError(409, 'Proof already reviewed');
    const campaignRows = await sql.query(`SELECT title FROM vr_campaigns WHERE id = $1`, [rows[0].campaignId]);
    const completion = rows[0];
    await sendNotification(next === 'approved' ? 'proof_accepted' : 'proof_rejected', completion.userId, {
      taskTitle: campaignRows[0]?.title ?? 'مهمة TikTok',
      proofId: id,
      reward: moneyLabel(completion.reward),
      reason: next === 'rejected' ? readText(body.rejectionReason, 300) ?? '' : '',
    }, { eventId: `${id}:${next}` });
    if (next === 'approved') {
      await notifyTaskAdvertiser(
        completion.campaignId,
        completion.userId,
        `proof_${id}_${new Date(completion.completedAt).toISOString()}`,
      );
    }
    ok(res, { id });
    return;
  }

  if (collection === 'campaigns') {
    const match = /^CMP-(\d+)$/.exec(id);
    const mapped = { 'نشطة': 'نشط', 'موقوفة': 'موقوف', 'مرفوضة': 'موقوف', 'أوقفتها الميزانية': 'موقوف' }[status];
    if (!match || !mapped) throw new HttpError(400, 'Invalid request');
    const rows = await sql.query(
      `WITH before AS (
         SELECT id, status FROM vr_campaigns WHERE id = $1 FOR UPDATE
       ), updated AS (
         UPDATE vr_campaigns SET status = $2, admin_locked = ($2 = 'موقوف') WHERE id = (SELECT id FROM before)
         RETURNING id, status
       )
       SELECT updated.id::text AS id, before.status AS "previousStatus", updated.status
       FROM before JOIN updated USING (id)`,
      [match[1], mapped],
    );
    if (!rows.length) throw new HttpError(404, 'Not found');
    await recordAdminAction(admin.id, collection, id, status);
    await notifyCampaignStatus(match[1], rows[0].previousStatus, rows[0].status, status);
    ok(res, { id });
    return;
  }

  if (collection === 'suspicious') {
    const match = /^SIG-(\d+)$/.exec(id);
    if (!match || !['مفتوح', 'تمت المراجعة'].includes(status)) throw new HttpError(400, 'Invalid request');
    const rows = await sql.query(`UPDATE vr_suspicious_signals SET status = $2 WHERE id = $1 RETURNING id`, [match[1], status]);
    if (!rows.length) throw new HttpError(404, 'Not found');
    await recordAdminAction(admin.id, collection, id, status);
    ok(res, { id });
    return;
  }

  throw new HttpError(404, 'Not found');
}
