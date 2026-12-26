import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { requireAdmin } from './auth.js';

// أكواد الإعلانات المشتركة: يقرأها كل المستخدمين، ولا يعدّلها إلا المشرف.
const MAX_CODES = 300;
const MAX_CODE_CHARS = 20_000;

export async function listAdCodes(res, includeDisabled) {
  const marker = await sql.query(`SELECT 1 FROM vr_platform_settings WHERE key = 'ad_codes'`);
  const ads = await sql.query(
    `SELECT id, name, provider, format, code, enabled, built_in AS "builtIn", updated_at AS "updatedAt"
     FROM vr_ad_codes
     WHERE $1::boolean OR enabled
     ORDER BY position, id`,
    [Boolean(includeDisabled)],
  );
  // initialized = false: لم ينشر المشرف قائمته بعد، فتبقى الواجهة على الأكواد المدمجة.
  ok(res, { initialized: marker.length > 0, ads });
}

function readAd(value, position) {
  const { id, name, provider, format, code, enabled, builtIn, updatedAt } = value ?? {};
  if (
    typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)
    || typeof name !== 'string' || name.length > 120
    || !['adstera', 'monetag'].includes(provider)
    || !['social', '320x50'].includes(format)
    || typeof code !== 'string' || !code.trim() || code.length > MAX_CODE_CHARS
    || typeof enabled !== 'boolean'
  ) {
    throw new HttpError(400, 'بيانات أحد الأكواد غير صالحة');
  }
  return { id, name, provider, format, code, enabled, builtIn: builtIn === true, updatedAt: String(updatedAt ?? '').slice(0, 10), position };
}

export async function saveAdCodes(req, res) {
  await requireAdmin(req);
  const list = req.body?.ads;
  if (!Array.isArray(list) || list.length > MAX_CODES) throw new HttpError(400, 'قائمة الأكواد غير صالحة');
  const ads = list.map(readAd);
  if (new Set(ads.map((ad) => ad.id)).size !== ads.length) throw new HttpError(400, 'يوجد معرّف كود مكرر');
  // استعلام واحد ذرّي: يحذف ما أُزيل ويحفظ الباقي ويعلّم أن القائمة نُشرت.
  await sql.query(
    `WITH input AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb)
         AS x(id text, name text, provider text, format text, code text, enabled boolean, "builtIn" boolean, "updatedAt" text, position int)
     ), removed AS (
       DELETE FROM vr_ad_codes WHERE id NOT IN (SELECT id FROM input)
     ), marked AS (
       INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ('ad_codes', 'true'::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET updated_at = now()
     )
     INSERT INTO vr_ad_codes (id, name, provider, format, code, enabled, built_in, updated_at, position)
     SELECT id, name, provider, format, code, enabled, "builtIn", "updatedAt", position FROM input
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, provider = EXCLUDED.provider, format = EXCLUDED.format, code = EXCLUDED.code,
       enabled = EXCLUDED.enabled, built_in = EXCLUDED.built_in, updated_at = EXCLUDED.updated_at, position = EXCLUDED.position`,
    [JSON.stringify(ads)],
  );
  ok(res, { initialized: true, ads });
}
