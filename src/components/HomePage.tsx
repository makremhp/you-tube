import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PaperNav } from '@/components/paper';
import {
  Award, History, LayoutDashboard, Megaphone, Plus, WalletCards,
} from 'lucide-react';
import { SiTelegram, SiTiktok, SiYoutube } from 'react-icons/si';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLanguage } from '@/i18n';
import { SiteImage, SiteImageBox } from '@/lib/siteImages';
import {
  createUniqueIdentifier,
  formatUsd, getTelegramUser,
  getTelegramUserFromHash, ToastViewport, Sidebar,
  Header, WatchPanel,
  type AdvertisementSession, type AdvertisementSessionStatus, type AppScreen,
  type DepositRecord, type PromotionCampaign, type TaskProof, type TelegramUser,
  type ToastTone, type ToastMessage, type Video, type WithdrawRecord,
} from '@/legacy/shared';
import {
  apiDelete, apiGet, apiPatch, apiPost, toDepositRecord, toPromotion, toTaskProof, toVideo, toWithdrawRecord,
  ApiError, type ApiBalance, type ApiCampaignRow, type ApiHistoryRecordRow, type ApiProofRecordRow,
} from '@/lib/api';
import { AddVideo } from '@/pages/AddCampaignPage';
import { CampaignsPage } from '@/pages/CampaignsPage';
import { CampaignDetailsPage } from '@/pages/CampaignDetailsPage';
import { DepositPage } from '@/pages/DepositPage';
import { DepositHistoryPage } from '@/pages/DepositHistoryPage';
import { WithdrawHistoryPage } from '@/pages/WithdrawHistoryPage';
import { CreatorOverview } from '@/pages/OverviewPage';
import { PlatformTasksPage } from '@/pages/PlatformTasksPage';
import { TikTokTaskPage } from '@/pages/TikTokTaskPage';
import { PublishingSystemPage } from '@/pages/PublishingPage';
import { ViewerView } from '@/pages/ViewerPage';
import { WithdrawPage } from '@/pages/WithdrawPage';
import { AdsPage } from '@/pages/AdsPage';
import { AchievementsPage } from '@/pages/AchievementsPage';
import { StorePage } from '@/pages/StorePage';
import { AdminConsole } from '@/pages/AdminConsole';

const WATCH_COMPLETION_RATIO = 0.95;
// غياب مرصود (إخفاء/blur) أقصر من هذا يُعدّ وميضًا وهميًا فقط؛ أي غياب أطول يُقيَّم ويُشعَر المستخدم إن كان مبكرًا.
const MIN_AWAY_MS = 500;
// أحداث عودة بلا أي مغادرة مرصودة خلال هذه المدة بعد الضغط تُعدّ وهمية (نافذة منبثقة مثلًا).
const MIN_UNOBSERVED_RETURN_MS = 1500;

function notificationStartDestination(): { mode: 'creator' | 'viewer'; screen: AppScreen } | null {
  if (typeof window === 'undefined') return null;
  const webApp = window.Telegram?.WebApp;
  const initParams = webApp?.initDataUnsafe as { start_param?: string } | undefined;
  const search = new URLSearchParams(window.location.search);
  const payload = initParams?.start_param ?? search.get('tgWebAppStartParam') ?? search.get('startapp') ?? '';
  if (payload === 'withdrawals') return { mode: 'viewer', screen: 'withdraw-history' };
  if (payload === 'deposit') return { mode: 'creator', screen: 'deposit' };
  if (payload === 'deposit-history') return { mode: 'creator', screen: 'deposit-history' };
  if (payload === 'campaigns') return { mode: 'creator', screen: 'campaigns' };
  if (payload === 'referrals') return { mode: 'viewer', screen: 'publish' };
  if (payload === 'tiktok-tasks' || payload === 'proofs') return { mode: 'viewer', screen: 'tiktok-tasks' };
  if (payload === 'telegram-tasks') return { mode: 'viewer', screen: 'telegram-tasks' };
  if (payload === 'home') return null;
  const task = /^task_(telegram|tiktok|youtube)_\d+$/.exec(payload);
  if (task?.[1] === 'tiktok') return { mode: 'viewer', screen: 'tiktok-tasks' };
  if (task?.[1] === 'telegram') return { mode: 'viewer', screen: 'telegram-tasks' };
  if (task?.[1] === 'youtube') return { mode: 'viewer', screen: 'watch' };
  return null;
}

type HomePageProps = {
  initialMode: 'creator' | 'viewer';
  initialScreen: 'watch' | 'add' | null;
  onModeChange: (mode: 'creator' | 'viewer') => void;
};

export function HomePage({ initialMode, initialScreen, onModeChange }: HomePageProps) {
  const { t, language } = useLanguage();
  const [notificationDestination] = useState(notificationStartDestination);
  const [browserEarningPage] = useState(() => new URLSearchParams(window.location.search).get('view') === 'earn');
  const [mode, setMode] = useState<'creator' | 'viewer' | 'admin'>(() => browserEarningPage ? 'viewer' : notificationDestination?.mode ?? initialMode);
  const [adminEnabled, setAdminEnabled] = useState(false);
  const [screen, setScreen] = useState<AppScreen>(() => browserEarningPage
    ? 'watch'
    : notificationDestination?.screen ?? initialScreen ?? (initialMode === 'viewer' ? 'watch' : 'overview'));
  const [telegramUser, setTelegramUser] = useState<TelegramUser | null>(() => getTelegramUser() ?? getTelegramUserFromHash());
  const [insideTelegram, setInsideTelegram] = useState(() => !browserEarningPage && Boolean(window.Telegram?.WebApp?.initData));
  const [videos, setVideos] = useState<Video[]>([]);
  const [taskVideos, setTaskVideos] = useState<Video[]>([]);
  const [taskProofs, setTaskProofs] = useState<TaskProof[]>([]);
  const taskProofsRef = useRef<TaskProof[]>([]);
  taskProofsRef.current = taskProofs;
  const [platformCampaigns, setPlatformCampaigns] = useState<PromotionCampaign[]>([]);
  const [taskCampaigns, setTaskCampaigns] = useState<PromotionCampaign[]>([]);
  const [completedVideoIds, setCompletedVideoIds] = useState<Set<number>>(() => new Set());
  const [tab, setTab] = useState<'all' | 'active' | 'drafts'>('all');
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);
  const [selectedTikTokTask, setSelectedTikTokTask] = useState<PromotionCampaign | null>(null);
  const [selectedCampaignDetail, setSelectedCampaignDetail] = useState<{ video?: Video; campaign?: PromotionCampaign } | null>(null);
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [advertiserBalance, setAdvertiserBalance] = useState(0);
  const [viewerBalance, setViewerBalance] = useState(0);
  const [banned, setBanned] = useState(false);
  const [initialDataLoaded, setInitialDataLoaded] = useState(false);
  const bannedRef = useRef(false);
  const [depositHistory, setDepositHistory] = useState<DepositRecord[]>([]);
  const [withdrawHistory, setWithdrawHistory] = useState<WithdrawRecord[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [watchSession, setWatchSession] = useState<AdvertisementSession | null>(null);
  const watchElapsedRef = useRef(0);
  const watchSegmentStartedRef = useRef<number | null>(null);
  const watchLeftAtRef = useRef<number | null>(null);
  const watchSessionRef = useRef<AdvertisementSession | null>(null);
  const creditedVideosRef = useRef(new Set<number>());
  const ownCampaignsRequestRef = useRef(0);
  const ownCampaignsMutationRef = useRef(0);
  const toastSequenceRef = useRef(0);
  const auditedInitDataRef = useRef('');

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (webApp?.initData && !browserEarningPage) {
      webApp.ready();
      webApp.expand();
      setTelegramUser(webApp.initDataUnsafe?.user ?? null);
      setInsideTelegram(true);
    }
  }, [browserEarningPage]);

  const saveWatchSession = (
    video: Video,
    elapsedMs = watchElapsedRef.current,
    status: AdvertisementSessionStatus = elapsedMs >= video.duration * 1000 ? 'completed' : 'paused',
    stoppedAt = Date.now(),
  ) => {
    const previousSession = watchSessionRef.current;
    const nextSession: AdvertisementSession = {
      id: previousSession?.videoId === video.id ? previousSession.id : createUniqueIdentifier('ADS'),
      videoId: video.id,
      elapsedMs: Math.min(elapsedMs, video.duration * 1000),
      requiredMs: video.duration * 1000,
      status,
      lastStartedAt: previousSession?.lastStartedAt,
      lastStoppedAt: status === 'active' ? previousSession?.lastStoppedAt : stoppedAt,
      credited: creditedVideosRef.current.has(video.id),
    };
    watchSessionRef.current = nextSession;
    setWatchSession((current) => current?.id === nextSession.id && current.status === nextSession.status ? current : nextSession);
    try {
      window.localStorage.setItem(`vidreward.watch.${video.id}`, JSON.stringify(nextSession));
    } catch {
      // Local storage may be unavailable in a restricted browser context.
    }
  };

  const notify = useCallback((tone: ToastTone, title: string, message: string) => {
    const id = ++toastSequenceRef.current;
    setToasts((current) => [...current.slice(-3), { id, tone, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);

  // يطبّق قائمة إعلانات المعلن القادمة من الخادم ويُزامن صفحة تفاصيل الإعلان المفتوحة معها.
  const applyOwnCampaigns = useCallback((rows: ApiCampaignRow[]) => {
    const nextVideos = rows.filter((row) => row.platform === 'youtube').map(toVideo);
    const nextCampaigns = rows.filter((row) => row.platform !== 'youtube').map(toPromotion);
    setVideos(nextVideos);
    setPlatformCampaigns(nextCampaigns);
    setSelectedCampaignDetail((current) => {
      if (!current) return current;
      if (current.video) {
        const currentId = current.video.id;
        const fresh = nextVideos.find((item) => item.id === currentId);
        return fresh ? { video: fresh } : null;
      }
      if (current.campaign) {
        const currentId = current.campaign.id;
        const fresh = nextCampaigns.find((item) => item.id === currentId);
        return fresh ? { campaign: fresh } : null;
      }
      return current;
    });
  }, []);

  const refreshData = useCallback(async () => {
    const campaignsRequest = ++ownCampaignsRequestRef.current;
    try {
      const [balance, ownCampaigns, tasks, proofs, deposits, withdrawals] = await Promise.all([
        apiGet<ApiBalance>('balance'),
        apiGet<ApiCampaignRow[]>('campaigns'),
        apiGet<ApiCampaignRow[]>('tasks'),
        apiGet<ApiProofRecordRow[]>('proofs'),
        apiGet<ApiHistoryRecordRow[]>('deposits'),
        apiGet<ApiHistoryRecordRow[]>('withdrawals'),
      ]);
      setAdvertiserBalance(Number(balance?.advertiserBalance ?? 0));
      setViewerBalance(Number(balance?.viewerBalance ?? 0));
      // لا نطبّق نتيجة قديمة فوق نتيجة أحدث أو أثناء تنفيذ حذف/إيقاف/نشر.
      if (campaignsRequest === ownCampaignsRequestRef.current && ownCampaignsMutationRef.current === 0) {
        applyOwnCampaigns(ownCampaigns);
      }
      // الحملات الموقوفة أو غير النشطة لا تظهر للمستخدمين في المهام النشطة.
      const activeTasks = tasks.filter((row) => row.status === 'نشط');
      setTaskVideos(activeTasks.filter((row) => row.platform === 'youtube').map(toVideo));
      setTaskCampaigns(activeTasks.filter((row) => row.platform !== 'youtube').map(toPromotion));
      const completedIds = new Set(tasks.filter((row) => row.platform === 'youtube' && row.completed).map((row) => Number(row.id)));
      creditedVideosRef.current = new Set([...creditedVideosRef.current, ...completedIds]);
      setCompletedVideoIds(completedIds);
      setTaskProofs(proofs.map(toTaskProof));
      setDepositHistory(deposits.map((row) => toDepositRecord(row, language)));
      setWithdrawHistory(withdrawals.map((row) => toWithdrawRecord(row, language)));
      bannedRef.current = false;
      setBanned(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403 && error.message === 'Account banned') {
        bannedRef.current = true;
        setBanned(true);
        return;
      }
      notify('warning', 'تعذر تحميل البيانات', 'تعذر الاتصال بالخادم. أعد المحاولة بعد قليل.');
    }
  }, [language, notify, applyOwnCampaigns]);

  // تحديث الرصيد دوريًا وعند العودة للتطبيق حتى لا تظهر قيمة قديمة بعد تعديل الإدارة.
  const refreshBalance = useCallback(async () => {
    if (!window.Telegram?.WebApp?.initData) return;
    try {
      const balance = await apiGet<ApiBalance>('balance');
      setAdvertiserBalance(Number(balance?.advertiserBalance ?? 0));
      setViewerBalance(Number(balance?.viewerBalance ?? 0));
      if (bannedRef.current) {
        bannedRef.current = false;
        setBanned(false);
        void refreshData();
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 403 && error.message === 'Account banned') {
        bannedRef.current = true;
        setBanned(true);
      }
    }
  }, [refreshData]);

  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') void refreshBalance(); };
    const timer = window.setInterval(tick, 4000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [refreshBalance]);

  // تحديث قائمة المهام النشطة دوريًا: عند إيقاف المعلن لحملة تختفي من شاشة المستخدمين خلال ثوانٍ.
  const refreshTasks = useCallback(async () => {
    if (!window.Telegram?.WebApp?.initData) return;
    try {
      const tasks = await apiGet<ApiCampaignRow[]>('tasks');
      const activeTasks = tasks.filter((row) => row.status === 'نشط');
      setTaskVideos(activeTasks.filter((row) => row.platform === 'youtube').map(toVideo));
      setTaskCampaigns(activeTasks.filter((row) => row.platform !== 'youtube').map(toPromotion));
    } catch {
      // سيُعاد التحديث في الدورة التالية.
    }
  }, []);

  useEffect(() => {
    if (mode !== 'viewer') return;
    const tick = () => { if (document.visibilityState === 'visible') void refreshTasks(); };
    const timer = window.setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [mode, refreshTasks]);

  // تحديث إعلانات المعلن فقط (طلب واحد خفيف) لتنعكس أي إضافة/حذف/إيقاف في «إعلاناتي» فورًا.
  const refreshOwnCampaigns = useCallback(async () => {
    if (!window.Telegram?.WebApp?.initData) return;
    const requestId = ++ownCampaignsRequestRef.current;
    try {
      const rows = await apiGet<ApiCampaignRow[]>('campaigns');
      if (requestId !== ownCampaignsRequestRef.current || ownCampaignsMutationRef.current > 0) return;
      applyOwnCampaigns(rows);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403 && error.message === 'Account banned') {
        bannedRef.current = true;
        setBanned(true);
      }
      // سيُعاد التحديث في الدورة التالية.
    }
  }, [applyOwnCampaigns]);

  useEffect(() => {
    if (mode !== 'creator' || (screen !== 'campaigns' && screen !== 'campaign-detail')) return;
    const tick = () => { if (document.visibilityState === 'visible') void refreshOwnCampaigns(); };
    tick();
    const timer = window.setInterval(tick, 6000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [mode, screen, refreshOwnCampaigns]);

  // إن اختفى الإعلان المفتوح (حُذف من جهاز آخر مثلًا) نعود لقائمة إعلاناتي بدل صفحة فارغة.
  useEffect(() => {
    if (screen === 'campaign-detail' && !selectedCampaignDetail) setScreen('campaigns');
  }, [screen, selectedCampaignDetail]);

  // تحديث حالة الإثباتات قيد المراجعة دوريًا حتى يظهر قبول/رفض الإدارة دون إعادة فتح التطبيق.
  const hasPendingProof = taskProofs.some((proof) => proof.status === 'قيد المراجعة');
  useEffect(() => {
    if (!hasPendingProof || !window.Telegram?.WebApp?.initData) return;
    let active = true;
    let running = false;
    const checkProofs = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        const rows = await apiGet<ApiProofRecordRow[]>('proofs');
        if (!active) return;
        const next = rows.map(toTaskProof);
        const changed = next.some((item) => {
          const previous = taskProofsRef.current.find((proof) => proof.campaignId === item.campaignId);
          return !previous || previous.status !== item.status;
        });
        if (changed) {
          setTaskProofs(next);
          void refreshData();
        }
      } catch {
        // سيُعاد المحاولة في الدورة التالية.
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(() => { void checkProofs(); }, 5000);
    document.addEventListener('visibilitychange', checkProofs);
    window.addEventListener('focus', checkProofs);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkProofs);
      window.removeEventListener('focus', checkProofs);
    };
  }, [hasPendingProof, refreshData]);

  useEffect(() => {
    if (screen !== 'withdraw-history' || mode !== 'viewer') return;
    let active = true;
    const refreshWithdrawalHistory = async () => {
      try {
        const [rows, balance] = await Promise.all([
          apiGet<ApiHistoryRecordRow[]>('withdrawals'),
          apiGet<ApiBalance>('balance'),
        ]);
        if (!active) return;
        setWithdrawHistory(rows.map((row) => toWithdrawRecord(row, language)));
        setViewerBalance(Number(balance?.viewerBalance ?? 0));
      } catch (error) {
        if (error instanceof ApiError && error.status === 403 && error.message === 'Account banned') {
          bannedRef.current = true;
          setBanned(true);
        }
      }
    };
    const tick = () => { if (document.visibilityState === 'visible') void refreshWithdrawalHistory(); };
    tick();
    const timer = window.setInterval(tick, 4000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [screen, mode, language]);

  useEffect(() => {
    let active = true;
    void apiGet<{ isAdmin?: boolean } | null>('user')
      .then((user) => {
        if (active) setAdminEnabled(Boolean(user?.isAdmin));
      })
      .catch(() => {
        if (active) setAdminEnabled(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const loadOnEntry = async () => {
      const initData = window.Telegram?.WebApp?.initData ?? '';
      const shouldAudit = Boolean(initData) && auditedInitDataRef.current !== initData;
      if (shouldAudit) auditedInitDataRef.current = initData;
      // فحص عضوية القنوات يعمل بالتوازي حتى لا يؤخر ظهور الرصيد والبيانات.
      const auditPromise = shouldAudit
        ? apiPost<{
          checkedChannels: number;
          unavailableChannels: number;
          revokedTasks: number;
          reversedAmount: number;
        }>('session/entry').then((audit) => ({ audit, failed: false as const }), () => ({ audit: null, failed: true as const }))
        : Promise.resolve(null);
      // الرصيد والحملات والمهام تُحمَّل أولًا، ولا تُعرض الواجهة قبل وصولها.
      await refreshData();
      if (active) setInitialDataLoaded(true);
      const auditResult = await auditPromise;
      if (!active || !auditResult) return;
      if (auditResult.failed) {
        notify('warning', 'تعذر فحص عضوية Telegram', 'لم يُعدّل الرصيد أو تُفتح المهام؛ سيُعاد التحقق عند فتح التطبيق مجددًا.');
        return;
      }
      const audit = auditResult.audit;
      if (audit.revokedTasks > 0) {
        await refreshData();
        notify(
          'warning',
          'أُعيد فتح مهام Telegram',
          `غادرت ${audit.revokedTasks} قناة قبل إكمال 3 أيام، فتم خصم ${formatUsd(audit.reversedAmount)} من رصيد المهام وإتاحتها للانضمام مجددًا.`,
        );
      } else if (audit.unavailableChannels > 0) {
        notify('info', 'تعذر فحص بعض القنوات', 'لم يُخصم أي رصيد عن قناة لم يؤكد Telegram حالة عضويتها.');
      }
    };
    void loadOnEntry();
    return () => { active = false; };
  }, [refreshData, telegramUser?.id, notify]);

  // قواعد احتساب مشاهدة يوتيوب:
  // 1) العدّاد صفر حتى يضغط المستخدم «فتح الفيديو»، ولا يُستعاد أي تقدم قديم.
  // 2) المحتسب هو الوقت الذي غاب فيه المستخدم فعلًا عن التطبيق بعد الضغط (إخفاء الصفحة أو blur أو deactivated)،
  //    ولا يُكمَل شيء تلقائيًا لمجرد بقاء الصفحة مفتوحة.
  // 3) عند العودة: إن كان وقت الغياب أقل من المدة المطلوبة (بنفس نسبة الخادم MIN_WATCH_TOLERANCE) يظهر إشعار في كل مرة،
  //    ويُصفَّر العدّاد، ويجب الضغط على «فتح الفيديو» من جديد.
  // 4) الخادم يقيس بدوره من آخر ضغطة على الرابط، فلا يكفي تجاوز العميل.
  const resetWatchAttempt = (video: Video, watchedMs: number, now: number) => {
    watchSegmentStartedRef.current = null;
    watchLeftAtRef.current = null;
    watchElapsedRef.current = 0;
    setIsPlaying(false);
    setProgress(0);
    saveWatchSession(video, 0, 'paused', now);
    notify(
      'warning',
      'عدت قبل انتهاء المدة',
      `شاهدت ${Math.floor(watchedMs / 1000)} ثانية فقط من أصل ${video.duration}. تم تصفير العدّاد؛ اضغط «فتح الفيديو» وأعد المشاهدة من البداية.`,
    );
  };

  const finishWatchSegment = (video: Video, now = Date.now()) => {
    const startedAt = watchSegmentStartedRef.current;
    if (startedAt === null) return;
    const requiredMs = video.duration * 1000;
    // الغياب الفعلي إن رُصدت مغادرة؛ وإلا (جهاز لا يُطلق أحداث المغادرة) الوقت منذ الضغط على الرابط.
    const leftAt = watchLeftAtRef.current;
    const watchedMs = Math.max(0, now - (leftAt ?? startedAt));
    if (watchedMs < (leftAt === null ? MIN_UNOBSERVED_RETURN_MS : MIN_AWAY_MS)) {
      watchLeftAtRef.current = null;
      return;
    }
    if (watchedMs < requiredMs * WATCH_COMPLETION_RATIO) {
      resetWatchAttempt(video, watchedMs, now);
      return;
    }

    watchSegmentStartedRef.current = null;
    watchLeftAtRef.current = null;
    setIsPlaying(false);
    watchElapsedRef.current = requiredMs;
    setProgress(video.duration);
    saveWatchSession(video, requiredMs, 'completed', now);
  };

  useEffect(() => {
    if (!selectedVideo) return;
    const markLeft = () => {
      if (watchSegmentStartedRef.current !== null && watchLeftAtRef.current === null) watchLeftAtRef.current = Date.now();
    };
    const handleReturn = () => {
      if (watchSegmentStartedRef.current !== null) finishWatchSegment(selectedVideo);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') markLeft();
      else handleReturn();
    };
    const webApp = window.Telegram?.WebApp;
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', markLeft);
    window.addEventListener('focus', handleReturn);
    webApp?.onEvent?.('deactivated', markLeft);
    webApp?.onEvent?.('activated', handleReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', markLeft);
      window.removeEventListener('focus', handleReturn);
      webApp?.offEvent?.('deactivated', markLeft);
      webApp?.offEvent?.('activated', handleReturn);
    };
  }, [selectedVideo]);

  // عرض فقط: الشريط يتحرك بوقت الغياب الفعلي (يظهر عند بقاء التطبيق مرئيًا كشاشة مقسومة أو سطح مكتب).
  // لا يُكمل هذا المؤقت شيئًا؛ الإكمال والتصفير يحدثان عند حدث العودة فقط.
  useEffect(() => {
    if (!selectedVideo || !isPlaying) return;
    const video = selectedVideo;
    const timer = window.setInterval(() => {
      const leftAt = watchLeftAtRef.current;
      if (watchSegmentStartedRef.current === null || leftAt === null) return;
      setProgress(Math.min(video.duration, Math.floor((Date.now() - leftAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [selectedVideo, isPlaying]);

  const completed = Boolean(selectedVideo && progress >= selectedVideo.duration);
  const viewerCount = useMemo(() => taskVideos.filter((video) => video.status === 'نشط').length, [taskVideos]);

  const selectVideo = (video: Video) => {
    const now = Date.now();
    // العدّاد يبدأ دائمًا من الصفر عند فتح الفيديو: لا يُستعاد أي تقدم قديم من التخزين المحلي،
    // ولا يبدأ الاحتساب إلا بعد الضغط على زر فتح الرابط.
    const restoredCredited = completedVideoIds.has(video.id);
    const nextSession: AdvertisementSession = {
      id: createUniqueIdentifier('ADS'),
      videoId: video.id,
      elapsedMs: 0,
      requiredMs: video.duration * 1000,
      status: 'paused',
      credited: restoredCredited,
      lastStoppedAt: now,
    };
    watchSessionRef.current = nextSession;
    setWatchSession(nextSession);
    try {
      window.localStorage.setItem(`vidreward.watch.${video.id}`, JSON.stringify(nextSession));
    } catch {
      // The current watch session should still work when storage is unavailable.
    }
    if (restoredCredited) {
      creditedVideosRef.current.add(video.id);
    } else {
      apiPost(`tasks/${video.id}/start`).catch((error) => {
        const expired = error instanceof ApiError && error.status === 401;
        notify('warning', 'تعذر بدء المهمة', expired
          ? 'انتهت جلسة تلغرام. أغلق التطبيق وافتحه من البوت مجددًا.'
          : 'لم يسجل الخادم بداية المشاهدة. أغلق الفيديو وافتحه مرة أخرى.');
      });
    }
    watchElapsedRef.current = 0;
    watchSegmentStartedRef.current = null;
    watchLeftAtRef.current = null;
    setSelectedVideo(video);
    setProgress(0);
    setIsPlaying(false);
  };

  const addVideo = async (
    video: Omit<Video, 'id' | 'views' | 'status' | 'created' | 'art' | 'reward'> & { requestedViews: number },
    requestId: string,
  ) => {
    try {
      await apiPost('campaigns', {
        platform: 'youtube',
        title: video.title,
        creator: video.creator,
        link: video.link,
        cpm: video.cpm,
        duration: video.duration,
        requestedViews: video.requestedViews,
      }, requestId);
      await refreshOwnCampaigns();
      void refreshData();
      notify('success', 'تم نشر الإعلان', 'أصبح الفيديو نشطًا ويمكن للمشاهدين اكتشافه الآن.');
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message
        : 'لم يحفظ الخادم الإعلان. تحقق من الاتصال وحاول مرة أخرى.';
      notify('warning', 'تعذر نشر الإعلان', message);
      throw error;
    }
  };

  const removeOwnCampaignLocally = (targetId: number | string) => {
    setVideos((current) => current.filter((item) => String(item.id) !== String(targetId)));
    setPlatformCampaigns((current) => current.filter((item) => String(item.id) !== String(targetId)));
  };

  // تعديل/إيقاف/تشغيل: تُحدَّث القائمة محليًا فورًا ثم تُزامَن مع الخادم.
  const patchOwnCampaign = async (
    targetId: number | string,
    patch: { title: string; link: string; status: string },
  ): Promise<{ id: string; status: string } | null> => {
    ownCampaignsMutationRef.current += 1;
    try {
      const saved = await apiPatch<{ id: string; status: string }>(`campaigns/${targetId}`, patch);
      setVideos((current) => current.map((item) => String(item.id) === String(targetId)
        ? { ...item, title: patch.title, link: patch.link, status: saved.status as Video['status'] }
        : item));
      setPlatformCampaigns((current) => current.map((item) => String(item.id) === String(targetId)
        ? { ...item, title: patch.title, link: patch.link, status: saved.status as PromotionCampaign['status'] }
        : item));
      return saved;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        removeOwnCampaignLocally(targetId);
        notify('warning', 'الإعلان غير موجود', 'تم حذف هذا الإعلان مسبقًا.');
      } else {
        const reason = error instanceof ApiError && [400, 409].includes(error.status) && /[\u0600-\u06FF]/.test(error.message)
          ? error.message
          : 'لم يحفظ الخادم التعديل. حاول مرة أخرى.';
        notify('warning', 'تعذر حفظ التعديل', reason);
      }
      return null;
    } finally {
      ownCampaignsMutationRef.current -= 1;
      void refreshOwnCampaigns();
    }
  };

  const saveCampaignDetailVideo = (updated: Video) => patchOwnCampaign(updated.id, { title: updated.title, link: updated.link, status: updated.status });
  const saveCampaignDetailPlatform = (updated: PromotionCampaign) => patchOwnCampaign(updated.id, { title: updated.title, link: updated.link, status: updated.status });
  const toggleCampaignDetailStatus = async () => {
    if (selectedCampaignDetail?.video) {
      const selected = selectedCampaignDetail.video;
      const next = { ...selected, status: selected.status === 'موقوف' ? 'نشط' as const : 'موقوف' as const };
      const saved = await saveCampaignDetailVideo(next);
      if (saved) setSelectedCampaignDetail({ video: { ...next, status: saved.status as Video['status'] } });
    } else if (selectedCampaignDetail?.campaign) {
      const selected = selectedCampaignDetail.campaign;
      const next = { ...selected, status: selected.status === 'موقوف' ? (selected.platform === 'telegram' ? 'بانتظار تحقق البوت' as const : 'نشط' as const) : 'موقوف' as const };
      const saved = await saveCampaignDetailPlatform(next);
      if (saved) setSelectedCampaignDetail({ campaign: { ...next, status: saved.status as PromotionCampaign['status'] } });
    }
  };
  const deleteCampaignById = async (targetId: number | string): Promise<boolean> => {
    ownCampaignsMutationRef.current += 1;
    try {
      await apiDelete(`campaigns/${targetId}`);
      removeOwnCampaignLocally(targetId);
      notify('success', 'تم حذف الإعلان', 'تمت إزالة الإعلان من قائمتك.');
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        // حُذف مسبقًا (ضغط مكرر أو من جهاز آخر): تُزال من القائمة دون خطأ.
        removeOwnCampaignLocally(targetId);
        return true;
      }
      notify('warning', 'تعذر حذف الإعلان', 'لم يحذف الخادم الإعلان. حاول مرة أخرى.');
      return false;
    } finally {
      ownCampaignsMutationRef.current -= 1;
      void refreshOwnCampaigns();
    }
  };
  const deleteCampaignDetail = async () => {
    const targetId = selectedCampaignDetail?.video?.id ?? selectedCampaignDetail?.campaign?.id;
    if (targetId === undefined) return;
    if (await deleteCampaignById(targetId)) {
      setSelectedCampaignDetail(null);
      setScreen('campaigns');
    }
  };

  const addPromotionCampaign = async (campaign: PromotionCampaign) => {
    const platformName = campaign.platform === 'telegram' ? 'Telegram' : 'TikTok';
    try {
      const saved = await apiPost<{ id: string; status: PromotionCampaign['status'] }>('campaigns', {
        platform: campaign.platform,
        title: campaign.title,
        link: campaign.link,
        image: campaign.image,
        targetCount: campaign.targetCount,
        price: campaign.price,
      });
      await refreshOwnCampaigns();
      void refreshData();
      setScreen('campaigns');
      const isLive = saved.status === 'نشط';
      notify(
        isLive ? 'success' : 'info',
        isLive ? `تم نشر إعلان ${platformName}` : `إعلان ${platformName} بانتظار إعداد البوت`,
        isLive
          ? `تمت إضافة إعلان ${platformName} إلى قائمة إعلاناتك بنجاح.`
          : `أُضيف إعلان ${platformName} إلى القائمة، ولن يظهر حتى يتم التحقق من صلاحيات البوت على القناة.`,
      );
    } catch (error) {
      const message = error instanceof ApiError && [400, 402, 409, 429].includes(error.status) && /[\u0600-\u06FF]/.test(error.message)
        ? error.message
        : 'لم يحفظ الخادم الإعلان. تحقق من البيانات وحاول مرة أخرى.';
      notify('warning', `تعذر نشر إعلان ${platformName}`, message);
    }
  };

  const recordCampaignCompletion = async (campaignId: string): Promise<boolean> => {
    try {
      const result = await apiPost<{ reward: number }>(`tasks/${campaignId}/complete`);
      await refreshData();
      notify('success', 'تمت إضافة المكافأة', `أضيفت ${formatUsd(result.reward)} إلى رصيدك بعد التحقق من المهمة.`);
      return true;
    } catch (error) {
      const full = error instanceof Error && error.message === 'Campaign target reached';
      notify('warning', 'تعذر احتساب المهمة', full
        ? 'اكتمل العدد المطلوب لهذه المهمة ولم تعد تقبل مشاركين جددًا.'
        : 'لم يؤكد الخادم اكتمال المهمة. تأكد من إتمامها ثم حاول مرة أخرى.');
      return false;
    }
  };

  const submitTaskProof = async (campaignId: string, image: string) => {
    const userId = telegramUser?.id;
    if (taskProofs.some((proof) => proof.campaignId === campaignId && proof.userId === userId)) return;
    try {
      await apiPost(`tasks/${campaignId}/proof`, { image });
      await refreshData();
      notify('info', 'الإثبات قيد المراجعة', 'تم إرسال صورة الإثبات للمراجعة اليدوية.');
    } catch {
      notify('warning', 'تعذر إرسال الإثبات', 'لم يستلم الخادم الإثبات. حاول مرة أخرى.');
    }
  };

  const openTikTokTask = (campaign: PromotionCampaign) => {
    setSelectedTikTokTask(campaign);
    setScreen('tiktok-task');
  };

  const withdrawEarnings = async (record: WithdrawRecord) => {
    try {
      const created = await apiPost<ApiHistoryRecordRow>('withdrawals', {
        amount: record.amount,
        method: record.method,
        destination: record.destination,
      });
      setWithdrawHistory((current) => [toWithdrawRecord(created, language), ...current]);
      await refreshData();
      notify('success', 'تم إرسال طلب السحب', '');
    } catch (error) {
      notify('warning', 'تعذر إرسال طلب السحب', 'لم يقبل الخادم الطلب. تحقق من الرصيد والوجهة وحاول مرة أخرى.');
      throw error;
    }
  };

  const requestDeposit = (record: DepositRecord) => {
    setDepositHistory((current) => [record, ...current.filter((item) => item.id !== record.id)]);
    notify('info', 'تم إنشاء الفاتورة', `المعرّف الداخلي ${record.id} · Memo / Tag ${record.memoTag}`);
  };

  const completeDeposit = async (id: string) => {
    await refreshData();
    notify('info', 'تم استلام الدفع', `سيتم تحديث رصيد المعلن بعد تأكيد الإيداع ${id} من الخادم.`);
  };

  const expireDeposit = (id: string) => {
    setDepositHistory((current) => current.map((record) => record.id === id && record.status === 'قيد المعالجة' ? { ...record, status: 'تم الإلغاء' } : record));
    notify('warning', 'انتهت صلاحية الفاتورة', 'لم يصل تحويل مؤكد قبل انتهاء مدة الفاتورة.');
  };

  const creditViewer = async (video: Video): Promise<boolean> => {
    if (creditedVideosRef.current.has(video.id)) return true;
    creditedVideosRef.current.add(video.id);
    try {
      // الطلب آمن التكرار على الخادم، لذا نعيد المحاولة مرة واحدة عند خطأ شبكة/خادم مؤقت.
      const completeOnce = () => apiPost<{ reward: number; alreadyCredited?: boolean }>(`tasks/${video.id}/complete`);
      let result: { reward: number; alreadyCredited?: boolean };
      try {
        result = await completeOnce();
      } catch (firstError) {
        if (firstError instanceof ApiError && firstError.status < 500) throw firstError;
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        result = await completeOnce();
      }
      setCompletedVideoIds((current) => new Set(current).add(video.id));
      saveWatchSession(video, video.duration * 1000, 'completed');
      notify('success', 'تمت إضافة المكافأة', result.alreadyCredited
        ? `سبق احتساب ${formatUsd(result.reward)} لهذا الفيديو وهي في رصيدك.`
        : `أضيفت ${formatUsd(result.reward)} إلى رصيدك بعد إكمال المدة المطلوبة.`);
      void refreshData();
      return true;
    } catch (error) {
      creditedVideosRef.current.delete(video.id);
      const detail = error instanceof ApiError && error.status === 401
        ? 'انتهت جلسة تلغرام. أغلق التطبيق وافتحه من البوت مجددًا ثم اضغط تحقق.'
        : error instanceof ApiError && error.status === 409
        ? 'لم يؤكد الخادم اكتمال المدة بعد. انتظر قليلًا ثم اضغط تحقق مرة أخرى.'
        : error instanceof ApiError && error.status === 404
          ? 'لم يعد هذا الإعلان متاحًا (أُوقف أو حُذف). اختر فيديو آخر.'
          : 'تعذر الاتصال بالخادم. اضغط تحقق مرة أخرى.';
      notify('warning', 'تعذر احتساب المكافأة', detail);
      return false;
    }
  };

  const creditAdReward = async (_amount: number, title: string, message: string) => {
    // المكافأة سُجّلت فعلًا على الخادم من صفحة الإعلانات (ads/reward/<provider>)؛ هنا نحدّث الرصيد فقط.
    await refreshData();
    notify('success', title, message);
  };

  const changeMode = (nextMode: 'creator' | 'viewer' | 'admin') => {
    if (nextMode === 'admin' && !adminEnabled) return;
    setMode(nextMode);
    setScreen(nextMode === 'creator' ? 'overview' : nextMode === 'admin' ? 'admin-overview' : 'watch');
    if (nextMode !== 'admin') onModeChange(nextMode);
  };

  const openAdvertiserCampaignForm = () => {
    setMode('creator');
    setScreen('add');
    onModeChange('creator');
  };

  if (banned) {
    return (
      <main dir={language === 'ar' ? 'rtl' : 'ltr'} className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#0a1020] px-5 py-8 text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_15%,rgba(239,68,68,.22),transparent_55%)]" />
        <section className="relative w-full max-w-lg overflow-hidden rounded-[2rem] border border-white/10 bg-slate-900/80 p-7 text-center shadow-[0_28px_90px_rgba(0,0,0,.45)] backdrop-blur sm:p-9">
          <SiteImageBox slot="banned" base={{ width: 224, height: 224 }} className="mx-auto grid h-56 w-56 max-w-full place-items-center rounded-full bg-black/25 p-3">
            <SiteImage slot="banned" alt={language === 'ar' ? 'رمز الحساب المحظور' : 'Blocked account illustration'} className="h-full w-full object-contain" />
          </SiteImageBox>
          <span className="mt-5 inline-flex rounded-full border border-rose-300/20 bg-rose-400/10 px-3 py-1 text-[11px] font-bold tracking-wide text-rose-200">{language === 'ar' ? 'حالة الحساب' : 'ACCOUNT STATUS'}</span>
          <h1 className="mt-4 text-2xl font-extrabold">{language === 'ar' ? 'تم حظر حسابك' : 'Your account is blocked'}</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-7 text-blue-100/70">{language === 'ar' ? 'لا يمكنك استخدام المنصة حاليًا.' : 'You can’t use the platform right now.'}</p>
        </section>
      </main>
    );
  }

  if (!initialDataLoaded) {
    return (
      <main dir={language === 'ar' ? 'rtl' : 'ltr'} className="grid min-h-dvh place-items-center bg-[#f7f9fc]" aria-busy="true">
        <Spinner className="size-7 text-[#1557ee]" />
      </main>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#f7f9fc] text-[#12234b]">
      <div className={`flex min-h-[100dvh] ${browserEarningPage ? '' : 'lg:gap-5 lg:p-5'}`}>
        {!browserEarningPage && <Sidebar mode={mode} screen={screen} telegramUser={telegramUser} adminEnabled={adminEnabled} onModeChange={changeMode} onNavigate={setScreen} onAdd={openAdvertiserCampaignForm} open={mobileMenu} onClose={() => setMobileMenu(false)} />}
        {!browserEarningPage && mobileMenu && <Button type="button" aria-label="إغلاق خلفية القائمة" data-testid="button-close-menu-overlay" onClick={() => setMobileMenu(false)} variant="unstyled" size="fit" className="fixed inset-0 z-40 bg-[#061333]/30 backdrop-blur-sm lg:hidden" />}
        <div className={`min-w-0 flex-1 ${browserEarningPage ? '' : 'overflow-hidden rounded-none bg-[#f7f9fc] lg:rounded-[26px] lg:border lg:border-slate-200/80 lg:bg-[#fbfcfe]'}`}>
          {!browserEarningPage && <Header mode={mode} screen={screen} telegramUser={telegramUser} viewerBalance={viewerBalance} advertiserBalance={advertiserBalance} onMenu={() => setMobileMenu(true)} onAdd={openAdvertiserCampaignForm} />}
            {mode === 'admin' ? <AdminConsole activeScreen={screen} onPageChange={(page) => setScreen(`admin-${page}` as AppScreen)} />
             : screen === 'add' && mode === 'creator' ? <AddVideo telegramUser={telegramUser} onBack={() => setScreen('campaigns')} onPromotionSubmit={addPromotionCampaign} onSubmit={(video, requestId) => addVideo(video, requestId)} />
            : screen === 'deposit' && mode === 'creator' ? <DepositPage advertiserBalance={advertiserBalance} telegramUser={telegramUser} onDepositRequested={requestDeposit} onDepositCompleted={completeDeposit} onDepositExpired={expireDeposit} />
                : screen === 'deposit-history' && mode === 'creator' ? <DepositHistoryPage records={depositHistory} onDeposit={() => setScreen('deposit')} />
                : screen === 'withdraw' && mode === 'viewer' ? <WithdrawPage viewerBalance={viewerBalance} telegramUser={telegramUser} onWithdraw={withdrawEarnings} records={withdrawHistory} />
                  : screen === 'withdraw-history' && mode === 'viewer' ? <WithdrawHistoryPage records={withdrawHistory} onWithdraw={() => setScreen('withdraw')} />
             : screen === 'campaigns' && mode === 'creator' ? <CampaignsPage videos={videos} platformCampaigns={platformCampaigns} telegramUser={telegramUser} tab={tab} onTab={setTab} onAdd={() => setScreen('add')} onDetails={(item) => { setSelectedCampaignDetail(item); setScreen('campaign-detail'); }} onDelete={async (id) => { await deleteCampaignById(id); }} />
               : screen === 'campaign-detail' && mode === 'creator' ? <CampaignDetailsPage video={selectedCampaignDetail?.video} campaign={selectedCampaignDetail?.campaign} onBack={() => setScreen('campaigns')} onSaveVideo={(video) => { saveCampaignDetailVideo(video); setSelectedCampaignDetail({ video }); }} onSaveCampaign={(campaign) => { saveCampaignDetailPlatform(campaign); setSelectedCampaignDetail({ campaign }); }} onDelete={deleteCampaignDetail} onToggle={toggleCampaignDetailStatus} />
                      : screen === 'telegram-tasks' && mode === 'viewer' ? <PlatformTasksPage platform="telegram" campaigns={taskCampaigns} proofs={taskProofs} onTaskCompleted={recordCampaignCompletion} onNotify={notify} telegramUserId={telegramUser?.id ?? null} />
                      : screen === 'tiktok-tasks' && mode === 'viewer' ? <PlatformTasksPage platform="tiktok" campaigns={taskCampaigns} proofs={taskProofs} onTaskCompleted={recordCampaignCompletion} onStartTask={openTikTokTask} onNotify={notify} telegramUserId={telegramUser?.id ?? null} />
                       : screen === 'tiktok-task' && mode === 'viewer' && selectedTikTokTask ? <TikTokTaskPage campaign={selectedTikTokTask} proof={taskProofs.find((item) => item.campaignId === selectedTikTokTask.id && item.userId === telegramUser?.id)} onSubmitProof={submitTaskProof} onBack={() => setScreen('tiktok-tasks')} />
                         : screen === 'ads' && mode === 'viewer' ? <AdsPage key={telegramUser?.id ?? 'guest'} userId={telegramUser?.id ?? null} onReward={creditAdReward} onNotify={notify} />
                 : screen === 'publish' && mode === 'viewer' ? <PublishingSystemPage telegramUser={telegramUser} onNotify={notify} />
                 : screen === 'store' && mode === 'viewer' ? <StorePage telegramUser={telegramUser} onNotify={(text) => notify('warning', text, '')} />
                 : screen === 'achievements' && mode === 'viewer' ? <AchievementsPage onNavigate={(next) => setScreen(next)} onNotify={notify} />
                : screen === 'watch' && mode === 'viewer' ? <ViewerView videos={taskVideos} onSelect={selectVideo} completedVideoIds={completedVideoIds} browserMode={browserEarningPage} />
                    : <CreatorOverview telegramUser={telegramUser} platformCampaigns={platformCampaigns} videos={videos} onAdd={() => setScreen('add')} onDeposit={() => setScreen('deposit')} />}
           {!browserEarningPage && mode === 'viewer' && <PaperNav screen={screen} isArabic={language === 'ar'} onNavigate={(next) => setScreen(next)} />}
          {!browserEarningPage && mode !== 'admin' && mode !== 'viewer' && <div className="fixed bottom-0 left-0 right-0 z-30 px-2 pb-2 pt-7 drop-shadow-[0_-4px_8px_rgba(28,38,80,.2)] lg:hidden">
             <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[#DCE6FF] [clip-path:polygon(0_26px,8%_20px,20%_26px,35%_18px,50%_4px,65%_18px,80%_25px,92%_20px,100%_26px,100%_100%,0_100%)]" />
             <div className={`mx-auto grid max-w-md ${mode === 'viewer' ? 'grid-cols-6' : 'grid-cols-4'} items-end gap-1`}>
              {mode === 'creator' ? (
                <>
                   <Button type="button" data-testid="button-mobile-creator" onClick={() => setScreen('campaigns')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[10px] font-bold leading-tight ${screen === 'campaigns' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><LayoutDashboard className="h-5 w-5" /> <span className="max-w-full truncate">{t('إعلاناتي')}</span></Button>
                   <Button type="button" data-testid="button-mobile-add" onClick={() => setScreen('add')} variant="primary" size="icon" className="mx-auto grid h-11 w-11 -translate-y-4 place-items-center rounded-2xl"><Plus className="h-5 w-5" /></Button>
                    <Button type="button" data-testid="button-mobile-ad-wallet" onClick={() => setScreen('deposit')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[10px] font-bold leading-tight ${screen === 'deposit' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><WalletCards className="h-5 w-5" /> <span className="max-w-full truncate">{t('إيداع رصيد')}</span></Button>
                    <Button type="button" data-testid="button-mobile-deposit-history" onClick={() => setScreen('deposit-history')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[10px] font-bold leading-tight ${screen === 'deposit-history' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><History className="h-5 w-5" /> <span className="max-w-full truncate">{t('سجل الإيداع')}</span></Button>
                </>
              ) : (
                <>
                    <Button type="button" data-testid="button-mobile-earn" onClick={() => setScreen('watch')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'watch' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><SiYoutube aria-hidden="true" className="h-5 w-5" /> <span className="max-w-full truncate">{t('شاهد واربح')}</span></Button>
                    <Button type="button" data-testid="button-mobile-telegram-tasks" onClick={() => setScreen('telegram-tasks')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'telegram-tasks' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><SiTelegram aria-hidden="true" className="h-5 w-5" /> <span className="max-w-full truncate">Telegram</span></Button>
                    <Button type="button" data-testid="button-mobile-tiktok-tasks" onClick={() => setScreen('tiktok-tasks')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'tiktok-tasks' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><SiTiktok aria-hidden="true" className="h-5 w-5" /> <span className="max-w-full truncate">TikTok</span></Button>
                    <Button type="button" data-testid="button-mobile-ads" onClick={() => setScreen('ads')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'ads' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><Megaphone className="h-5 w-5" /> <span className="max-w-full truncate">Ads</span></Button>
                    <Button type="button" data-testid="button-mobile-achievements" onClick={() => setScreen('achievements')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'achievements' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><Award className="h-5 w-5" /> <span className="max-w-full truncate">{t('الإنجازات')}</span></Button>
                    <Button type="button" data-testid="button-mobile-earnings" onClick={() => setScreen('withdraw')} variant="unstyled" size="fit" className={`flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[9px] font-bold leading-tight ${screen === 'withdraw' ? 'bg-[#FFC94A] text-[#1C2650] shadow-sm' : 'text-[#1C2650]'}`}><WalletCards className="h-5 w-5" /> <span className="max-w-full truncate">{t('سحب الأرباح')}</span></Button>
                </>
              )}
            </div>
          </div>}
        </div>
      </div>
      {selectedVideo && <WatchPanel video={selectedVideo} progress={progress} isPlaying={isPlaying} completed={completed} session={watchSession} onOpenVideo={() => {
        if (creditedVideosRef.current.has(selectedVideo.id)) return;
        // مشاهدة اكتملت ولم تُستلم مكافأتها بعد: لا نصفّرها عند إعادة فتح الرابط.
        if (watchElapsedRef.current >= selectedVideo.duration * 1000) return;
        // كل ضغطة على «فتح الفيديو» تبدأ محاولة مشاهدة جديدة من الصفر.
        const startedAt = Date.now();
        watchSegmentStartedRef.current = startedAt;
        watchLeftAtRef.current = null;
        watchElapsedRef.current = 0;
        setProgress(0);
        const currentSession = watchSessionRef.current;
        if (currentSession?.videoId === selectedVideo.id) {
          watchSessionRef.current = { ...currentSession, status: 'active', lastStartedAt: startedAt };
        }
        saveWatchSession(selectedVideo, 0, 'active');
        setIsPlaying(true);
        // الخادم يعيد ضبط بداية المشاهدة عند كل ضغطة على الرابط، فيُقاس الوقت من لحظة فتح الفيديو فعلًا.
        apiPost(`tasks/${selectedVideo.id}/start`).catch(() => {
          notify('warning', 'تعذر بدء المشاهدة', 'لم يسجل الخادم بداية المشاهدة. ارجع واضغط فتح الفيديو مرة أخرى.');
        });
      }} onComplete={() => creditViewer(selectedVideo)} onClose={() => {
        // إغلاق النافذة يوقف أي احتساب جارٍ ويصفّر العدّاد؛ لا يبقى جزء نشط يُحتسب لاحقًا.
        watchSegmentStartedRef.current = null;
        watchLeftAtRef.current = null;
        watchElapsedRef.current = 0;
        setProgress(0);
        setSelectedVideo(null);
        setIsPlaying(false);
        setWatchSession(null);
      }} />}
      <ToastViewport toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
      <span className="sr-only" data-testid="text-viewer-count">{viewerCount} فيديو متاح</span>
    </div>
  );
}
