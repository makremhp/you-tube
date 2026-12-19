import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireAdmin } from './auth.js';
import { defaultNotificationImage, notificationTypes } from '../api/telegram/bot-messages.js';

/*
 * صور إشعارات البوت القابلة للتبديل من لوحة الإدارة (لكل نوع إشعار صورة).
 * تُحفظ في vr_notification_images؛ بدون صورة محفوظة تُستخدم الصورة الافتراضية من api/telegram/images.
 */

const MAX_IMAGE_BYTES = 1024 * 1024; // كل إشعار يرفع الصورة إلى Telegram، لذلك نبقيها خفيفة.
const CACHE_TTL_MS = 60_000;

// يحفظ الوعد نفسه فتشاركه دفعة الإرسال المتوازية بدل استعلام لكل مستلم.
const cache = new Map();

function readType(value) {
  const type = typeof value === 'string' ? value.trim() : '';
  if (!notificationTypes().some((item) => item.id === type)) throw new HttpError(400, 'نوع الإشعار غير معروف');
  return type;
}

function sniffMime(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  return null;
}

function readImage(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'صيغة الصورة غير صالحة');
  const match = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value.trim());
  if (!match) throw new HttpError(400, 'الصورة يجب أن تكون بصيغة JPG أو PNG');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length) throw new HttpError(400, 'الصورة فارغة');
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'حجم الصورة أكبر من 1MB');
  // نعتمد على محتوى الملف الفعلي وليس على ما يدّعيه المرسل.
  const mime = sniffMime(bytes);
  if (!mime) throw new HttpError(400, 'محتوى الملف ليس صورة صالحة');
  return { mime, data: bytes.toString('base64') };
}

// الصورة المخصّصة لإشعار ما أو null. أي خطأ في القاعدة يعني الصورة الافتراضية ولا يعطّل الإرسال.
export function getNotificationImageOverride(templateId, { fresh = false } = {}) {
  const hit = cache.get(templateId);
  if (!fresh && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise;
  const promise = (async () => {
    if (!sql) return null;
    const rows = await sql.query(
      `SELECT mime, data, version FROM vr_notification_images WHERE template_id = $1`,
      [templateId],
    );
    const row = rows[0];
    return row ? { bytes: Buffer.from(row.data, 'base64'), mime: row.mime, version: row.version } : null;
  })().catch((error) => {
    if (cache.get(templateId)?.promise === promise) cache.delete(templateId);
    console.error('Notification image lookup failed:', error instanceof Error ? error.message : 'unknown');
    return null;
  });
  cache.set(templateId, { at: Date.now(), promise });
  return promise;
}

// عام: يخدم الصورة الحالية. الرابط يحمل ?v=<الإصدار> ويُتأكد أنه يطابق ما في القاعدة قبل الرد.
export async function serveNotificationImage(req, res, typeValue, wantedVersion) {
  const type = readType(typeValue);
  let custom = await getNotificationImageOverride(type);
  const wanted = typeof wantedVersion === 'string' ? wantedVersion : '';
  if (wanted && wanted !== (custom?.version ?? 'default')) custom = await getNotificationImageOverride(type, { fresh: true });
  const image = custom ?? await defaultNotificationImage(type);
  if (!image?.bytes) throw new HttpError(404, 'Not found');
  res.setHeader('Content-Type', image.mime === 'image/png' ? 'image/png' : 'image/jpeg');
  res.setHeader('Content-Length', String(image.bytes.length));
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).end(image.bytes);
}

// للمشرف فقط: كل أنواع الإشعارات مع إصدار الصورة المخصّصة (null = الافتراضية).
export async function listNotificationImages(req, res) {
  await requireAdmin(req);
  const rows = await sql.query(`SELECT template_id, version FROM vr_notification_images`);
  const versions = new Map(rows.map((row) => [String(row.template_id), String(row.version)]));
  ok(res, notificationTypes().map(({ id, category, title, description }) => ({
    id, category, title, description, version: versions.get(id) ?? null,
  })));
}

// للمشرف فقط: image = data URL لتبديل الصورة، أو image = null لاسترجاع الافتراضية.
export async function setNotificationImage(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const type = readType(body.type);

  if (body.image === null) {
    await sql.query(`DELETE FROM vr_notification_images WHERE template_id = $1`, [type]);
    cache.delete(type);
    await recordImageAudit(admin.id, type, 'reset');
    ok(res, { type, version: null });
    return;
  }

  const image = readImage(body.image);
  const version = String(Date.now());
  await sql.query(
    `INSERT INTO vr_notification_images (template_id, mime, data, version, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (template_id) DO UPDATE
       SET mime = EXCLUDED.mime, data = EXCLUDED.data, version = EXCLUDED.version, updated_at = now()`,
    [type, image.mime, image.data, version],
  );
  cache.delete(type);
  await recordImageAudit(admin.id, type, 'updated');
  ok(res, { type, version });
}

async function recordImageAudit(adminId, type, status) {
  try {
    await sql.query(
      `INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
       VALUES ($1, $2, $3, $4)`,
      [adminId, 'settings', `notification-image-${type}`, status],
    );
  } catch (error) {
    console.error('Admin audit log write failed:', error instanceof Error ? error.message : 'unknown');
  }
}
