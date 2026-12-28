import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { isAdmin, requireAdmin, requireUser } from './auth.js';

const MAX_LENGTH = 500;
const COOLDOWN_SECONDS = 3;

// آخر 50 رسالة. الاسم يُختصر على الخادم حتى لا يصل الاسم الكامل لبقية المستخدمين.
export async function getChat(req, res) {
  const user = await requireUser(req);
  const rows = await sql.query(
    `SELECT m.id::float8 AS id, m.user_id::float8 AS "userId", m.text, m.created_at AS "createdAt",
            u.first_name AS "firstName", u.photo_url AS "photoUrl", u.avatar_frame AS frame, s.value->>'v' AS "frameVersion"
     FROM vr_chat_messages m
     JOIN vr_users u ON u.id = m.user_id
     LEFT JOIN vr_platform_settings s ON s.key = 'frame_image:' || u.avatar_frame
     ORDER BY m.id DESC LIMIT 50`,
  );
  ok(res, {
    isAdmin: isAdmin(user.id),
    messages: rows.reverse().map(({ userId, firstName, ...message }) => ({
      ...message,
      mine: Number(userId) === user.id,
      name: Array.from(String(firstName ?? '').trim() || 'زائر').slice(0, 5).join(''),
    })),
  });
}

export async function sendChat(req, res) {
  const user = await requireUser(req);
  const text = String(req.body?.text ?? '').trim();
  if (!text) throw new HttpError(400, 'الرسالة فارغة');
  if (Array.from(text).length > MAX_LENGTH) throw new HttpError(400, `الحد الأقصى ${MAX_LENGTH} حرف`);
  const rows = await sql.query(
    `INSERT INTO vr_chat_messages (user_id, text)
     SELECT $1::bigint, $2::text
     WHERE NOT EXISTS (SELECT 1 FROM vr_chat_messages
       WHERE user_id = $1::bigint AND created_at > now() - interval '${COOLDOWN_SECONDS} seconds')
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
