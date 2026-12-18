import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { isAdmin, requireUser } from './auth.js';

// صور إثبات واحد: لصاحبه أو للأدمن فقط.
export async function getProofImages(req, res, id) {
  const user = await requireUser(req);
  const task = /^PRF-(\d{1,15})-(\d{1,15})$/.exec(id ?? '');
  const publish = /^PUB-(\d{1,15})$/.exec(id ?? '');
  if (!task && !publish) throw new HttpError(400, 'Invalid request');
  const rows = task
    ? await sql.query(
      `SELECT user_id::text AS "userId", jsonb_build_array(proof_image) AS images
       FROM vr_completions WHERE campaign_id = $1 AND user_id = $2 AND proof_image IS NOT NULL`,
      [task[1], task[2]],
    )
    : await sql.query(`SELECT user_id::text AS "userId", images FROM vr_publish_proofs WHERE id = $1`, [publish[1]]);
  // 404 لغير المالك أيضًا حتى لا يُكشف وجود الإثبات.
  if (!rows.length || (rows[0].userId !== String(user.id) && !isAdmin(user.id))) throw new HttpError(404, 'Not found');
  ok(res, { images: rows[0].images });
}
