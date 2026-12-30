import { randomUUID } from 'node:crypto';
import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { isAdmin, requireAdmin, requireUser, telegramRequest } from './auth.js';
import { readImage } from './siteImages.js';
import { readText } from './validation.js';

export const MAX_STORE_PRICE = 100000;
// إطار الأدمن: لا يُباع، يستخدمه الأدمن فقط ويراه الجميع في المتجر.
const ADMIN_FRAME = 'admin';
const IMAGE_KEY = 'frame_image:';
// الإطارات التي يضيفها الأدمن تُحفظ بمفتاح store_custom كمصفوفة [{ id, name, price }].
// [المعرّف، الاسم العربي، الاسم الإنجليزي، السعر الافتراضي]. صورة كل إطار: public/assets/frames/<id>.webp
const CATALOG = [
  ['royal', 'الملكي', 'Royal', 3], ['coins', 'الثروة', 'Fortune', 3], ['emerald', 'الزمرد', 'Emerald', 3],
  ['diamond', 'الماسي', 'Diamond', 3], ['laurel', 'الغار الذهبي', 'Gold laurel', 2], ['neon', 'النيون الأحمر', 'Crimson neon', 2],
  ['blade', 'الفولاذ', 'Iron blade', 2], ['flame', 'اللهب', 'Inferno', 2], ['sakura', 'الساكورا', 'Sakura', 2],
  ['butterfly', 'الفراشة الوردية', 'Rose butterfly', 2], ['pearls', 'لؤلؤ وفيونكة', 'Pearl bow', 2], ['aura', 'الهالة', 'Aura', 1],
];
// إطارات الرسائل: المعرّف يبدأ بـ bubble- حتى لا يتعارض مع إطارات الصورة (royal و sakura موجودان في النوعين).
// الصور في public/assets/bubbles ومقاسات قصّها في src/components/bubble-frame.tsx.
const BUBBLE = 'bubble-';
// إطار رسائل الأدمن: لا يُباع، يستخدمه الأدمن فقط.
const ADMIN_BUBBLE = `${BUBBLE}admin`;
const BUBBLES = [
  ['royal', 'الملكي', 'Royal', 3], ['pirate', 'القراصنة', 'Pirate', 3],
  ['sakura', 'الساكورا', 'Sakura', 3], ['hiphop', 'الهيب هوب', 'Hip hop', 3],
];
const isBubble = (id) => String(id).startsWith(BUBBLE);
const validPrice = (price) => Number.isInteger(price) && price >= 1 && price <= MAX_STORE_PRICE;

// فترة المتجر المجاني: { until: ISO } أو { until: null } لمفتوحة حتى يغلقها الأدمن، ولا سجل = مغلقة.
// اختيارات التجربة تُحفظ في أعمدة trial_* فلا تمس الملكية ولا الإطار المشترى.
const MAX_FREE_HOURS = 720;
export async function freeState() {
  const [row] = await sql.query(`SELECT value FROM vr_platform_settings WHERE key = 'store_free'`);
  const value = typeof row?.value === 'string' ? JSON.parse(row.value) : row?.value;
  const active = Boolean(value) && (value.until === null || Date.parse(value.until) > Date.now());
  return { active, until: active ? value.until : null };
}

async function loadItems() {
  const rows = await sql.query(`SELECT key, value FROM vr_platform_settings WHERE key IN ('store', 'store_custom')`);
  const read = (key) => {
    const raw = rows.find((row) => row.key === key)?.value;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  };
  const saved = read('store') ?? {};
  const entries = [
    ...CATALOG.map(([id, name, nameEn, price]) => ({ id, name, nameEn, price })),
    ...(read('store_custom') ?? []).map((item) => ({ ...item, nameEn: item.name, custom: true })),
    ...BUBBLES.map(([id, name, nameEn, price]) => ({ id: `${BUBBLE}${id}`, name, nameEn, price })),
  ];
  return entries.map(({ price, ...item }) => ({
    ...item,
    type: isBubble(item.id) ? 'bubble' : 'avatar',
    price: validPrice(saved[item.id]?.price) ? saved[item.id].price : price,
    active: saved[item.id]?.active !== false,
  }));
}

async function imageVersions() {
  const rows = await sql.query(`SELECT key, value->>'v' AS v FROM vr_platform_settings WHERE key LIKE 'frame_image:%'`);
  return new Map(rows.map((row) => [String(row.key).slice(IMAGE_KEY.length), row.v]));
}

async function ownedIds(userId) {
  const rows = await sql.query(`SELECT item_id FROM vr_store_purchases WHERE user_id = $1 AND status = 'paid'`, [userId]);
  const owned = new Set(rows.map((row) => row.item_id));
  if (isAdmin(userId)) owned.add(ADMIN_FRAME).add(ADMIN_BUBBLE);
  return owned;
}

export async function getStore(req, res) {
  const user = await requireUser(req);
  const adminId = String(process.env.ADMIN_TELEGRAM_IDS ?? '').split(',')[0].trim();
  const free = await freeState();
  const [items, owned, rows, versions, admins] = await Promise.all([
    loadItems(), ownedIds(user.id),
    sql.query(`SELECT avatar_frame, bubble_frame, trial_avatar_frame, trial_bubble_frame FROM vr_users WHERE id = $1`, [user.id]),
    imageVersions(),
    /^\d+$/.test(adminId) ? sql.query(`SELECT photo_url FROM vr_users WHERE id = $1`, [adminId]) : [],
  ]);
  const current = (kind) => (free.active && rows[0]?.[`trial_${kind}_frame`]) || (rows[0]?.[`${kind}_frame`] ?? null);
  const equipped = current('avatar');
  const visible = items.filter((item) => item.active || owned.has(item.id)).map((item) => ({
    ...item, owned: owned.has(item.id), trial: free.active && item.active && !owned.has(item.id),
  }));
  ok(res, {
    items: [
      { id: ADMIN_FRAME, name: 'إطار الأدمن', nameEn: 'Admin frame', exclusive: true, owned: owned.has(ADMIN_FRAME), photo: admins[0]?.photo_url ?? null },
      ...visible.filter((item) => item.type === 'avatar'),
    ].map((item) => ({ ...item, v: versions.get(item.id) ?? null })),
    equipped,
    equippedVersion: versions.get(equipped) ?? null,
    bubbles: [
      { id: ADMIN_BUBBLE, name: 'رسالة الأدمن', nameEn: 'Admin message', exclusive: true, owned: owned.has(ADMIN_BUBBLE), v: null },
      ...visible.filter((item) => item.type === 'bubble'),
    ],
    equippedBubble: current('bubble'),
    free,
  });
}

export async function createStoreInvoice(req, res) {
  const user = await requireUser(req);
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_WEBHOOK_SECRET) {
    throw new HttpError(503, 'Stars payments are not configured');
  }
  const itemId = readText(req.body?.itemId, 32);
  const item = (await loadItems()).find((entry) => entry.id === itemId && entry.active);
  if (!item) throw new HttpError(404, 'Not found');
  if ((await ownedIds(user.id)).has(item.id)) throw new HttpError(409, 'Already owned');
  // طلب معلّق واحد لكل (مستخدم، إطار، سعر) حتى لا تتراكم السجلات.
  const pending = await sql.query(
    `SELECT id FROM vr_store_purchases WHERE user_id = $1 AND item_id = $2 AND price_stars = $3 AND status = 'pending' LIMIT 1`,
    [user.id, item.id, item.price],
  );
  const id = pending[0]?.id ?? randomUUID();
  if (!pending.length) {
    await sql.query(
      `INSERT INTO vr_store_purchases (id, user_id, item_id, price_stars, status) VALUES ($1, $2, $3, $4, 'pending')`,
      [id, user.id, item.id, item.price],
    );
  }
  const result = await telegramRequest('createInvoiceLink', {
    title: `إطار ${item.name}`,
    description: item.type === 'bubble' ? 'إطار لرسائلك في محادثة VidReward' : 'إطار لصورة البروفايل في VidReward',
    payload: `store:${id}`,
    currency: 'XTR', prices: [{ label: item.name, amount: item.price }],
  });
  if (!result.ok || typeof result.result !== 'string') throw new HttpError(502, 'Could not create the invoice');
  ok(res, { invoiceUrl: result.result });
}

export async function equipFrame(req, res) {
  const user = await requireUser(req);
  const itemId = req.body?.itemId === null ? null : readText(req.body?.itemId, 32);
  let trial = false;
  if (itemId !== null && !(await ownedIds(user.id)).has(itemId)) {
    trial = (await freeState()).active && (await loadItems()).some((item) => item.id === itemId && item.active);
    if (!trial) throw new HttpError(403, 'Not owned');
  }
  // عند الإزالة (itemId = null) يحدد type أيّ الإطارين يُزال.
  const bubble = itemId === null ? req.body?.type === 'bubble' : isBubble(itemId);
  const column = bubble ? 'bubble_frame' : 'avatar_frame';
  await sql.query(
    trial ? `UPDATE vr_users SET trial_${column} = $2 WHERE id = $1`
      : `UPDATE vr_users SET ${column} = $2, trial_${column} = NULL WHERE id = $1`,
    [user.id, itemId],
  );
  ok(res, { equipped: itemId });
}

const UNPAID = `p.id = $1 AND p.user_id = $2 AND p.price_stars = $3 AND p.status = 'pending'
  AND NOT EXISTS (SELECT 1 FROM vr_store_purchases o WHERE o.user_id = p.user_id AND o.item_id = p.item_id AND o.status = 'paid')`;

export async function canPayStore(id, userId, stars) {
  const rows = await sql.query(`SELECT 1 FROM vr_store_purchases p WHERE ${UNPAID}`, [id, userId, stars]);
  return rows.length > 0;
}

// من الويبهوك فقط. تعيد false إذا وجب رد النجوم.
export async function settleStorePurchase(id, userId, stars, chargeId) {
  const sameCharge = async () => (await sql.query(`SELECT 1 FROM vr_store_purchases WHERE charge_id = $1`, [chargeId])).length > 0;
  try {
    const rows = await sql.query(
      `WITH paid AS (
         UPDATE vr_store_purchases p SET status = 'paid', charge_id = $4 WHERE ${UNPAID}
         RETURNING p.user_id, p.item_id
       )
       UPDATE vr_users SET
         avatar_frame = CASE WHEN paid.item_id LIKE '${BUBBLE}%' THEN avatar_frame ELSE paid.item_id END,
         bubble_frame = CASE WHEN paid.item_id LIKE '${BUBBLE}%' THEN paid.item_id ELSE bubble_frame END,
         trial_avatar_frame = CASE WHEN paid.item_id LIKE '${BUBBLE}%' THEN trial_avatar_frame END,
         trial_bubble_frame = CASE WHEN paid.item_id LIKE '${BUBBLE}%' THEN NULL ELSE trial_bubble_frame END
       FROM paid WHERE vr_users.id = paid.user_id RETURNING vr_users.id`,
      [id, userId, stars, chargeId],
    );
    return rows.length > 0 || sameCharge();
  } catch (error) {
    // 23505: دفعتان متزامنتان للإطار نفسه؛ الثانية تُرد.
    if (error?.code !== '23505') throw error;
    return sameCharge();
  }
}

async function storeSettings() {
  const [items, versions] = await Promise.all([loadItems(), imageVersions()]);
  return {
    items: items.map((item) => ({ ...item, v: versions.get(item.id) ?? null })),
    adminFrame: { v: versions.get(ADMIN_FRAME) ?? null },
    maxPrice: MAX_STORE_PRICE,
    free: await freeState(),
  };
}

export async function getStoreSettings(req, res) {
  await requireAdmin(req);
  ok(res, await storeSettings());
}

export async function setStoreSettings(req, res) {
  await requireAdmin(req);
  const input = Array.isArray(req.body?.items) ? req.body.items : [];
  const value = {};
  for (const { id } of await loadItems()) {
    const entry = input.find((item) => item?.id === id);
    if (!entry || !validPrice(Number(entry.price))) throw new HttpError(400, `السعر عدد صحيح من 1 إلى ${MAX_STORE_PRICE} نجمة`);
    value[id] = { price: Number(entry.price), active: entry.active !== false };
  }
  await sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ('store', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)],
  );
  ok(res, await storeSettings());
}

// hours: 0 = إيقاف، null = مفتوح حتى الإيقاف، وغير ذلك عدد الساعات.
export async function setStoreFree(req, res) {
  await requireAdmin(req);
  const hours = req.body?.hours;
  if (hours !== null && !(typeof hours === 'number' && hours >= 0 && hours <= MAX_FREE_HOURS)) {
    throw new HttpError(400, `المدة من 1 إلى ${MAX_FREE_HOURS} ساعة`);
  }
  if (hours === 0) {
    await sql.query(`DELETE FROM vr_platform_settings WHERE key = 'store_free'`);
  } else {
    // فترة جديدة تبدأ دون اختيارات تجربة سابقة.
    if (!(await freeState()).active) {
      await sql.query(`UPDATE vr_users SET trial_avatar_frame = NULL, trial_bubble_frame = NULL
        WHERE trial_avatar_frame IS NOT NULL OR trial_bubble_frame IS NOT NULL`);
    }
    const until = hours === null ? null : new Date(Date.now() + hours * 3600000).toISOString();
    await sql.query(
      `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ('store_free', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify({ until })],
    );
  }
  ok(res, await freeState());
}

async function isFrame(id) {
  // صور إطارات الرسائل لا تُبدَّل من الإدارة لأن القص مضبوط على الرسم نفسه.
  return id === ADMIN_FRAME || (await loadItems()).some((item) => item.id === id && item.type === 'avatar');
}

export async function addFrame(req, res) {
  await requireAdmin(req);
  const name = readText(req.body?.name, 24);
  const price = Number(req.body?.price);
  if (!name) throw new HttpError(400, 'اكتب اسم الإطار');
  if (!validPrice(price)) throw new HttpError(400, `السعر عدد صحيح من 1 إلى ${MAX_STORE_PRICE} نجمة`);
  const image = readImage(req.body?.image);
  if (image.mime === 'image/jpeg') throw new HttpError(400, 'استخدم PNG أو WEBP بخلفية شفافة');
  const id = `c${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const upsert = (key, value, merge) => sql.query(
    `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = ${merge}, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
  // الصورة أولًا حتى لا يظهر إطار بلا صورة.
  await upsert(`${IMAGE_KEY}${id}`, { ...image, v: String(Date.now()) }, 'EXCLUDED.value');
  await upsert('store_custom', [{ id, name, price }], 'vr_platform_settings.value || EXCLUDED.value');
  ok(res, await storeSettings());
}

// image = data URL لتبديل صورة الإطار، أو null لاسترجاع الأصلية.
export async function setFrameImage(req, res) {
  await requireAdmin(req);
  const id = readText(req.body?.id, 32);
  const custom = (await loadItems()).some((item) => item.id === id && item.custom);
  if (!custom && !(await isFrame(id))) throw new HttpError(400, 'إطار غير معروف');
  if (req.body?.image === null) {
    if (custom) throw new HttpError(400, 'الإطار المضاف ليس له صورة أصلية');
    await sql.query(`DELETE FROM vr_platform_settings WHERE key = $1`, [`${IMAGE_KEY}${id}`]);
  } else {
    const image = readImage(req.body?.image);
    if (image.mime === 'image/jpeg') throw new HttpError(400, 'استخدم PNG أو WEBP بخلفية شفافة');
    await sql.query(
      `INSERT INTO vr_platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [`${IMAGE_KEY}${id}`, JSON.stringify({ ...image, v: String(Date.now()) })],
    );
  }
  ok(res, await storeSettings());
}

export async function serveFrameImage(res, id) {
  if (!(await isFrame(id))) throw new HttpError(404, 'Not found');
  const [row] = await sql.query(
    `SELECT value->>'mime' AS mime, value->>'data' AS data FROM vr_platform_settings WHERE key = $1`, [`${IMAGE_KEY}${id}`]);
  if (!row?.data) throw new HttpError(404, 'Not found');
  res.setHeader('Content-Type', row.mime === 'image/png' ? 'image/png' : 'image/webp');
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).end(Buffer.from(row.data, 'base64'));
}
