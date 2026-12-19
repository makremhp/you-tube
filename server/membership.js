import { timingSafeEqual } from 'node:crypto';
import { sql } from './db.js';
import { HttpError, ok } from './errors.js';
import { channelMembershipState, publicChannelHandle, requireUser } from './auth.js';
import { TELEGRAM_RETENTION_DAYS } from './config.js';
import { getTaskRewardSettings } from './settings.js';
import { expireStaleDeposits } from './wallet.js';

async function reverseLostMembershipRewards(userId, memberships) {
  const { telegramTaskReward } = await getTaskRewardSettings();
  const payload = memberships.map((item) => ({
    campaign_id: item.campaignId,
    completed_at: item.completedAt,
    fallback_reward: telegramTaskReward,
  }));
  const rows = await sql.query(
    `WITH candidates AS (
       SELECT campaign_id, completed_at, fallback_reward
       FROM jsonb_to_recordset($2::jsonb)
         AS item(campaign_id BIGINT, completed_at TIMESTAMPTZ, fallback_reward NUMERIC)
     ), revoked AS (
       UPDATE vr_completions AS completion
       SET status = 'membership_lost',
           reward = COALESCE(completion.reward, candidates.fallback_reward)
       FROM candidates
       WHERE completion.campaign_id = candidates.campaign_id
         AND completion.user_id = $1
         AND completion.status = 'completed'
         AND completion.completed_at = candidates.completed_at
         AND completion.completed_at > now() - make_interval(days => $3::int)
       RETURNING completion.campaign_id, completion.reward, completion.completed_at
     ), debit AS (
       UPDATE vr_users
       SET earned_balance = earned_balance - (SELECT COALESCE(SUM(reward), 0) FROM revoked)
       WHERE id = $1 AND EXISTS (SELECT 1 FROM revoked)
       RETURNING id
     ), commission_revoked AS (
       UPDATE vr_referral_commissions AS commission
       SET revoked_at = now()
       FROM revoked
       WHERE commission.earning_key = 'task:' || revoked.campaign_id || ':' || $1::bigint || ':' || extract(epoch FROM revoked.completed_at)
         AND commission.revoked_at IS NULL
       RETURNING commission.referrer_id, commission.amount
     ), commission_debit AS (
       UPDATE vr_users SET earned_balance = vr_users.earned_balance - totals.total
       FROM (SELECT referrer_id, SUM(amount) AS total FROM commission_revoked GROUP BY referrer_id) AS totals
       WHERE vr_users.id = totals.referrer_id
     ), campaign_counts AS (
       UPDATE vr_campaigns AS campaign
       SET completed_count = GREATEST(0, campaign.completed_count - counts.revoked_count)
       FROM (
         SELECT campaign_id, COUNT(*)::int AS revoked_count
         FROM revoked GROUP BY campaign_id
       ) AS counts
       WHERE campaign.id = counts.campaign_id
       RETURNING campaign.id
     )
     SELECT COUNT(*)::int AS "revokedCount",
            COALESCE(SUM(reward), 0)::float8 AS "reversedAmount"
     FROM revoked`,
    [userId, JSON.stringify(payload), TELEGRAM_RETENTION_DAYS],
  );
  return {
    revokedCount: Number(rows[0]?.revokedCount ?? 0),
    reversedAmount: Number(rows[0]?.reversedAmount ?? 0),
  };
}

export async function checkTelegramMembershipOnEntry(req, res) {
  const user = await requireUser(req);
  const completions = await sql.query(
    `SELECT completion.campaign_id::text AS "campaignId",
            completion.completed_at::text AS "completedAt",
            COALESCE(completion.campaign_link, campaign.link) AS link
     FROM vr_completions AS completion
     JOIN vr_campaigns AS campaign ON campaign.id = completion.campaign_id
     WHERE completion.user_id = $1
       AND completion.status = 'completed'
       AND completion.completed_at > now() - make_interval(days => $2::int)
       AND campaign.platform = 'telegram'
     ORDER BY completion.completed_at ASC`,
    [user.id, TELEGRAM_RETENTION_DAYS],
  );

  const byChannel = new Map();
  for (const completion of completions) {
    const handle = publicChannelHandle(completion.link);
    if (!handle) continue;
    const channelTasks = byChannel.get(handle) ?? [];
    channelTasks.push(completion);
    byChannel.set(handle, channelTasks);
  }

  let checkedChannels = 0;
  let unavailableChannels = 0;
  let revokedTasks = 0;
  let reversedAmount = 0;
  const entries = [...byChannel.entries()];
  for (let offset = 0; offset < entries.length; offset += 5) {
    const batch = entries.slice(offset, offset + 5);
    const checks = await Promise.all(batch.map(async ([, tasks]) => ({
      tasks,
      state: await channelMembershipState(tasks[0].link, user.id),
    })));
    for (const check of checks) {
      if (check.state === null) {
        unavailableChannels += 1;
        continue;
      }
      checkedChannels += 1;
      if (check.state !== 'left') continue;
      const reversal = await reverseLostMembershipRewards(user.id, check.tasks);
      revokedTasks += reversal.revokedCount;
      reversedAmount += reversal.reversedAmount;
    }
  }

  ok(res, { checkedChannels, unavailableChannels, revokedTasks, reversedAmount });
}

const SWEEP_TIME_BUDGET_MS = 45_000;
const SWEEP_MAX_COMPLETIONS = 3000;

export async function sweepTelegramMemberships(req, res) {
  const secret = process.env.CRON_SECRET;
  const header = String(req.headers.authorization ?? '');
  const expected = Buffer.from(`Bearer ${secret ?? ''}`);
  const supplied = Buffer.from(header);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new HttpError(401, 'Unauthorized');
  }

  // تنظيف يومي للإيداعات المعلّقة؛ فشله لا يوقف فحص العضويات.
  try {
    await expireStaleDeposits();
  } catch (error) {
    console.error('Deposit expiry failed:', error instanceof Error ? error.message : 'unknown');
  }

  const startedAt = Date.now();
  const completions = await sql.query(
    `SELECT completion.user_id::float8 AS "userId",
            completion.campaign_id::text AS "campaignId",
            completion.completed_at::text AS "completedAt",
            COALESCE(completion.campaign_link, campaign.link) AS link
     FROM vr_completions AS completion
     JOIN vr_campaigns AS campaign ON campaign.id = completion.campaign_id
     WHERE completion.status = 'completed'
       AND completion.completed_at > now() - make_interval(days => $1::int)
       AND campaign.platform = 'telegram'
     ORDER BY completion.completed_at ASC
     LIMIT $2`,
    [TELEGRAM_RETENTION_DAYS, SWEEP_MAX_COMPLETIONS],
  );

  const groups = new Map();
  for (const completion of completions) {
    const handle = publicChannelHandle(completion.link);
    if (!handle) continue;
    const key = `${completion.userId}|${handle}`;
    const group = groups.get(key) ?? { userId: Number(completion.userId), tasks: [] };
    group.tasks.push(completion);
    groups.set(key, group);
  }

  let checked = 0;
  let unavailable = 0;
  let revokedTasks = 0;
  let reversedAmount = 0;
  let skippedForTime = 0;
  const entries = [...groups.values()];
  for (let offset = 0; offset < entries.length; offset += 5) {
    if (Date.now() - startedAt > SWEEP_TIME_BUDGET_MS) {
      skippedForTime = entries.length - offset;
      break;
    }
    const batch = entries.slice(offset, offset + 5);
    const checks = await Promise.all(batch.map(async (group) => ({
      group,
      state: await channelMembershipState(group.tasks[0].link, group.userId),
    })));
    for (const check of checks) {
      if (check.state === null) {
        unavailable += 1;
        continue;
      }
      checked += 1;
      if (check.state !== 'left') continue;
      const reversal = await reverseLostMembershipRewards(check.group.userId, check.group.tasks);
      revokedTasks += reversal.revokedCount;
      reversedAmount += reversal.reversedAmount;
    }
  }

  ok(res, { checked, unavailable, revokedTasks, reversedAmount, skippedForTime });
}
