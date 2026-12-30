import { authenticate, isAdmin } from './auth.js';
import { sql, ensureSchema } from './db.js';
import { listAdCodes, saveAdCodes } from './adCodes.js';
import { HttpError, fail, ok } from './errors.js';
import { DEFAULT_WITHDRAWAL_SETTINGS } from './config.js';
import {
  completeTask,
  createCampaign,
  deleteCampaign,
  listCampaigns,
  listTasks,
  listPublicTasks,
  getCampaignImage,
  startTask,
  submitProof,
  updateCampaign,
} from './campaigns.js';
import {
  adminAction,
  adminState,
  sendAdminNotification,
  sendAdCodesFile,
  setMaintenance,
  setWithdrawalSettings,
  setDepositSettings,
  setAdSettings,
  setTaskRewardSettings,
  setPackagePricing,
  setYoutubeSettings,
  adminAdStats,
  deleteUser,
  deleteCampaignAsAdmin,
} from './admin.js';
import { getPackagePricing, getTaskRewardSettings, getYoutubeSettings } from './settings.js';
import { getSiteImageVersions, serveSiteImage, setSiteImage, setSiteImageSize } from './siteImages.js';
import {
  claimAdReward,
  startAdBrowse,
  beatAdBrowse,
  createDeposit,
  createWithdrawal,
  getBalance,
  getAdProgress,
  getUser,
  listDeposits,
  listProofs,
  listWithdrawals,
  getPublicWithdrawalSettings,
  getPublicDepositSettings,
} from './wallet.js';
import {
  completeMonetagStep,
  createMonetagSession,
  getMonetagSession,
  handleMonetagPostback,
} from './monetag.js';
import { getReferrals } from './referrals.js';
import { getAdminTexts, getPublicTexts, setAdminTexts } from './texts.js';
import { createWheelInvoice, getWheel, getWheelSettings, getWheelSpin, grantWheelSpins, setWheelSettings, spinFree } from './wheel.js';
import { addFrame, createStoreInvoice, equipFrame, getStore, getStoreSettings, serveFrameImage, setFrameImage, setStoreFree, setStoreSettings } from './store.js';
import { deleteChat, getChat, getChatLatest, sendChat } from './chat.js';
import { claimAchievement, getAchievements, getAchievementSettings, setAchievementSettings } from './achievements.js';
import { listPublishProofs, submitPublishProof } from './publishing.js';
import { checkTelegramMembershipOnEntry, sweepTelegramMemberships } from './membership.js';
import { readPositiveInteger, readText } from './validation.js';
import { getProofImages } from './proofs.js';
import { kickNotifications, processNotificationJobs } from './notificationJobs.js';
import { listNotificationImages, serveNotificationImage, setNotificationImage } from './notificationImages.js';
import { applyApiSecurity } from './security.js';
import { assertNoVpn, inspectNetwork } from './network.js';
import { handleNotificationPreview, sendAdminTestNotification } from '../api/telegram/bot-messages.js';

function isProductionEnv() {
  return process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
}

function routePath(req) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const fromQuery = url.searchParams.get('path');
  const raw = fromQuery ?? url.pathname.replace(/^\/api\/?/, '');
  return { segments: raw.split('/').filter(Boolean), query: url.searchParams };
}

const EMPTY_GET_DATA = {
  user: null,
  balance: { advertiserBalance: 0, viewerBalance: 0 },
  'admin/state': { users: [], deposits: [], withdrawals: [], campaigns: [], proofs: [], suspicious: [] },
  'withdrawal/settings': DEFAULT_WITHDRAWAL_SETTINGS,
};

export async function dispatch(req, res) {
  const { segments, query } = routePath(req);
  const method = req.method ?? 'GET';
  const resource = segments[0];
  const key = segments.join('/');

  if (method === 'GET' && key === 'youtube/settings') {
    ok(res, await getYoutubeSettings());
    return;
  }

  if (!sql) {
    if (method === 'GET' && key === 'monetag/postback') {
      fail(res, 503, 'Service unavailable');
      return;
    }
    if (method === 'GET' && key === 'admin/state') {
      fail(res, 503, 'Service unavailable');
      return;
    }
    if (method === 'GET') {
      if (key === 'achievements') {
        fail(res, 401, 'Unauthorized');
        return;
      }
      ok(res, key in EMPTY_GET_DATA ? EMPTY_GET_DATA[key] : []);
      return;
    }
    fail(res, 503, 'Service unavailable');
    return;
  }

  await ensureSchema();

  // صور المنصة عامة (تظهر قبل تسجيل الدخول وأثناء الصيانة/الحظر) ولا تحتاج مصادقة.
  if (method === 'GET' && key === 'settings/images') {
    await getSiteImageVersions(req, res);
    return;
  }
  if (method === 'GET' && resource === 'site-image' && segments.length === 2) {
    await serveSiteImage(req, res, segments[1]);
    return;
  }

  // صورة الإشعار (المخصّصة أو الافتراضية) عامة لتُعرض عبر <img> في لوحة الإدارة دون ترويسات.
  if (method === 'GET' && resource === 'notification-image' && segments.length === 2) {
    await serveNotificationImage(req, res, segments[1], query.get('v'));
    return;
  }

  if (method === 'GET' && resource === 'frame-image' && segments.length === 2) {
    await serveFrameImage(res, segments[1]);
    return;
  }

  if (method === 'GET' && key === 'monetag/postback') {
    await handleMonetagPostback(req, res, query);
    return;
  }

  if (method === 'GET' && key === 'membership/sweep') {
    await sweepTelegramMemberships(req, res);
    return;
  }

  if (method === 'GET' && key === 'notifications/process') {
    await processNotificationJobs(req, res);
    return;
  }

  // صورة الحملة عامة وقبل المصادقة وrate limit (تُحمّل عبر <img> دون ترويسات).
  if (method === 'GET' && resource === 'campaigns' && segments[2] === 'image' && segments.length === 3) {
    const id = readPositiveInteger(segments[1], Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Invalid request');
    return getCampaignImage(res, id);
  }

  // في الإنتاج لا نُرجع بيانات فارغة «ناجحة» عند غياب سر المصادقة؛ هذا خطأ إعداد يجب أن يظهر بوضوح.
  if (!process.env.TELEGRAM_BOT_TOKEN && isProductionEnv() && key !== 'youtube/settings') {
    fail(res, 503, 'Service unavailable');
    return;
  }

  const authUser = authenticate(req);
  await applyApiSecurity(req, res, authUser, key);
  // الطابور يعمل بلا cron خارجي: نشاط أي مستخدم يشغّله إن وُجد عمل معلّق (بحد أقصى مرة/30 ثانية لكل نسخة).
  if (authUser) kickNotifications();
  const adminIds = (process.env.ADMIN_TELEGRAM_IDS ?? '').split(',').map((id) => id.trim());
  const adminRequest = Boolean(authUser && adminIds.includes(String(authUser.id)));
  const maintenanceRows = await sql.query(`SELECT value::text AS enabled FROM vr_platform_settings WHERE key = 'maintenance'`);
  const maintenance = maintenanceRows[0]?.enabled === 'true';
  if (method === 'GET' && key === 'maintenance') {
    ok(res, { maintenance, isAdmin: Boolean(authUser && isAdmin(authUser.id)) });
    return;
  }
  if (method === 'GET' && key === 'network/check') {
    // تستخدمه الواجهة لإظهار شاشة الإيقاف عند اكتشاف VPN/Proxy؛ الحماية الفعلية تُطبَّق أدناه على كل عملية كتابة.
    const network = await inspectNetwork(req);
    ok(res, { vpn: network.proxy && !(authUser && isAdmin(authUser.id)), enforced: network.enforced, checked: network.checked });
    return;
  }
  if (method === 'GET' && key === 'withdrawal/settings') return getPublicWithdrawalSettings(req, res);
  if (method === 'GET' && key === 'deposit/settings') return getPublicDepositSettings(req, res);
  if (method === 'GET' && key === 'settings/rewards') {
    ok(res, await getTaskRewardSettings());
    return;
  }
  if (method === 'GET' && key === 'settings/pricing') {
    ok(res, await getPackagePricing());
    return;
  }
  if (method === 'GET' && key === 'ad-codes') return listAdCodes(res, adminRequest);
  if (maintenance && !adminRequest) {
    fail(res, 503, 'Platform is under maintenance');
    return;
  }

  if (method === 'GET') {
    if (!process.env.TELEGRAM_BOT_TOKEN || !authenticate(req)) {
      if (resource === 'admin') {
        fail(res, 401, 'Unauthorized');
        return;
      }
      // المتصفح بدون جلسة Telegram: اعرض إعلانات يوتيوب النشطة للقراءة فقط.
      if (key === 'tasks') return listPublicTasks(req, res);
      ok(res, key in EMPTY_GET_DATA ? EMPTY_GET_DATA[key] : []);
      return;
    }
    if (key === 'tasks') return listTasks(req, res, query);
    if (key === 'campaigns') return listCampaigns(req, res);
    if (key === 'user') return getUser(req, res);
    if (key === 'balance') return getBalance(req, res);
    if (key === 'referrals') return getReferrals(req, res);
    if (key === 'wheel') return getWheel(req, res);
    if (key === 'store') return getStore(req, res);
    if (key === 'chat') return getChat(req, res);
    if (key === 'chat/latest') return getChatLatest(req, res);
    if (key === 'admin/settings/store') return getStoreSettings(req, res);
    if (key === 'texts') return getPublicTexts(req, res);
    if (key === 'admin/texts') return getAdminTexts(req, res);
    if (resource === 'wheel' && segments[1] === 'spin' && segments.length === 3) return getWheelSpin(req, res, readText(segments[2], 64));
    if (key === 'achievements') return getAchievements(req, res);
    if (key === 'ads/progress') return getAdProgress(req, res);
    if (key === 'ads/progress/adstera' || key === 'ads/progress/monetag') return getAdProgress(req, res, segments[2]);
    if (resource === 'ads' && segments[1] === 'monetag' && segments[2] === 'session' && segments.length === 4) {
      return getMonetagSession(req, res, readText(segments[3], 64));
    }
    if (key === 'proofs') return listProofs(req, res);
    if (resource === 'proofs' && segments[2] === 'images' && segments.length === 3) {
      return getProofImages(req, res, readText(segments[1], 64));
    }
    if (key === 'publish/proofs') return listPublishProofs(req, res);
    if (key === 'deposits') return listDeposits(req, res);
    if (key === 'withdrawals') return listWithdrawals(req, res);
    if (key === 'admin/state') return adminState(req, res);
    if (key === 'admin/settings/wheel') return getWheelSettings(req, res);
    if (key === 'admin/settings/achievements') return getAchievementSettings(req, res);
    if (key === 'admin/ad-stats') return adminAdStats(req, res);
    if (key === 'admin/notifications/catalog') return handleNotificationPreview(req, res, query);
    if (key === 'admin/notifications/images') return listNotificationImages(req, res);
    throw new HttpError(404, 'Not found');
  }

  if (authUser && method !== 'GET' && method !== 'HEAD') {
    await assertNoVpn(req, authUser);
  }

  if (method === 'POST') {
    if (key === 'session/entry') return checkTelegramMembershipOnEntry(req, res);
    if (key === 'admin/notifications/send') return sendAdminNotification(req, res);
    if (key === 'admin/notifications/test') return sendAdminTestNotification(req, res);
    if (key === 'admin/ad-codes/send') return sendAdCodesFile(req, res);
    if (key === 'publish/proof') return submitPublishProof(req, res);
    if (key === 'achievements/claim') return claimAchievement(req, res);
    if (key === 'campaigns') return createCampaign(req, res);
    if (key === 'deposits') return createDeposit(req, res);
    if (key === 'withdrawals') return createWithdrawal(req, res);
    if (key === 'ads/reward') return claimAdReward(req, res);
    if (key === 'ads/reward/adstera') return claimAdReward(req, res, 'adstera');
    if (key === 'ads/monetag/session') return createMonetagSession(req, res);
    if (key === 'ads/browse/start') return startAdBrowse(req, res);
    if (key === 'wheel/spin') return spinFree(req, res);
    if (key === 'admin/wheel/spins') return grantWheelSpins(req, res);
    if (key === 'wheel/invoice') return createWheelInvoice(req, res);
    if (key === 'store/invoice') return createStoreInvoice(req, res);
    if (key === 'store/equip') return equipFrame(req, res);
    if (key === 'chat') return sendChat(req, res);
    if (key === 'chat/delete') return deleteChat(req, res);
    if (key === 'admin/settings/frame') return addFrame(req, res);
    if (resource === 'ads' && segments[1] === 'browse' && segments[3] === 'beat' && segments.length === 4) {
      return beatAdBrowse(req, res, readText(segments[2], 64));
    }
    if (resource === 'ads' && segments[1] === 'monetag' && segments[2] === 'session' && segments[4] === 'complete' && segments.length === 5) {
      return completeMonetagStep(req, res, readText(segments[3], 64));
    }
    if (resource === 'tasks' && segments.length === 3) {
      const id = readPositiveInteger(segments[1], Number.MAX_SAFE_INTEGER);
      if (!id) throw new HttpError(400, 'Invalid request');
      if (segments[2] === 'start') return startTask(req, res, id);
      if (segments[2] === 'complete') return completeTask(req, res, id);
      if (segments[2] === 'proof') return submitProof(req, res, id);
    }
    throw new HttpError(404, 'Not found');
  }

  if (method === 'PATCH') {
    if (key === 'admin/settings/maintenance') return setMaintenance(req, res);
    if (key === 'admin/settings/wheel') return setWheelSettings(req, res);
    if (key === 'admin/settings/store') return setStoreSettings(req, res);
    if (key === 'admin/settings/store-free') return setStoreFree(req, res);
    if (key === 'admin/settings/frame-image') return setFrameImage(req, res);
    if (key === 'admin/texts') return setAdminTexts(req, res);
    if (key === 'admin/settings/withdrawal') return setWithdrawalSettings(req, res);
    if (key === 'admin/settings/deposit') return setDepositSettings(req, res);
    if (key === 'admin/settings/ads') return setAdSettings(req, res);
    if (key === 'admin/settings/achievements') return setAchievementSettings(req, res);
    if (key === 'admin/settings/ad-codes') return saveAdCodes(req, res);
    if (key === 'admin/settings/rewards') return setTaskRewardSettings(req, res);
    if (key === 'admin/settings/pricing') return setPackagePricing(req, res);
    if (key === 'admin/settings/youtube') return setYoutubeSettings(req, res);
    if (key === 'admin/settings/images') return setSiteImage(req, res);
    if (key === 'admin/notifications/image') return setNotificationImage(req, res);
    if (key === 'admin/settings/image-size') return setSiteImageSize(req, res);
    if (resource === 'campaigns' && segments.length === 2) {
      const id = readPositiveInteger(segments[1], Number.MAX_SAFE_INTEGER);
      if (!id) throw new HttpError(400, 'Invalid request');
      return updateCampaign(req, res, id);
    }
    if (resource === 'admin' && segments.length === 3) return adminAction(req, res, segments[1], segments[2]);
    throw new HttpError(404, 'Not found');
  }

  if (method === 'DELETE') {
    if (resource === 'admin' && segments[1] === 'users' && segments.length === 3) {
      const id = readPositiveInteger(segments[2], Number.MAX_SAFE_INTEGER);
      if (!id) throw new HttpError(400, 'Invalid request');
      return deleteUser(req, res, id);
    }
    if (resource === 'admin' && segments[1] === 'campaigns' && segments.length === 3) {
      const id = readPositiveInteger(segments[2], Number.MAX_SAFE_INTEGER);
      if (!id) throw new HttpError(400, 'Invalid request');
      return deleteCampaignAsAdmin(req, res, id);
    }
    if (resource === 'campaigns' && segments.length === 2) {
      const id = readPositiveInteger(segments[1], Number.MAX_SAFE_INTEGER);
      if (!id) throw new HttpError(400, 'Invalid request');
      return deleteCampaign(req, res, id);
    }
    throw new HttpError(404, 'Not found');
  }

  throw new HttpError(405, 'Method not allowed');
}
