import { sql } from './db.js';
import { freeState } from './store.js';
import { HttpError, ok } from './errors.js';
import { isAdmin, requireAdmin, requireUser } from './auth.js';

const MAX_LENGTH = 26;
const ADMIN_LINK_LENGTH = 300; // الأدمن وحده يرسل روابط، ولرسالة الرابط حد أطول.
const LINK_PATTERN = /(https?:\/\/|www\.|t\.me\/|telegram\.me\/|@[a-z0-9_]{4,}|[\p{L}\p{N}-]+\.(com|net|org|io|me|co|app|xyz|info|link|ly|gg|top|site|online|store|shop|vip|ru|tk|ai|dev|cc|to)(?![a-z]))/iu;
const hasLink = (text) => LINK_PATTERN.test(text.normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF]/g, ''));

// يُستدعى من لوحة الإدارة عند اعتماد السحب؛ فشله لا يوقف الاعتماد.
export async function postWithdrawalProof(userId, proof) {
  try {
    await sql.query(`INSERT INTO vr_chat_messages (user_id, text, proof) VALUES ($1, '', $2::jsonb)`, [userId, JSON.stringify(proof)]);
  } catch (error) {
    console.error('chat proof failed:', error.message);
  }
}

// آخر رسالة من غيري، للنقطة الحمراء.
export async function getChatLatest(req, res) {
  const user = await requireUser(req);
  const [row] = await sql.query(
    `SELECT COALESCE(MAX(id), 0)::float8 AS id FROM vr_chat_messages WHERE user_id <> $1 OR proof IS NOT NULL`, [user.id]);
  ok(res, { id: Number(row?.id ?? 0) });
}
const COOLDOWN_SECONDS = 3;

// آخر 50 رسالة. الاسم يُختصر على الخادم حتى لا يصل الاسم الكامل لبقية المستخدمين.
export async function getChat(req, res) {
  const user = await requireUser(req);
  // المتصل = من فتح المحادثة خلال آخر دقيقة. نكتب مرة كل 20 ثانية على الأكثر.
  await sql.query(
    `UPDATE vr_users SET chat_seen_at = now() WHERE id = $1 AND (chat_seen_at IS NULL OR chat_seen_at < now() - interval '20 seconds')`,
    [user.id],
  );
  const online = await sql.query(
    `SELECT photo_url AS "photoUrl", count(*) OVER()::float8 AS total FROM vr_users
     WHERE chat_seen_at > now() - interval '60 seconds' ORDER BY chat_seen_at DESC LIMIT 3`,
  );
  const { active: free } = await freeState();
  const frameOf = (kind) => `CASE WHEN $1::boolean THEN COALESCE(u.trial_${kind}_frame, u.${kind}_frame) ELSE u.${kind}_frame END`;
  const rows = await sql.query(
    `SELECT m.id::float8 AS id, m.user_id::float8 AS "userId", m.text, m.proof, u.username, m.created_at AS "createdAt",
            u.first_name AS "firstName", u.photo_url AS "photoUrl", ${frameOf('avatar')} AS frame, s.value->>'v' AS "frameVersion", ${frameOf('bubble')} AS bubble
     FROM vr_chat_messages m
     JOIN vr_users u ON u.id = m.user_id
     LEFT JOIN vr_platform_settings s ON s.key = 'frame_image:' || ${frameOf('avatar')}
     ORDER BY m.id DESC LIMIT 50`,
    [free],
  );
  ok(res, {
    isAdmin: isAdmin(user.id),
    online: { count: Number(online[0]?.total ?? 0), photos: online.map((row) => row.photoUrl ?? null) },
    messages: rows.reverse().map(({ userId, firstName, username, proof, ...message }) => ({
      ...message,
      admin: isAdmin(userId),
      // اسم المستخدم يُرسل فقط مع إثبات السحب.
      proof: proof ? { ...(typeof proof === 'string' ? JSON.parse(proof) : proof), username: username ? `@${String(username).replace(/^@/, '')}` : null } : null,
      mine: Number(userId) === user.id,
      name: Array.from(String(firstName ?? '').trim() || 'زائر').slice(0, 5).join(''),
    })),
  });
}

export async function sendChat(req, res) {
  const user = await requireUser(req);
  const text = String(req.body?.text ?? '').trim();
  if (!text) throw new HttpError(400, 'الرسالة فارغة');
  const admin = isAdmin(user.id);
  const link = hasLink(text);
  // رسالة الرابط من غير الأدمن لا تُحفظ إطلاقًا.
  if (link && !admin) throw new HttpError(400, 'الروابط ممنوعة، تم حذف الرسالة');
  const limit = link ? ADMIN_LINK_LENGTH : MAX_LENGTH;
  if (Array.from(text).length > limit) throw new HttpError(400, `الحد الأقصى ${limit} حرف`);
  const rows = await sql.query(
    `INSERT INTO vr_chat_messages (user_id, text)
     SELECT $1::bigint, $2::text
     WHERE NOT EXISTS (SELECT 1 FROM vr_chat_messages
       WHERE user_id = $1::bigint AND proof IS NULL AND created_at > now() - interval '${COOLDOWN_SECONDS} seconds')
     RETURNING id`,
    [user.id, text],
  );
  if (!rows.length) throw new HttpError(429, 'انتظر ثوانٍ قبل الرسالة التالية');
  ok(res, { sent: true });
}

export async function deleteChat(req, res) {
  await requireAdmin(req);
  const id = Number(req.body?.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'رسالة غير معروفة');
  await sql.query(`DELETE FROM vr_chat_messages WHERE id = $1`, [id]);
  ok(res, { deleted: true });
}
