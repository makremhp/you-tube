import { neon } from '@neondatabase/serverless';

const databaseUrl = process.env.NEON_DATABASE_URL ?? process.env.DATABASE_URL;
export const sql = databaseUrl ? neon(databaseUrl) : null;

let schemaReady = null;

export function ensureSchema() {
  if (!sql) return Promise.resolve();
  if (!schemaReady) {
    schemaReady = (async () => {
      const statements = [
        `CREATE TABLE IF NOT EXISTS vr_users (
          id BIGINT PRIMARY KEY,
          first_name TEXT NOT NULL DEFAULT '',
          last_name TEXT,
          username TEXT,
          photo_url TEXT,
          language TEXT,
          advertiser_balance NUMERIC(18,6) NOT NULL DEFAULT 0,
          earned_balance NUMERIC(18,6) NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'نشط',
          banned_by_system BOOLEAN NOT NULL DEFAULT FALSE,
          invited_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_active_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS language TEXT`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS wheel_bonus_spins INTEGER NOT NULL DEFAULT 0`,
        `CREATE TABLE IF NOT EXISTS vr_wheel_spins (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL,
          kind TEXT NOT NULL,
          free_no INTEGER,
          prize NUMERIC(18,6),
          status TEXT NOT NULL,
          charge_id TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, free_no)
        )`,
        `ALTER TABLE vr_wheel_spins ADD COLUMN IF NOT EXISTS price_stars INTEGER`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS avatar_frame TEXT`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS chat_seen_at TIMESTAMPTZ`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS bubble_frame TEXT`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS trial_avatar_frame TEXT`,
        `ALTER TABLE vr_users ADD COLUMN IF NOT EXISTS trial_bubble_frame TEXT`,
        `CREATE TABLE IF NOT EXISTS vr_store_purchases (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL,
          item_id TEXT NOT NULL,
          price_stars INTEGER NOT NULL,
          status TEXT NOT NULL,
          charge_id TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS vr_store_owned_unique ON vr_store_purchases (user_id, item_id) WHERE status = 'paid'`,
        `CREATE TABLE IF NOT EXISTS vr_chat_messages (
          id BIGSERIAL PRIMARY KEY,
          user_id BIGINT NOT NULL,
          text TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `ALTER TABLE vr_chat_messages ADD COLUMN IF NOT EXISTS proof JSONB`,
        `CREATE INDEX IF NOT EXISTS vr_chat_user_time ON vr_chat_messages (user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS vr_campaigns (
          id BIGSERIAL PRIMARY KEY,
          owner_id BIGINT NOT NULL REFERENCES vr_users(id),
          platform TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          creator TEXT,
          link TEXT NOT NULL DEFAULT '',
          thumbnail TEXT,
          duration INTEGER,
          cpm NUMERIC(12,4),
          reward NUMERIC(18,6),
          price NUMERIC(18,6),
          target_count INTEGER,
          requested_views INTEGER,
          campaign_budget NUMERIC(18,6),
          viewer_share NUMERIC(8,4),
          platform_share NUMERIC(8,4),
          viewer_reward_per_view NUMERIC(18,9),
          platform_revenue_per_view NUMERIC(18,9),
          country TEXT,
          device TEXT,
          status TEXT NOT NULL DEFAULT 'نشط',
          views BIGINT NOT NULL DEFAULT 0,
          joined_count INTEGER NOT NULL DEFAULT 0,
          completed_count INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS requested_views INTEGER`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS campaign_budget NUMERIC(18,6)`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS viewer_share NUMERIC(8,4)`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS platform_share NUMERIC(8,4)`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS viewer_reward_per_view NUMERIC(18,9)`,
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS platform_revenue_per_view NUMERIC(18,9)`,
        `CREATE TABLE IF NOT EXISTS vr_campaign_requests (
          owner_id BIGINT NOT NULL REFERENCES vr_users(id),
          request_id TEXT NOT NULL,
          request_hash TEXT NOT NULL,
          campaign_id BIGINT REFERENCES vr_campaigns(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'processing',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (owner_id, request_id)
        )`,
        `CREATE TABLE IF NOT EXISTS vr_campaign_cooldowns (
          owner_id BIGINT PRIMARY KEY REFERENCES vr_users(id) ON DELETE CASCADE,
          last_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_completions (
          campaign_id BIGINT NOT NULL REFERENCES vr_campaigns(id) ON DELETE CASCADE,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          status TEXT NOT NULL,
          proof_image TEXT,
          reward NUMERIC(18,6),
          campaign_link TEXT,
          started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          completed_at TIMESTAMPTZ,
          PRIMARY KEY (campaign_id, user_id)
        )`,
        `ALTER TABLE vr_completions ADD COLUMN IF NOT EXISTS campaign_link TEXT`,
        `CREATE INDEX IF NOT EXISTS vr_completions_user_completed_idx
          ON vr_completions (user_id, completed_at DESC)
          WHERE status = 'completed'`,
        `CREATE TABLE IF NOT EXISTS vr_publish_proofs (
          id BIGSERIAL PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          images JSONB NOT NULL,
          reward NUMERIC(18,6) NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          day DATE NOT NULL DEFAULT CURRENT_DATE,
          rejection_reason TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          reviewed_at TIMESTAMPTZ
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS vr_publish_proofs_one_per_day
          ON vr_publish_proofs (user_id, day) WHERE status <> 'rejected'`,
        `CREATE INDEX IF NOT EXISTS vr_publish_proofs_user_idx
          ON vr_publish_proofs (user_id, created_at DESC)`,
        `CREATE SEQUENCE IF NOT EXISTS vr_memo_seq START 1`,
        `CREATE TABLE IF NOT EXISTS vr_deposits (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          amount NUMERIC(18,6) NOT NULL,
          method TEXT NOT NULL,
          destination TEXT NOT NULL,
          memo_tag TEXT NOT NULL,
          blockchain_tx_id TEXT,
          credited BOOLEAN NOT NULL DEFAULT FALSE,
          reason TEXT,
          status TEXT NOT NULL DEFAULT 'قيد المعالجة',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_withdrawals (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          amount NUMERIC(18,6) NOT NULL,
          method TEXT NOT NULL,
          destination TEXT NOT NULL,
          memo_tag TEXT NOT NULL,
          blockchain_tx_id TEXT,
          status TEXT NOT NULL DEFAULT 'قيد المعالجة',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_ad_rewards (
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          day DATE NOT NULL,
          count INTEGER NOT NULL DEFAULT 0,
          last_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        )`,
        `CREATE TABLE IF NOT EXISTS vr_monetag_ad_rewards (
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          day DATE NOT NULL,
          count INTEGER NOT NULL DEFAULT 0,
          last_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        )`,
        `CREATE TABLE IF NOT EXISTS vr_monetag_ad_sessions (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          day DATE NOT NULL,
          first_valued_at TIMESTAMPTZ,
          second_valued_at TIMESTAMPTZ,
          first_completed_at TIMESTAMPTZ,
          second_completed_at TIMESTAMPTZ,
          rewarded_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '1 hour')
        )`,
        `ALTER TABLE vr_monetag_ad_sessions ADD COLUMN IF NOT EXISTS required_steps INTEGER NOT NULL DEFAULT 2`,
        `ALTER TABLE vr_monetag_ad_sessions ADD COLUMN IF NOT EXISTS completed_mask INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE vr_monetag_ad_sessions ADD COLUMN IF NOT EXISTS steps_completed INTEGER NOT NULL DEFAULT 0`,
        `CREATE INDEX IF NOT EXISTS vr_monetag_ad_sessions_user_idx
          ON vr_monetag_ad_sessions (user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS vr_monetag_reward_claims (
          session_id TEXT PRIMARY KEY REFERENCES vr_monetag_ad_sessions(id),
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          day DATE NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_monetag_reward_credits (
          session_id TEXT PRIMARY KEY REFERENCES vr_monetag_ad_sessions(id),
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          day DATE NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_achievement_claims (
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          achievement_id TEXT NOT NULL,
          claim_day DATE NOT NULL,
          reward NUMERIC(18,6) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, achievement_id, claim_day)
        )`,
        // لا مفاتيح أجنبية عمدًا: سجل العمولات يبقى للمراجعة ولا يعطّل حذف المستخدم أو الحملة.
        `CREATE TABLE IF NOT EXISTS vr_referral_commissions (
          earning_key TEXT PRIMARY KEY,
          referrer_id BIGINT NOT NULL,
          referred_id BIGINT NOT NULL,
          amount NUMERIC(18,6) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          revoked_at TIMESTAMPTZ,
          notified_at TIMESTAMPTZ
        )`,
        `ALTER TABLE vr_referral_commissions ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ`,
        `CREATE TABLE IF NOT EXISTS vr_notification_jobs (
          id BIGSERIAL PRIMARY KEY,
          event_key TEXT NOT NULL UNIQUE,
          kind TEXT NOT NULL,
          payload JSONB NOT NULL,
          cursor BIGINT NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending',
          sent INTEGER NOT NULL DEFAULT 0,
          failed INTEGER NOT NULL DEFAULT 0,
          not_before TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_notification_lease (
          id INTEGER PRIMARY KEY,
          locked_until TIMESTAMPTZ NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS vr_suspicious_signals (
          id BIGSERIAL PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id),
          attempt TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'مفتوح',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_security_sessions (
          session_id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL,
          device_hash TEXT NOT NULL,
          ip_hash TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
          UNIQUE (user_id, device_hash)
        )`,
        `CREATE INDEX IF NOT EXISTS vr_security_sessions_device_idx
          ON vr_security_sessions (device_hash, last_seen_at DESC)`,
        `CREATE TABLE IF NOT EXISTS vr_api_request_nonces (
          user_id BIGINT NOT NULL,
          nonce TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
          PRIMARY KEY (user_id, nonce)
        )`,
        `CREATE INDEX IF NOT EXISTS vr_api_request_nonces_expiry_idx
          ON vr_api_request_nonces (expires_at)`,
        `CREATE TABLE IF NOT EXISTS vr_api_rate_limits (
          identity_hash TEXT NOT NULL,
          scope TEXT NOT NULL,
          window_start BIGINT NOT NULL,
          request_count INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (identity_hash, scope, window_start)
        )`,
        `CREATE INDEX IF NOT EXISTS vr_api_rate_limits_window_idx
          ON vr_api_rate_limits (window_start)`,
        `CREATE TABLE IF NOT EXISTS vr_security_events (
          id BIGSERIAL PRIMARY KEY,
          event_key TEXT NOT NULL UNIQUE,
          user_id BIGINT,
          event_type TEXT NOT NULL,
          request_path TEXT NOT NULL,
          method TEXT NOT NULL,
          ip_hash TEXT,
          device_hash TEXT,
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE INDEX IF NOT EXISTS vr_security_events_created_idx
          ON vr_security_events (created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS vr_security_events_user_idx
          ON vr_security_events (user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS vr_admin_audit_log (
          id BIGSERIAL PRIMARY KEY,
          admin_id BIGINT NOT NULL REFERENCES vr_users(id),
          collection TEXT NOT NULL,
          record_id TEXT NOT NULL,
          new_status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE TABLE IF NOT EXISTS vr_notification_deliveries (
          event_key TEXT NOT NULL,
          recipient_id BIGINT NOT NULL,
          notification_type TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'sending'
            CHECK (status IN ('sending', 'sent', 'failed', 'retryable', 'uncertain')),
          attempt_count INTEGER NOT NULL DEFAULT 1,
          last_error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (event_key, recipient_id)
        )`,
        `CREATE INDEX IF NOT EXISTS vr_notification_deliveries_status_idx
          ON vr_notification_deliveries (status, updated_at)`,
        `CREATE TABLE IF NOT EXISTS vr_platform_settings (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `INSERT INTO vr_platform_settings (key, value)
         VALUES ('maintenance', 'false'::jsonb)
         ON CONFLICT (key) DO NOTHING`,
        `CREATE INDEX IF NOT EXISTS vr_campaigns_owner_idx ON vr_campaigns (owner_id)`,
        `CREATE INDEX IF NOT EXISTS vr_campaigns_platform_status_idx ON vr_campaigns (platform, status)`,
        `CREATE INDEX IF NOT EXISTS vr_deposits_user_idx ON vr_deposits (user_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS vr_withdrawals_user_idx ON vr_withdrawals (user_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS vr_admin_audit_log_created_idx ON vr_admin_audit_log (created_at DESC)`,
        // إضافات غير تدميرية: قفل الإدارة على الحملة (يمنع المالك من إعادة تفعيل حملة أوقفتها الإدارة)
        // وذاكرة مؤقتة لنتائج فحص الشبكة (VPN/Proxy) مخزّنة بصيغة هاش فقط دون عنوان IP خام.
        `ALTER TABLE vr_campaigns ADD COLUMN IF NOT EXISTS admin_locked BOOLEAN NOT NULL DEFAULT FALSE`,
        // جلسة تصفح الإعلانات: يعدّ الخادم زمن التصفح الفعلي من نبضات الواجهة (لا من ساعة المتصفح).
        `CREATE TABLE IF NOT EXISTS vr_ad_browse_sessions (
          id TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES vr_users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          required_ms INTEGER NOT NULL,
          active_ms INTEGER NOT NULL DEFAULT 0,
          last_beat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          claimed BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        `CREATE INDEX IF NOT EXISTS vr_ad_browse_sessions_user_idx ON vr_ad_browse_sessions (user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS vr_ad_codes (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL DEFAULT '',
          provider TEXT NOT NULL,
          format TEXT NOT NULL,
          code TEXT NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          built_in BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TEXT NOT NULL DEFAULT '',
          position INTEGER NOT NULL DEFAULT 0
        )`,
        `CREATE TABLE IF NOT EXISTS vr_ip_reputation (
          ip_hash TEXT PRIMARY KEY,
          is_proxy BOOLEAN NOT NULL,
          kind TEXT,
          provider TEXT NOT NULL,
          checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        // ربط الأجهزة بالحسابات (حساب واحد لكل جهاز). device_key هاش مفتاحي لمعرّف الجهاز أو لبصمته؛ لا نخزّن أي قيمة خام.
        // لا مفتاح أجنبي عمدًا: السجل يُكتب في أول طلب قبل إنشاء صف المستخدم؛ والاستعلام يربط vr_users فحذف المستخدم يحرّر الجهاز.
        `CREATE TABLE IF NOT EXISTS vr_device_links (
          device_key TEXT NOT NULL,
          kind TEXT NOT NULL,
          user_id BIGINT NOT NULL,
          ip_hash TEXT,
          first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (device_key, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS vr_device_links_user_idx ON vr_device_links (user_id)`,
        // ترحيل من الجلسات القديمة: أقدم حساب على كل جهاز يبقى هو المالك، وما بعده يُمنع.
        `INSERT INTO vr_device_links (device_key, kind, user_id, ip_hash, first_seen_at, last_seen_at)
           SELECT device_hash, 'id', user_id, ip_hash, created_at, last_seen_at FROM vr_security_sessions
           ON CONFLICT (device_key, user_id) DO NOTHING`,
        // صور الإشعارات المخصّصة من لوحة الإدارة (بدونها تُستخدم الصورة الافتراضية من api/telegram/images).
        `CREATE TABLE IF NOT EXISTS vr_notification_images (
          template_id TEXT PRIMARY KEY,
          mime TEXT NOT NULL,
          data TEXT NOT NULL,
          version TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
        // فهارس: صفحة الإحالات، العمولات، فحص «الأحدث فقط» ليوتيوب، الطابور، وانتهاء الإيداعات.
        `CREATE INDEX IF NOT EXISTS vr_users_invited_by_idx ON vr_users (invited_by) WHERE invited_by IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS vr_referral_commissions_referrer_idx ON vr_referral_commissions (referrer_id, notified_at)`,
        `CREATE INDEX IF NOT EXISTS vr_referral_commissions_unnotified_idx ON vr_referral_commissions (referrer_id) WHERE notified_at IS NULL AND revoked_at IS NULL`,
        `CREATE INDEX IF NOT EXISTS vr_completions_user_started_idx ON vr_completions (user_id, started_at DESC)`,
        `CREATE INDEX IF NOT EXISTS vr_notification_jobs_pending_idx ON vr_notification_jobs (id) WHERE status = 'pending'`,
        `CREATE INDEX IF NOT EXISTS vr_deposits_pending_idx ON vr_deposits (created_at) WHERE status = 'قيد المعالجة'`,
      ];
      for (const statement of statements) {
        await sql.query(statement);
      }
      // فهرس فريد يمنع اعتماد معرّف معاملة خارجية واحد لأكثر من إيداع. إن وُجدت تكرارات قديمة في البيانات
      // يفشل إنشاء الفهرس فقط (دون كسر التشغيل) وتبقى الحماية عبر فحص التطبيق في server/admin.js.
      try {
        await sql.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS vr_deposits_credited_tx_unique
             ON vr_deposits (lower(blockchain_tx_id))
             WHERE credited = TRUE AND blockchain_tx_id IS NOT NULL`,
        );
      } catch (error) {
        console.error('Unique deposit tx index not created (existing duplicates?):', error instanceof Error ? error.message : 'unknown');
      }
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
