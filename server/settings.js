import { sql } from './db.js';
import {
  AD_DAILY_LIMIT, AD_REWARD, MONETAG_AD_DAILY_LIMIT, MONETAG_AD_REWARD,
  MONETAG_ADS_PER_REWARD, MONETAG_ADS_PER_REWARD_MAX,
  TELEGRAM_TASK_REWARD, TIKTOK_TASK_REWARD,
  getYoutubeSettings as getEnvYoutubeSettings, normalizeDepositSettings, roundMoney,
} from './config.js';

/*
 * إعدادات تُدار من لوحة الإدارة وتُحفظ في vr_platform_settings.
 * الخادم هو المرجع الوحيد: الحد اليومي والمكافأة يُقرآن من هنا عند كل طلب.
 */

export const DEFAULT_AD_SETTINGS = Object.freeze({
  monetagDailyLimit: MONETAG_AD_DAILY_LIMIT,
  monetagReward: MONETAG_AD_REWARD,
  monetagAdsPerReward: MONETAG_ADS_PER_REWARD,
  adsteraDailyLimit: AD_DAILY_LIMIT,
  adsteraReward: AD_REWARD,
  browseCardCount: 10,
  browseSeconds: Number(process.env.AD_BROWSE_SECONDS ?? 30),
  browseRefreshSeconds: 5,
  referralPercent: 20,
});

export const DEFAULT_TASK_REWARD_SETTINGS = Object.freeze({
  telegramTaskReward: TELEGRAM_TASK_REWARD,
  tiktokTaskReward: TIKTOK_TASK_REWARD,
});

/*
 * أسعار باقات المعلنين (Telegram / TikTok): الخادم هو المرجع الوحيد، وتُحفظ في vr_platform_settings بمفتاح package_pricing.
 * كل باقة: value = عدد المشتركين/المتابعين، price = سعر المعلن بالدولار. يُرفض أي نشر لا يطابق باقة محفوظة.
 */
export const DEFAULT_PACKAGE_PRICING = Object.freeze({
  tiktok: Object.freeze([
    { value: 100, price: 2 },
    { value: 200, price: 3.9 },
    { value: 350, price: 5.5 },
    { value: 500, price: 7 },
  ]),
  telegram: Object.freeze([
    { value: 100, price: 0.7 },
    { value: 300, price: 1.9 },
    { value: 500, price: 2.6 },
    { value: 700, price: 3 },
  ]),
});

function readTiers(value, fallback) {
  if (!Array.isArray(value) || value.length !== fallback.length) return fallback.map((tier) => ({ ...tier }));
  const tiers = value.map((tier) => ({ value: Number(tier?.value), price: Number(tier?.price) }));
  const valid = tiers.every((tier) => Number.isSafeInteger(tier.value) && tier.value > 0 && tier.value <= 1_000_000
    && Number.isFinite(tier.price) && tier.price >= 0.01 && tier.price <= 1_000_000);
  return valid ? tiers.map((tier) => ({ value: tier.value, price: Number(tier.price.toFixed(6)) })) : fallback.map((tier) => ({ ...tier }));
}

export function normalizePackagePricing(value) {
  const parsed = parseValue(value);
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  return {
    telegram: readTiers(source.telegram, DEFAULT_PACKAGE_PRICING.telegram),
    tiktok: readTiers(source.tiktok, DEFAULT_PACKAGE_PRICING.tiktok),
  };
}

export async function getPackagePricing() {
  const rows = await sql.query(`SELECT value::text AS settings FROM vr_platform_settings WHERE key = 'package_pricing'`);
  return normalizePackagePricing(rows[0]?.settings);
}

function parseValue(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
}

function readLimit(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && number <= 1_000_000 ? number : fallback;
}

function readAdsPerReward(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= MONETAG_ADS_PER_REWARD_MAX ? number : fallback;
}

function readReward(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0.000001 && number <= 1000 ? Number(number.toFixed(6)) : fallback;
}

function readIntRange(value, fallback, min, max) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : fallback;
}

function readPercent(value, fallback) {
  const number = Number(value);
  return value !== null && value !== '' && Number.isFinite(number) && number >= 0 && number <= 100 ? Number(number.toFixed(2)) : fallback;
}

export function normalizeAdSettings(value) {
  const parsed = parseValue(value);
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  return {
    monetagDailyLimit: readLimit(source.monetagDailyLimit, DEFAULT_AD_SETTINGS.monetagDailyLimit),
    monetagReward: readReward(source.monetagReward, DEFAULT_AD_SETTINGS.monetagReward),
    monetagAdsPerReward: readAdsPerReward(source.monetagAdsPerReward, DEFAULT_AD_SETTINGS.monetagAdsPerReward),
    adsteraDailyLimit: readLimit(source.adsteraDailyLimit, DEFAULT_AD_SETTINGS.adsteraDailyLimit),
    adsteraReward: readReward(source.adsteraReward, DEFAULT_AD_SETTINGS.adsteraReward),
    browseCardCount: readIntRange(source.browseCardCount, DEFAULT_AD_SETTINGS.browseCardCount, 1, 100),
    browseSeconds: readIntRange(source.browseSeconds, DEFAULT_AD_SETTINGS.browseSeconds, 5, 600),
    browseRefreshSeconds: readIntRange(source.browseRefreshSeconds, DEFAULT_AD_SETTINGS.browseRefreshSeconds, 2, 300),
    referralPercent: readPercent(source.referralPercent, DEFAULT_AD_SETTINGS.referralPercent),
  };
}

export function normalizeTaskRewardSettings(value) {
  const parsed = parseValue(value);
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  return {
    telegramTaskReward: readReward(source.telegramTaskReward, DEFAULT_TASK_REWARD_SETTINGS.telegramTaskReward),
    tiktokTaskReward: readReward(source.tiktokTaskReward, DEFAULT_TASK_REWARD_SETTINGS.tiktokTaskReward),
  };
}

export async function getAdSettings() {
  const rows = await sql.query(`SELECT value::text AS settings FROM vr_platform_settings WHERE key = 'ads'`);
  return normalizeAdSettings(rows[0]?.settings);
}

/*
 * إعدادات يوتيوب القابلة للتعديل من لوحة الإدارة: سعر CPM لكل مدة، ونسبة المشاهد (والمنصة = الباقي).
 * تُحفظ في vr_platform_settings بمفتاح youtube وتتقدم على متغيرات البيئة؛
 * ما لم تُحفظ قيمة يُستخدم الافتراضي من البيئة (YOUTUBE_PRICING / YOUTUBE_VIEWER_SHARE).
 * الحملات المنشورة سابقًا تحتفظ بسعرها ومكافأتها المحفوظين فيها ولا تتأثر بالتعديل.
 */
export const YOUTUBE_DURATIONS = [10, 20, 40, 80];

export function normalizeYoutubeAdminSettings(value) {
  const parsed = parseValue(value);
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const out = {};
  if (source.cpmOptions && typeof source.cpmOptions === 'object') {
    const cpmOptions = {};
    for (const duration of YOUTUBE_DURATIONS) {
      const cpm = Number(source.cpmOptions[duration]);
      if (Number.isFinite(cpm) && cpm >= 0.01 && cpm <= 1000) cpmOptions[duration] = cpm;
    }
    if (Object.keys(cpmOptions).length) out.cpmOptions = cpmOptions;
  }
  const viewerShare = Number(source.viewerShare);
  if (source.viewerShare !== undefined && Number.isFinite(viewerShare) && viewerShare >= 1 && viewerShare <= 99) out.viewerShare = viewerShare;
  return out;
}

export async function getYoutubeSettings() {
  const base = getEnvYoutubeSettings();
  let saved = {};
  try {
    const rows = await sql.query(`SELECT value::text AS settings FROM vr_platform_settings WHERE key = 'youtube'`);
    saved = normalizeYoutubeAdminSettings(rows[0]?.settings);
  } catch {
    saved = {};
  }
  const cpmOptions = Object.fromEntries(
    Object.entries({ ...base.cpmOptions, ...(saved.cpmOptions ?? {}) }).sort(([a], [b]) => Number(a) - Number(b)),
  );
  const viewerShare = saved.viewerShare ?? base.viewerShare;
  const platformShare = saved.viewerShare === undefined ? base.platformShare : Number((100 - saved.viewerShare).toFixed(4));
  const defaultCPM = Object.values(cpmOptions).includes(base.defaultCPM) ? base.defaultCPM : Number(Object.values(cpmOptions)[0] ?? 1.5);
  return { ...base, defaultCPM, viewerShare, platformShare, cpmOptions };
}

export async function getViewerReward(cpm) {
  const { viewerShare } = await getYoutubeSettings();
  return roundMoney((Number(cpm) / 1000) * (viewerShare / 100), 6);
}

// الحد الأدنى للإيداع لكل طريقة (يُقرأ عند كل طلب إيداع وعند إنشاء فاتورة Stars).
export async function getDepositSettings() {
  const rows = await sql.query(`SELECT value::text AS settings FROM vr_platform_settings WHERE key = 'deposit'`);
  return normalizeDepositSettings(rows[0]?.settings);
}

export async function getTaskRewardSettings() {
  const rows = await sql.query(`SELECT value::text AS settings FROM vr_platform_settings WHERE key = 'task_rewards'`);
  return normalizeTaskRewardSettings(rows[0]?.settings);
}

/* حدّ المزوّد ومكافأته: provider = 'monetag' | 'adstera' */
export function providerAdConfig(settings, provider) {
  return provider === 'monetag'
    ? { limit: settings.monetagDailyLimit, reward: settings.monetagReward }
    : { limit: settings.adsteraDailyLimit, reward: settings.adsteraReward };
}
