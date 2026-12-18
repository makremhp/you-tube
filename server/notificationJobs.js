import { timingSafeEqual } from 'node:crypto';
import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { telegramRequest } from './auth.js';
import { sendNotification } from '../api/telegram/bot-messages.js';

// لا تبدأ دفعة بعد 40 ثانية حتى ينتهي العمل ضمن 45 تقريبًا.
const TIME_BUDGET_MS = 40_000;
const LEASE_SECONDS = 75;
const PHOTO_CAPTION_LIMIT = 1024;
// دفعة واحدة كل ثانية على الأقل. 20 مستلمًا برسالة واحدة، أو 10 إذا احتاج المستلم رسالتين => أقل من 25/ث.
const BATCH_ONE_MESSAGE = 20;
const BATCH_TWO_MESSAGES = 10;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function enqueueJob(kind, eventKey, payload) {
  await sql.query(
    `INSERT INTO vr_notification_jobs (event_key, kind, payload) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (event_key) DO NOTHING`,
    [eventKey, kind, JSON.stringify(payload)],
  );
  // على Vercel Hobby لا يوجد cron كل دقيقة: نشغّل الطابور من نفس الطلب بعد إرسال الرد.
  kickNotifications({ force: true });
}

function assertCron(req) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret ?? ''}`);
  const supplied = Buffer.from(String(req.headers.authorization ?? ''));
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new HttpError(401, 'Unauthorized');
  }
}

function failure(result) {
  return { ok: false, retryAfter: result.errorCode === 429 ? Math.max(1, result.retryAfter || 1) : 0 };
}

async function deliverBroadcast(chatId, payload) {
  const { text, replyMarkup, image } = payload;
  const markup = replyMarkup ? { reply_markup: replyMarkup } : {};
  const captionFits = text.length <= PHOTO_CAPTION_LIMIT;
  if (image) {
    let photo;
    if (image.fileId) {
      photo = await telegramRequest('sendPhoto', {
        chat_id: chatId, photo: image.fileId, ...(captionFits ? { caption: text, ...markup } : {}),
      });
    } else {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('photo', new Blob([Buffer.from(image.data, 'base64')], { type: image.mime }), image.filename);
      if (captionFits) {
        form.append('caption', text);
        if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
      }
      photo = await telegramRequest('sendPhoto', null, { form, timeoutMs: 12_000 });
      const fileId = photo.ok ? photo.result?.photo?.at?.(-1)?.file_id : null;
      if (typeof fileId === 'string' && fileId) {
        image.fileId = fileId;
        delete image.data; // لا حاجة لإعادة حفظ الصورة مع كل دفعة.
      }
    }
    if (!photo.ok) return failure(photo);
    if (captionFits) return { ok: true };
  }
  const message = await telegramRequest('sendMessage', { chat_id: chatId, text, ...markup });
  if (message.ok) return { ok: true };
  // الصورة وصلت بالفعل: لا نعيد المستلم كاملًا حتى لا تتكرر.
  return image ? { ok: false, retryAfter: 0 } : failure(message);
}

// يحجز المستلم قبل الإرسال؛ من حُجز ولم يُعرف مصيره لا يُعاد إرساله (بلا تكرار).
async function sendBroadcastOnce(job, recipientId) {
  const key = [job.event_key, recipientId];
  const claimed = await sql.query(
    `INSERT INTO vr_notification_deliveries (event_key, recipient_id, notification_type, status)
     VALUES ($1, $2, 'broadcast', 'sending')
     ON CONFLICT (event_key, recipient_id) DO UPDATE
       SET status = 'sending', attempt_count = vr_notification_deliveries.attempt_count + 1, updated_at = now()
       WHERE vr_notification_deliveries.status = 'retryable' AND vr_notification_deliveries.attempt_count < 3
     RETURNING event_key`,
    key,
  );
  if (!claimed.length) return { ok: true, duplicate: true };
  const result = await deliverBroadcast(recipientId, job.payload);
  await sql.query(
    `UPDATE vr_notification_deliveries SET status = $3, updated_at = now() WHERE event_key = $1 AND recipient_id = $2`,
    [...key, result.ok ? 'sent' : result.retryAfter ? 'retryable' : 'failed'],
  );
  return result;
}

async function loadTask(campaignId) {
  const rows = await sql.query(
    `SELECT id::text AS id, title, platform, COALESCE(description, '') AS description,
            COALESCE(reward, 0)::float8 AS reward
     FROM vr_campaigns
     WHERE id = $1 AND status = 'نشط'
       AND (platform <> 'youtube' OR requested_views IS NULL OR views < requested_views)
       AND (platform = 'youtube' OR completed_count < COALESCE(target_count, 0))`,
    [campaignId],
  );
  return rows[0] ?? null;
}

async function prepareSender(job) {
  if (job.kind === 'broadcast') {
    const { text, image, ids } = job.payload;
    const twoMessages = Boolean(image) && text.length > PHOTO_CAPTION_LIMIT;
    return {
      ids,
      batchSize: twoMessages ? BATCH_TWO_MESSAGES : BATCH_ONE_MESSAGE,
      // أول رفع للصورة منفردًا للحصول على file_id.
      single: () => Boolean(image) && !image.fileId,
      send: (recipientId) => sendBroadcastOnce(job, recipientId),
    };
  }
  const task = await loadTask(job.payload.campaignId);
  if (!task) return null;
  const platform = task.platform === 'youtube' ? 'YouTube' : task.platform === 'tiktok' ? 'TikTok' : 'Telegram';
  const reward = Number(task.reward).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return {
    ids: null,
    batchSize: task.description.length > 500 ? BATCH_TWO_MESSAGES : BATCH_ONE_MESSAGE,
    single: () => false,
    send: (recipientId) => sendNotification('task_available', recipientId, {
      taskTitle: task.title,
      platform,
      description: task.description,
      reward,
      deepLinkPayload: `task_${task.platform}_${task.id}`,
    }, { eventId: `campaign_${task.id}_${job.payload.activationId}` }),
  };
}

// يعالج دفعات من مهمة واحدة حتى تنتهي أو ينتهي الوقت أو يطلب Telegram الانتظار.
async function runJob(job, startedAt) {
  const sender = await prepareSender(job);
  let done = !sender;
  while (!done && Date.now() - startedAt < TIME_BUDGET_MS) {
    const batchStartedAt = Date.now();
    const size = sender.single() ? 1 : sender.batchSize;
    const users = await sql.query(
      `SELECT id::text AS id FROM vr_users
       WHERE status <> 'محظور' AND id > $1::bigint AND created_at <= $2::timestamptz
         AND ($3::jsonb IS NULL OR id IN (SELECT value::bigint FROM jsonb_array_elements_text($3::jsonb)))
       ORDER BY id LIMIT $4`,
      [job.cursor, job.created_at, sender.ids ? JSON.stringify(sender.ids) : null, size],
    );
    if (!users.length) {
      done = true;
      break;
    }
    const results = await Promise.all(users.map((user) => sender.send(user.id)));
    const retryAfter = Math.max(0, ...results.map((result) => result.retryAfter ?? 0));
    const firstRetry = results.findIndex((result) => result.retryAfter > 0);
    // المؤشر يقف قبل أول مستلم ينتظر الإعادة؛ من أُرسل لهم بعده يُتخطّون بسجل التسليم.
    const advanced = firstRetry === -1 ? users.length : firstRetry;
    if (advanced > 0) job.cursor = users[advanced - 1].id;
    const sent = results.filter((result) => result.ok && !result.duplicate).length;
    const failed = results.filter((result) => !result.ok && !result.retryAfter).length;
    await sql.query(
      `UPDATE vr_notification_jobs
       SET cursor = $2::bigint, sent = sent + $3, failed = failed + $4, payload = $5::jsonb,
           not_before = CASE WHEN $6::int > 0 THEN now() + make_interval(secs => $6::int) ELSE NULL END
       WHERE id = $1`,
      [job.id, job.cursor, sent, failed, JSON.stringify(job.payload), retryAfter],
    );
    if (retryAfter) return;
    await sleep(Math.max(0, 1000 - (Date.now() - batchStartedAt)));
  }
  if (done) {
    // تُحذف صورة البث بعد الانتهاء حتى لا تتراكم في القاعدة.
    await sql.query(`UPDATE vr_notification_jobs SET status = 'done', payload = payload - 'image' WHERE id = $1`, [job.id]);
  }
}

// ملخص واحد لكل مُحيل: كل العمولات الجديدة تُجمع في رسالة، وبحد أقصى رسالة واحدة كل 5 دقائق
// (لا رسالة لكل عمولة حتى لا يُغرق المستخدم ولا يتجاوز حد Telegram). العمولات المسحوبة تُستثنى.
async function sendCommissionDigests(startedAt) {
  let sent = 0;
  while (Date.now() - startedAt < TIME_BUDGET_MS) {
    const batchStartedAt = Date.now();
    // الحجز والتعليم في استعلام واحد: ما يُعلَّم لا يدخل ملخصًا آخر.
    const rows = await sql.query(
      `WITH picked AS (
         SELECT DISTINCT c.referrer_id FROM vr_referral_commissions c
         WHERE c.notified_at IS NULL AND c.revoked_at IS NULL 
           AND NOT EXISTS (
             SELECT 1 FROM vr_referral_commissions n
             WHERE n.referrer_id = c.referrer_id AND n.notified_at > now() - interval '5 minutes'
           )
         LIMIT $1
       ), marked AS (
         UPDATE vr_referral_commissions SET notified_at = now()
         WHERE notified_at IS NULL AND revoked_at IS NULL 
           AND referrer_id IN (SELECT referrer_id FROM picked)
         RETURNING referrer_id, amount
       )
       SELECT referrer_id::text AS "referrerId", SUM(amount)::text AS total, COUNT(*)::int AS count
       FROM marked GROUP BY referrer_id`,
      [BATCH_ONE_MESSAGE],
    );
    if (!rows.length) break;
    const stamp = Date.now();
    await Promise.all(rows.map((row) => sendNotification('referral_commission', row.referrerId, {
      amount: Number(row.total).toFixed(4).replace(/0+$/, '').replace(/\.$/, ''),
      count: String(row.count),
      date: new Date().toISOString(),
    }, { eventId: `referral_commission_${row.referrerId}_${stamp}` })));
    sent += rows.length;
    await sleep(Math.max(0, 1000 - (Date.now() - batchStartedAt)));
  }
  return sent;
}

async function hasPendingWork() {
  const rows = await sql.query(
    `SELECT (EXISTS (SELECT 1 FROM vr_notification_jobs WHERE status = 'pending')
          OR EXISTS (SELECT 1 FROM vr_referral_commissions WHERE notified_at IS NULL AND revoked_at IS NULL)) AS pending`,
  );
  return rows[0]?.pending === true;
}

async function runProcessor() {
  const startedAt = Date.now();
  // قفل واحد عام: لا يعمل مرسلان معًا فلا يتجاوز المعدّل ولا يتكرر الإرسال.
  const lease = await sql.query(
    `INSERT INTO vr_notification_lease (id, locked_until) VALUES (1, now() + make_interval(secs => $1::int))
     ON CONFLICT (id) DO UPDATE SET locked_until = EXCLUDED.locked_until
       WHERE vr_notification_lease.locked_until <= now()
     RETURNING id`,
    [LEASE_SECONDS],
  );
  if (!lease.length) return { busy: true, processed: 0 };
  let processed = 0;
  let digests = 0;
  try {
    while (Date.now() - startedAt < TIME_BUDGET_MS) {
      // مهمة تنتظر retry_after توقف الطابور كله: حد Telegram على البوت لا على المهمة.
      const jobs = await sql.query(
        `SELECT id::text AS id, event_key, kind, payload, cursor::text AS cursor, created_at::text AS created_at
         FROM vr_notification_jobs
         WHERE status = 'pending'
           AND NOT EXISTS (SELECT 1 FROM vr_notification_jobs WHERE status = 'pending' AND not_before > now())
         ORDER BY id LIMIT 1`,
      );
      if (!jobs.length) break;
      await runJob(jobs[0], startedAt);
      processed += 1;
    }
    digests = await sendCommissionDigests(startedAt);
  } finally {
    await sql.query(`UPDATE vr_notification_lease SET locked_until = now() WHERE id = 1`);
  }
  return { busy: false, processed, digests };
}

// يشغّل الطابور في الخلفية بعد رد الطلب الحالي (waitUntil) إن وُجد عمل معلّق.
// بلا cron خارجي: يُستدعى بعد إنشاء أي مهمة، وبحد أقصى مرة كل 30 ثانية لكل نسخة عند نشاط المستخدمين.
// خارج Vercel (اختبارات/تطوير) لا يوجد waitUntil فلا يفعل شيئًا.
const KICK_INTERVAL_MS = 30_000;
let lastKickAt = 0;

export function kickNotifications({ force = false } = {}) {
  const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof context?.waitUntil !== 'function') return;
  const now = Date.now();
  if (!force && now - lastKickAt < KICK_INTERVAL_MS) return;
  lastKickAt = now;
  context.waitUntil((async () => {
    try {
      if (await hasPendingWork()) await runProcessor();
    } catch (error) {
      console.error('Notification kick failed:', error instanceof Error ? error.message : 'unknown');
    }
  })());
}

export async function processNotificationJobs(req, res) {
  assertCron(req);
  ok(res, await runProcessor());
}
