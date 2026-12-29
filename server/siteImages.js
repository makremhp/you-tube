import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireAdmin } from './auth.js';

/*
 * صور المنصة القابلة للتبديل من لوحة الإدارة.
 * كل صورة تُحفظ في vr_platform_settings بمفتاح site_image:<slot> كقيمة { mime, data(base64), v }.
 * بدون صورة محفوظة تستخدم الواجهة الملف الافتراضي من public/assets.
 */

export const SITE_IMAGE_SLOTS = Object.freeze([
  'logo', 'stars', 'web3', 'binance', 'balance', 'monetag', 'adstera', 'maintenance', 'banned',
]);

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const KEY_PREFIX = 'site_image:';
const SIZE_PREFIX = 'site_image_size:';
const MIN_SIDE = 8;
const MAX_SIDE = 1200;

function readSlot(value) {
  const slot = typeof value === 'string' ? value.trim() : '';
  if (!SITE_IMAGE_SLOTS.includes(slot)) throw new HttpError(400, 'موضع الصورة غير معروف');
  return slot;
}

function sniffMime(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function readImage(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'صيغة الصورة غير صالحة');
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value.trim());
  if (!match) throw new HttpError(400, 'الصورة يجب أن تكون بصيغة JPG أو PNG أو WEBP');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length) throw new HttpError(400, 'الصورة فارغة');
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'حجم الصورة أكبر من 2MB');
  // نعتمد على محتوى الملف الفعلي وليس على ما يدّعيه المرسل.
  const mime = sniffMime(bytes);
  if (!mime) throw new HttpError(400, 'محتوى الملف ليس صورة صالحة');
  return { mime, data: bytes.toString('base64') };
}

function readSide(value, label) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < MIN_SIDE || number > MAX_SIDE) {
    throw new HttpError(400, `${label} يجب أن يكون عددًا صحيحًا بين ${MIN_SIDE} و${MAX_SIDE} بكسل`);
  }
  return number;
}

// عام: { images: { slot: version }, sizes: { slot: { width, height } } } لتبني الواجهة روابط مخزَّنة مؤقتًا وتطبّق الأحجام.
export async function getSiteImageVersions(req, res) {
  const rows = await sql.query(
    `SELECT key,
            CASE WHEN key LIKE 'site_image_size:%' THEN value::text ELSE value->>'v' END AS v
     FROM vr_platform_settings WHERE key LIKE 'site_image%'`,
  );
  const images = {};
  const sizes = {};
  for (const row of rows) {
    const key = String(row.key);
    if (key.startsWith(SIZE_PREFIX)) {
      const slot = key.slice(SIZE_PREFIX.length);
      if (!SITE_IMAGE_SLOTS.includes(slot)) continue;
      try {
        const parsed = JSON.parse(row.v);
        const width = Number.isSafeInteger(parsed?.width) ? parsed.width : null;
        const height = Number.isSafeInteger(parsed?.height) ? parsed.height : null;
        if (width || height) sizes[slot] = { width, height };
      } catch { /* قيمة تالفة تُتجاهل */ }
    } else if (key.startsWith(KEY_PREFIX)) {
      const slot = key.slice(KEY_PREFIX.length);
      if (SITE_IMAGE_SLOTS.includes(slot) && row.v) images[slot] = String(row.v);
    }
  }
  ok(res, { images, sizes });
}

// عام: يخدم الصورة نفسها. الرابط يحمل ?v=<الإصدار> لذلك يمكن تخزينه مؤقتًا بأمان.
export async function serveSiteImage(req, res, slotValue) {
  const slot = readSlot(slotValue);
  const rows = await sql.query(
    `SELECT value->>'mime' AS mime, value->>'data' AS data FROM vr_platform_settings WHERE key = $1`,
    [`${KEY_PREFIX}${slot}`],
  );
  const row = rows[0];
  if (!row?.data) throw new HttpError(404, 'Not found');
  const bytes = Buffer.from(row.data, 'base64');
  res.setHeader('Content-Type', row.mime === 'image/png' || row.mime === 'image/webp' ? row.mime : 'image/jpeg');
  res.setHeader('Content-Length', String(bytes.length));
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).end(bytes);
}

// للمشرف فقط: image = data URL لتبديل الصورة، أو image = null لاسترجاع الافتراضية.
export async function setSiteImage(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const slot = readSlot(body.slot);
  const key = `${KEY_PREFIX}${slot}`;

  if (body.image === null) {
    await sql.query(`DELETE FROM vr_platform_settings WHERE key = $1`, [key]);
    await recordImageAudit(admin.id, slot, 'reset');
    ok(res, { slot, version: null });
    return;
  }

  const image = readImage(body.image);
  const version = String(Date.now());
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify({ ...image, v: version })],
  );
  await recordImageAudit(admin.id, slot, 'updated');
  ok(res, { slot, version });
}

// للمشرف فقط: width / height بالبكسل لكل صورة. null للحقلين معًا = استرجاع الحجم الافتراضي.
export async function setSiteImageSize(req, res) {
  const admin = await requireAdmin(req);
  const body = req.body ?? {};
  const slot = readSlot(body.slot);
  const width = readSide(body.width, 'العرض');
  const height = readSide(body.height, 'الارتفاع');
  const key = `${SIZE_PREFIX}${slot}`;

  if (width === null && height === null) {
    await sql.query(`DELETE FROM vr_platform_settings WHERE key = $1`, [key]);
    await recordImageAudit(admin.id, slot, 'size-reset');
    ok(res, { slot, width: null, height: null });
    return;
  }

  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify({ width, height })],
  );
  await recordImageAudit(admin.id, slot, `size-${width ?? 'auto'}x${height ?? 'auto'}`);
  ok(res, { slot, width, height });
}

async function recordImageAudit(adminId, slot, status) {
  try {
    await sql.query(
      `INSERT INTO vr_admin_audit_log (admin_id, collection, record_id, new_status)
       VALUES ($1, $2, $3, $4)`,
      [adminId, 'settings', `site-image-${slot}`, status],
    );
  } catch (error) {
    console.error('Admin audit log write failed:', error instanceof Error ? error.message : 'unknown');
  }
}
