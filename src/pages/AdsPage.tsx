import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Gift,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import { SiteImage, SiteImageBox } from '@/lib/siteImages';
import { apiPost, apiGet } from '@/lib/api';
import {
  buildAdsteraDocument,
  useAdsteraAds,
  type AdProvider,
  type AdsteraAd,
} from '@/lib/adsteraAds';
import { LuckyWheelCard, LuckyWheelPage } from '@/components/lucky-wheel';
import { setRewardAdBusy } from '@/components/social-ad-rotator';
import { setBrowseTaskActive } from '@/components/page-banner-ad';

type DailyProgress = {
  day: string;
  adstera: number;
  monetag: number;
};

// القيم الفعلية (الحد اليومي والمكافأة) تأتي من الخادم وتُحدَّث من لوحة الإدارة؛ هذه قيم احتياطية لحين وصول الردّ.
type AdConfig = {
  adsteraLimit: number;
  adsteraReward: number;
  monetagLimit: number;
  monetagReward: number;
  cardCount: number;
  browseSeconds: number;
  refreshSeconds: number;
};

const FALLBACK_AD_CONFIG: AdConfig = {
  adsteraLimit: 100,
  adsteraReward: 0.0001,
  monetagLimit: 500,
  monetagReward: 0.0001,
  cardCount: 10,
  browseSeconds: 30,
  refreshSeconds: 5,
};

function getLocalDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function emptyProgress(day = getLocalDayKey()): DailyProgress {
  return { day, adstera: 0, monetag: 0 };
}

function loadDailyProgress(storageKey: string): DailyProgress {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null') as Partial<DailyProgress> | null;
    if (saved?.day === getLocalDayKey()) {
      return {
        day: saved.day,
        adstera: Math.max(0, Number(saved.adstera) || 0),
        monetag: Math.max(0, Number(saved.monetag) || 0),
      };
    }
  } catch {
    // Keep the ads page usable when browser storage is blocked or unavailable.
  }
  return emptyProgress();
}

function formatReward(amount: number) {
  const value = Number(Number(amount).toFixed(6));
  const actualDecimals = (String(value).split('.')[1] ?? '').length;
  const precision = Math.min(6, Math.max(value < 0.001 ? 4 : 3, actualDecimals));
  return `${value.toFixed(precision)} USDT`;
}

// Same rendering path as the admin preview (srcdoc iframe), which is known to load these codes.
// Every banner lives in its own iframe, so each keeps its own window.atOptions.
function appendAdsteraBanner(root: HTMLElement, ad: AdsteraAd) {
  const frame = document.createElement('iframe');
  frame.title = `${ad.provider === 'monetag' ? 'Monetag' : 'Adsterra'} ${ad.name}`;
  frame.width = '320';
  frame.height = ad.format === '320x50' ? '50' : '80';
  frame.referrerPolicy = 'no-referrer-when-downgrade';
  frame.style.display = 'block';
  frame.style.maxWidth = '100%';
  frame.style.border = '0';
  frame.dataset.vidrewardAdsteraCode = ad.id;
  frame.srcdoc = buildAdsteraDocument(ad);
  root.appendChild(frame);
}

// كارت ثابت: يستبدل إطاره بكود الموجة الحالية فورًا.
function AdsterraBannerSlot({ ad, index }: { ad: AdsteraAd; index: number }) {
  const slotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = slotRef.current;
    if (!root) return;
    root.replaceChildren();
    appendAdsteraBanner(root, ad);
    return () => root.replaceChildren();
  }, [ad.id, ad.code]);

  return (
    <div
      ref={slotRef}
      dir="ltr"
      data-testid={`adsterra-banner-slot-${index + 1}`}
      data-adsterra-key={ad.id}
      className="h-[50px] w-[320px] max-w-full shrink-0 overflow-hidden rounded-[15px] bg-white/[0.04] shadow-[0_0_0_1px_rgba(148,163,184,.2)]"
      aria-label={`Adsterra 320 × 50 banner ${index + 1}`}
    />
  );
}

function AdsterraExperience({
  isArabic,
  provider,
  reward,
  onClaim,
  claiming,
  claimError,
  banners,
  cardCount,
  browseSeconds,
  refreshSeconds,
}: {
  isArabic: boolean;
  provider: AdProvider;
  reward: number;
  onClaim: (sessionId: string) => void;
  claiming: boolean;
  claimError: string;
  banners: AdsteraAd[];
  cardCount: number;
  browseSeconds: number;
  refreshSeconds: number;
}) {
  const [totalMs, setTotalMs] = useState(browseSeconds * 1000);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [synced, setSynced] = useState(false);
  const [taskBanners] = useState(banners);
  const [sessionId, setSessionId] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const remaining = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));
  const active = remaining > 0;
  // رقم الموجة من وقت التصفح الفعلي، حسب التوقيت المحدد في لوحة الإدارة.
  const wave = Math.floor(Math.min(elapsedMs, totalMs - 1) / (refreshSeconds * 1000));
  const sessionIdRef = useRef('');

  // بانرات الصفحات تتوقف طوال مهمة التصفح، وأكوادها تظهر كلها في كروت المهمة.
  useEffect(() => {
    setBrowseTaskActive(true);
    setRewardAdBusy(true); // يوقف إعلانات Social أثناء المهمة.
    return () => {
      setBrowseTaskActive(false);
      setRewardAdBusy(false);
    };
  }, []);

  // الجلسة تُنشأ على الخادم عند فتح الصفحة؛ إغلاقها وإعادة فتحها تبدأ جلسة جديدة بعدّاد من الصفر.
  useEffect(() => {
    let cancelled = false;
    apiPost<{ id: string; requiredSeconds: number }>('ads/browse/start', { provider })
      .then((session) => {
        if (cancelled) return;
        sessionIdRef.current = session.id;
        setSessionId(session.id);
        if (session.requiredSeconds > 0) setTotalMs(session.requiredSeconds * 1000);
      })
      .catch((error: unknown) => {
        if (!cancelled) setSessionError(error instanceof Error ? error.message : 'Could not start the browsing session.');
      });
    return () => { cancelled = true; };
  }, [provider]);

  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  // العدّاد يعمل فقط والصفحة ظاهرة ومعه جلسة خادم؛ الإخفاء أو التبديل لتطبيق آخر يوقفه.
  const counting = active && visible && Boolean(sessionId);

  // الوقت يُحسب من ساعة الجهاز الفعلية، فلا يتأخر العدّاد عندما تُثقل الإعلانات الصفحة.
  useEffect(() => {
    if (!counting) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = now - last;
      last = now;
      setElapsedMs((value) => value + delta);
    }, 200);
    return () => window.clearInterval(timer);
  }, [counting]);

  // نبضة أخيرة عند انتهاء العدّ قبل تفعيل زر الاستلام.
  useEffect(() => {
    if (active || !sessionId) return;
    let cancelled = false;
    void apiPost(`ads/browse/${encodeURIComponent(sessionId)}/beat`, {})
      .catch(() => undefined)
      .then(() => { if (!cancelled) setSynced(true); });
    return () => { cancelled = true; };
  }, [active, sessionId]);

  // نبضة للخادم كل ثانيتين أثناء العدّ: الخادم هو من يحسب الزمن الفعلي ويرفض المكافأة إن لم يكتمل.
  useEffect(() => {
    if (!counting) return;
    const beat = () => { void apiPost(`ads/browse/${encodeURIComponent(sessionIdRef.current)}/beat`, {}).catch(() => undefined); };
    beat();
    const timer = window.setInterval(beat, 2000);
    return () => window.clearInterval(timer);
  }, [counting]);

  // تحذير عند محاولة إغلاق الصفحة أثناء العدّ (بعض متصفحات الجوال تتجاهله، والخادم يصفّر التقدم على أي حال).
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);

  const networkName = provider === 'monetag' ? 'Monetag' : 'Adsterra';
  const copy = isArabic
    ? {
        eyebrow: `تصفح ${networkName}`,
        title: 'أكمل وقت التصفح واحصل على مكافأتك.',
        description: `ابقَ في هذه الصفحة حتى انتهاء العداد للحصول على ${formatReward(reward)}.`,
        congratulations: 'تهانينا، لقد أكملت عملية التصفح',
        claim: 'استلام المكافأة',
      }
    : {
        eyebrow: `${networkName.toUpperCase()} BROWSING`,
        title: 'Finish browsing to claim your reward.',
        description: `Stay on this page until the countdown ends to receive ${formatReward(reward)}.`,
        congratulations: 'You completed the browsing session',
        claim: 'Claim reward',
      };

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[80] min-h-dvh overflow-y-auto overscroll-contain bg-[#11172c] text-white"
    >
      <div className="mx-auto flex min-h-full w-full max-w-[390px] flex-col items-center px-4 pb-10 pt-7">
        <div className="mb-2 flex items-center gap-2 text-[10px] font-bold tracking-[.15em] text-blue-100/70">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f6c453]" />
          {copy.eyebrow}
        </div>
        <div
          data-testid="text-adstera-countdown"
          aria-live="polite"
          className="font-mono text-5xl font-bold tracking-[-.08em] text-[#f6c453]"
        >
          {remaining}
        </div>
        <h1 className="mt-2 text-center text-base font-bold">{copy.title}</h1>
        <p className="mt-1 text-center text-xs leading-5 text-blue-100/65">{copy.description}</p>
        {active && !visible && (
          <p role="status" className="mt-2 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-center text-xs text-amber-200">
            {isArabic ? 'توقّف العدّاد لأنك غادرت الصفحة. عد إليها ليكتمل الوقت.' : 'The countdown is paused because you left the page. Come back to finish.'}
          </p>
        )}
        {sessionError && (
          <p role="alert" className="mt-2 text-center text-xs text-rose-200">
            {isArabic ? 'تعذر بدء جلسة التصفح. أغلق الصفحة وحاول مرة أخرى.' : 'Could not start the browsing session. Close the page and try again.'}
          </p>
        )}
        <div data-testid="container-adsterra-banners" className="mt-6 flex w-full flex-col items-center gap-3">
          {Array.from({ length: taskBanners.length ? cardCount : 0 }, (_, index) => (
            <AdsterraBannerSlot
              key={index}
              index={index}
              ad={taskBanners[(index + wave) % taskBanners.length]}
            />
          ))}
          {taskBanners.length === 0 && (
            <p className="rounded-lg border border-white/10 px-4 py-3 text-center text-xs text-blue-100/70">
              {isArabic ? 'لا توجد أكواد بانر مفعّلة حاليًا.' : 'No active banner codes.'}
            </p>
          )}
        </div>
      </div>
      {!active && (
        <div
          data-testid="modal-adsterra-complete"
          className="absolute inset-0 flex items-center justify-center bg-[#11172c]/90 p-5 backdrop-blur-sm"
        >
          <section className="w-full max-w-sm rounded-[1.6rem] border border-[#f6c453]/30 bg-[#15243c] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-300/15 text-emerald-300">
              <BadgeCheck size={28} />
            </div>
            <h2 className="mt-5 text-lg font-bold">{copy.congratulations}</h2>
            <p className="mt-2 font-mono text-sm text-[#f6c453]">+{formatReward(reward)}</p>
            {claimError && <p role="alert" className="mt-3 text-xs text-rose-200">{claimError}</p>}
            <button
              type="button"
              data-testid="button-claim-adstera"
              onClick={() => onClaim(sessionId)}
              disabled={claiming || !sessionId || !synced}
              className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f6c453] text-sm font-bold text-[#17213a] transition hover:bg-[#ffdc7e] disabled:cursor-wait disabled:opacity-60"
            >
              <Gift size={17} />
              {claiming ? (isArabic ? 'جارٍ تسجيل المكافأة…' : 'Recording reward…') : copy.claim}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

function PaperTag({ color, tilt, label, value }: { color: string; tilt: string; label: string; value: string }) {
  return (
    <div className="drop-shadow-[0_6px_6px_rgba(28,38,80,.22)]">
      <div className={`relative flex w-[104px] flex-col items-center pb-[10px] pt-[18px] [clip-path:polygon(50%_0,100%_14%,100%_100%,0_100%,0_14%)] ${color} ${tilt}`}>
        <i aria-hidden="true" className="absolute top-2 h-2 w-2 rounded-full bg-white shadow-[inset_0_1px_2px_rgba(0,0,0,.35)]" />
        <b dir="ltr" className="text-[16px] font-extrabold leading-[1.1]">{value}</b>
        <span className="text-[11px]">{label}</span>
      </div>
    </div>
  );
}

function RewardAdCard({ title, description, provider, available, reward, completed, limit, blocked, isArabic, onStart }: {
  title: string;
  description: string;
  provider: AdProvider;
  available: boolean;
  reward: number;
  completed: number;
  limit: number;
  blocked: boolean;
  isArabic: boolean;
  onStart: () => void;
}) {
  const isComplete = completed >= limit;
  const isMonetag = provider === 'monetag';
  const name = isMonetag ? 'Monetag' : 'Adsterra';
  const cells = [
    [isArabic ? 'شاهدت' : 'Watched', `${completed}/${limit}`],
    [isArabic ? 'المتبقي' : 'Left', String(Math.max(0, limit - completed))],
    [isArabic ? 'ربحت اليوم' : 'Earned today', formatReward(completed * reward)],
  ];

  return (
    <div className="drop-shadow-[0_6px_6px_rgba(28,38,80,.22)]">
      <section
        data-testid="card-task-adstera"
        className={`flex flex-col gap-[10px] px-4 py-3 [clip-path:polygon(24px_0,100%_0,100%_100%,0_100%,0_24px)] ${isMonetag ? 'bg-[#E7DEFF]' : 'bg-[#FFE0D3]'}`}
      >
        <div className="flex items-center gap-3">
          <SiteImageBox slot={isMonetag ? 'monetag' : 'adstera'} base={{ width: 52, height: 52 }} className="flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-[14px]">
            <SiteImage slot={isMonetag ? 'monetag' : 'adstera'} alt={name} className="h-full w-full object-cover" />
          </SiteImageBox>
          <div className="min-w-0 flex-1">
            <h2 className="text-[18px] font-medium [font-family:Tajawal,sans-serif]">{title}</h2>
            <p className="text-[12px]">{description}</p>
          </div>
          <b dir="ltr" className="shrink-0 text-[15px] font-extrabold text-[#0F6B4C]">+{formatReward(reward)}</b>
        </div>

        <div className="flex gap-2 text-center">
          {cells.map(([label, value], index) => (
            <div key={label} className="flex-1 rounded-lg bg-white px-0.5 py-1.5 shadow-[0_4px_8px_rgba(28,38,80,.15)]">
              <b dir="ltr" data-testid={index === 0 ? 'text-task-limit-adstera' : undefined} className="block text-[15px] font-extrabold leading-[1.1] tabular-nums">{value}</b>
              <span className="text-[11px] text-[#5B6280]">{label}</span>
            </div>
          ))}
        </div>

        {isComplete ? (
          <span data-testid="status-task-completed-adstera" className="flex min-h-[50px] items-center justify-center rounded-xl bg-white text-[17px] font-extrabold text-[#0F6B4C]">
            {isArabic ? 'اكتملت اليوم' : 'Done for today'}
          </span>
        ) : (
          <button
            type="button"
            disabled={blocked}
            data-testid="button-start-task-adstera"
            onClick={onStart}
            className="min-h-[50px] w-full rounded-xl bg-[#FFC94A] text-[17px] font-extrabold shadow-[inset_0_-4px_0_rgba(0,0,0,.14)] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!available ? (isArabic ? 'غير مهيأ' : 'Not configured') : `▶ ${isArabic ? `مشاهدة إعلان ${name}` : `Watch ${name} ad`}`}
          </button>
        )}
      </section>
    </div>
  );
}

// الوقت المتبقي حتى منتصف الليل UTC، وهو حدّ اليوم في الخادم.
function useResetCountdown() {
  const read = () => {
    const minutes = Math.ceil((86_400_000 - (Date.now() % 86_400_000)) / 60_000);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  };
  const [value, setValue] = useState(read);
  useEffect(() => {
    const timer = window.setInterval(() => setValue(read()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return value;
}

type MonetagSession = {
  id: string;
  claimedToday: number;
  dailyLimit: number;
  reward: number;
  requiredSteps?: number;
};

type MonetagSessionStatus = {
  rewarded: boolean;
  credited?: boolean;
  settled: boolean;
  claimedToday: number;
  dailyLimit: number;
  reward: number;
};

type MonetagSdkResult = {
  reward_event_type?: string;
  event_type?: string;
  variable2?: string;
} | void;

type MonetagShowAd = (options: { ymid: string; requestVar: string }) => Promise<MonetagSdkResult>;

type MonetagFlow = 'idle' | 'loading' | 'first' | 'second' | 'confirming' | 'error' | 'limit';

export function AdsPage({
  userId,
  onReward,
  onNotify,
}: {
  userId: number | null;
  onReward: (amount: number, title: string, message: string) => void | Promise<void>;
  onNotify?: (tone: 'success' | 'info' | 'warning', title: string, message: string) => void;
}) {
  const { dir, isArabic } = useLanguage();
  const { ads } = useAdsteraAds();
  const storageKey = `vidreward.ads.daily.v1-${userId ?? 'guest'}`;
  const [today, setToday] = useState(getLocalDayKey);
  const [progress, setProgress] = useState(() => loadDailyProgress(storageKey));
  const [config, setConfig] = useState<AdConfig>(FALLBACK_AD_CONFIG);
  const [activeProvider, setActiveProvider] = useState<AdProvider | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [monetagFlow, setMonetagFlow] = useState<MonetagFlow>('idle');
  const [wheelOpen, setWheelOpen] = useState(false);
  const monetagSessionRef = useRef<string | null>(null);
  const monetagBusy = monetagFlow === 'loading' || monetagFlow === 'first' || monetagFlow === 'second' || monetagFlow === 'confirming';

  // يوقف إعلانات Social أثناء إعلان Monetag.
  useEffect(() => {
    setRewardAdBusy(monetagBusy);
    return () => setRewardAdBusy(false);
  }, [monetagBusy]);

  useEffect(() => {
    if (!userId) return;
    Promise.all([
      apiGet<{ claimedToday: number; dailyLimit: number; reward: number; cardCount?: number; browseSeconds?: number; refreshSeconds?: number }>('ads/progress/adstera'),
      apiGet<{ claimedToday: number; dailyLimit: number; reward: number }>('ads/progress/monetag'),
    ])
      .then(([adstera, monetag]) => {
        setConfig({
          adsteraLimit: Number(adstera.dailyLimit),
          adsteraReward: Number(adstera.reward),
          monetagLimit: Number(monetag.dailyLimit),
          monetagReward: Number(monetag.reward),
          cardCount: Number(adstera.cardCount) || FALLBACK_AD_CONFIG.cardCount,
          browseSeconds: Number(adstera.browseSeconds) || FALLBACK_AD_CONFIG.browseSeconds,
          refreshSeconds: Number(adstera.refreshSeconds) || FALLBACK_AD_CONFIG.refreshSeconds,
        });
        setProgress({
          day: getLocalDayKey(),
          adstera: adstera.claimedToday,
          monetag: monetag.claimedToday,
        });
      })
      .catch(() => undefined);
  }, [userId, today]);

  useEffect(() => {
    const interval = window.setInterval(() => setToday(getLocalDayKey()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setProgress(loadDailyProgress(storageKey));
  }, [storageKey]);

  useEffect(() => {
    if (progress.day !== today) setProgress(emptyProgress(today));
  }, [progress.day, today]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(progress));
    } catch {
      // The ad list still works for the current session if storage is unavailable.
    }
  }, [progress, storageKey]);

  const daily = progress.day === today ? progress : emptyProgress(today);
  const adsFor = (provider: AdProvider) => ads.filter((ad) => ad.enabled && ad.provider === provider);
  const activeBannerAds = activeProvider ? adsFor(activeProvider).filter((ad) => ad.format === '320x50') : [];
  const activeSocialAds = activeProvider ? adsFor(activeProvider).filter((ad) => ad.format === 'social') : [];
  const hasActiveExperienceAds = activeBannerAds.length > 0 || activeSocialAds.length > 0;
  const limitFor = (provider: AdProvider) => (provider === 'monetag' ? config.monetagLimit : config.adsteraLimit);
  const rewardFor = (provider: AdProvider) => (provider === 'monetag' ? config.monetagReward : config.adsteraReward);
  const resetIn = useResetCountdown();

  useEffect(() => {
    if (activeProvider === 'adstera' && !hasActiveExperienceAds) setActiveProvider(null);
  }, [activeProvider, hasActiveExperienceAds]);

  const copy = isArabic
    ? {
        eyebrow: 'إعلانات Adsterra و Monetag',
        title: 'شاهد الإعلان واحصل على مكافأتك.',
        description: 'أكمل جلسة الإعلان لتحصل على مكافأة تُضاف إلى رصيدك بعد تسجيلها على الخادم.',
        rewardAdded: 'تمت إضافة المكافأة',
        rewardMessage: (reward: string) => `أُضيفت ${reward} إلى رصيدك.`,
      }
    : {
        eyebrow: 'ADSTERRA & MONETAG ADS',
        title: 'Watch the ad and earn your reward.',
        description: 'Complete an ad session to earn a reward after it is recorded by the server.',
        rewardAdded: 'Reward added',
        rewardMessage: (reward: string) => `${reward} was added to your balance.`,
      };

  const completeAd = async (provider: AdProvider | null, sessionId = '') => {
    if (provider !== 'adstera' || !hasActiveExperienceAds) {
      setActiveProvider(null);
      return;
    }
    if (claiming) return;
    setClaiming(true);
    setClaimError('');
    try {
      const result = await apiPost<{ reward: number; claimedToday: number }>('ads/reward/adstera', { sessionId });
      setProgress(current => ({
        ...(current.day === getLocalDayKey() ? current : emptyProgress()),
        [provider]: result.claimedToday,
      }));
      onReward(result.reward, copy.rewardAdded, copy.rewardMessage(formatReward(result.reward)));
      setActiveProvider(null);
    } catch {
      setClaimError(isArabic ? 'تعذر تسجيل المكافأة. تحقق من اتصالك ثم حاول مجددًا.' : 'Reward could not be recorded. Check your connection and retry.');
    } finally {
      setClaiming(false);
    }
  };

  // Monetag: بعد الضغط على «شاهد» يبدأ الإعلان الأول فورًا، وعند انتهائه يبدأ التالي تلقائيًا، وبعد إكمال العدد المطلوب من الإعلانات (تحدده الإدارة) تُمنح المكافأة مباشرة.
  const finishMonetagReward = async (current: MonetagSessionStatus) => {
    setProgress(value => ({
      ...(value.day === getLocalDayKey() ? value : emptyProgress()),
      monetag: current.claimedToday,
    }));
    monetagSessionRef.current = null;
    if (current.rewarded || current.credited) {
      setMonetagFlow('idle');
      await onReward(
        current.reward,
        copy.rewardAdded,
        copy.rewardMessage(formatReward(current.reward)),
      );
      return;
    }
    if (current.settled && current.claimedToday >= current.dailyLimit) {
      setMonetagFlow('limit');
      onNotify?.('warning', isArabic ? 'الحد اليومي' : 'Daily limit', isArabic ? 'اكتملت الإعلانات، لكن الحد اليومي استُخدم قبل تسجيل المكافأة.' : 'All ads completed, but the daily limit was reached before the reward was recorded.');
      return;
    }
    setMonetagFlow('idle');
  };

  const runMonetagPair = async () => {
    if (monetagBusy) return;
    setMonetagFlow('loading');
    const notifyLoading = () => onNotify?.('info', isArabic ? 'تحميل Monetag' : 'Loading Monetag', '');
    const notifyIncomplete = () => onNotify?.('warning', isArabic ? 'لم يكتمل إعلان' : 'Ad not completed', '');
    let bothWatched = false;
    try {
      const showAd = (window as unknown as { show_12505411?: MonetagShowAd }).show_12505411;
      if (typeof showAd !== 'function') {
        setMonetagFlow('error');
        onNotify?.('warning', isArabic ? 'تحميل Monetag' : 'Loading Monetag', isArabic ? 'لم يتم تحميل إعلان Monetag بعد. حاول مجددًا بعد قليل.' : 'The Monetag SDK has not loaded yet. Try again in a moment.');
        return;
      }

      let session: MonetagSession;
      try {
        session = await apiPost<MonetagSession>('ads/monetag/session', {});
      } catch (error) {
        if (error instanceof Error && /limit/i.test(error.message)) {
          setMonetagFlow('limit');
          onNotify?.('warning', isArabic ? 'الحد اليومي' : 'Daily limit', isArabic ? `وصلت إلى الحد اليومي (${config.monetagLimit}).` : `You have reached the daily limit (${config.monetagLimit}).`);
        } else {
          setMonetagFlow('error');
          onNotify?.('warning', isArabic ? 'تعذر تشغيل الإعلان' : 'Could not start the ad', isArabic
            ? 'تأكد من فتح التطبيق داخل Telegram وحاول مجددًا.'
            : 'Make sure the app is open in Telegram and try again.');
        }
        return;
      }
      monetagSessionRef.current = session.id;
      setConfig(current => ({ ...current, monetagLimit: Number(session.dailyLimit), monetagReward: Number(session.reward) }));
      // عدد الإعلانات المطلوبة قبل المكافأة يحدده الخادم (من لوحة الإدارة) ويُثبَّت على الجلسة.
      const totalAds = Math.max(1, Math.min(10, Math.trunc(Number(session.requiredSteps)) || 2));
      // نعيد محاولة إبلاغ الخادم عند انقطاع لحظي حتى لا يضيع إعلان شاهده المستخدم فعلًا.
      const reportStep = async (step: number) => {
        let lastError: unknown;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            return await apiPost(`ads/monetag/session/${encodeURIComponent(session.id)}/complete`, { step });
          } catch (error) {
            lastError = error;
            await new Promise((resolve) => window.setTimeout(resolve, 700));
          }
        }
        throw lastError;
      };

      const adOptions = (step: number) => ({ ymid: `${session.id}_${step}`, requestVar: `vidreward_${session.id}_${step}` });
      // نحمّل الإعلان التالي مسبقًا أثناء مشاهدة الحالي حتى لا يتأخر ظهوره (الفشل هنا لا يوقف التدفق).
      const preloadAd = (step: number) => {
        try {
          const preload = (showAd as unknown as (options: Record<string, string>) => Promise<unknown>)({ ...adOptions(step), type: 'preload' });
          return Promise.resolve(preload).then(() => true, () => false);
        } catch {
          return Promise.resolve(false);
        }
      };
      // إن فشل الإعلان بسرعة (تعذّر تحميله وليس أن المستخدم أغلقه) نعيد المحاولة بدل إعلان "لم يكتمل".
      const showWithRetry = async (options: { ymid: string; requestVar: string }, attempts: number): Promise<MonetagSdkResult> => {
        let lastError: unknown = new Error('Ad was not valued');
        for (let attempt = 0; attempt < attempts; attempt += 1) {
          const startedAt = Date.now();
          try {
            const result = await showAd(options);
            if (result?.reward_event_type === 'valued') return result;
            lastError = new Error('Ad was not valued');
          } catch (error) {
            lastError = error;
          }
          if (Date.now() - startedAt > 5000 || attempt === attempts - 1) break;
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
        }
        throw lastError;
      };

      // الإعلانات تتتابع تلقائيًا؛ نُبلغ الخادم بكل إعلان مكتمل في الخلفية ونبدأ التالي فورًا بدون انتظار.
      const earlierReports: Array<{ step: number; done: Promise<boolean> }> = [];
      for (let step = 1; step <= totalAds; step += 1) {
        setMonetagFlow(step === 1 ? 'first' : 'second');
        notifyLoading();
        if (step < totalAds) void preloadAd(step + 1);
        if (step > 1) await new Promise((resolve) => window.setTimeout(resolve, 600));
        const result = await showWithRetry(adOptions(step), step === 1 ? 2 : 3);
        if (result?.reward_event_type !== 'valued') throw new Error(`Ad ${step} was not valued`);
        if (step < totalAds) earlierReports.push({ step, done: reportStep(step).then(() => true, () => false) });
      }
      bothWatched = true;
      setMonetagFlow('confirming');
      for (const report of earlierReports) {
        if (!(await report.done)) await reportStep(report.step);
      }
      const final = await reportStep(totalAds) as MonetagSessionStatus;
      await finishMonetagReward(final);
    } catch {
      if (bothWatched) {
        // شاهد المستخدم كل الإعلانات فعلًا؛ المشكلة في الاتصال بالخادم فقط، فلا نقول إنه لم يكمل.
        setMonetagFlow('idle');
        return;
      }
      setMonetagFlow('error');
      notifyIncomplete();
    }
  };

  const startProvider = (provider: AdProvider) => {
    const count = daily[provider];
    if ((provider === 'adstera' && !adsFor(provider).length) || count >= limitFor(provider) || activeProvider || monetagBusy) return;
    if (provider === 'monetag') {
      void runMonetagPair();
      return;
    }
    setClaimError('');
    setActiveProvider(provider);
  };

  return (
    <main data-testid="page-ads" aria-label={isArabic ? 'الإعلانات' : 'Ads'} dir={dir} className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-[430px] flex-col gap-[14px] bg-white px-4 pb-32 pt-[18px] leading-[1.2] text-[#1C2650] [font-family:Tajawal,sans-serif]">
      <div className="flex items-center justify-between">
        <h1 className="text-[26px] font-extrabold [font-family:Tajawal,sans-serif]">{isArabic ? 'الإعلانات' : 'Ads'}</h1>
        <img src={`${import.meta.env.BASE_URL}vidreward-mark.webp`} alt="" className="h-12 w-12 object-contain" />
      </div>
      <p className="text-[13px] text-[#5B6280]">{isArabic ? 'شاهد الإعلان واحصل على مكافأتك. العداد يتجدد يومياً.' : 'Watch an ad and get your reward. Counts reset daily.'}</p>

      <div className="flex justify-between px-2">
        <PaperTag color="bg-[#FFE3A3]" tilt="-rotate-3" label={isArabic ? 'إعلانات اليوم' : 'Ads today'} value={String(daily.adstera + daily.monetag)} />
        <PaperTag color="bg-[#CDEBD9]" tilt="rotate-1" label={isArabic ? 'ربح اليوم' : 'Earned today'} value={formatReward(daily.adstera * config.adsteraReward + daily.monetag * config.monetagReward)} />
        <PaperTag color="bg-[#FFD2C7]" tilt="rotate-3" label={isArabic ? 'يتجدد بعد' : 'Resets in'} value={resetIn} />
      </div>

        {(['adstera','monetag'] as const).map(provider => {
          const available = provider === 'monetag' || adsFor(provider).length > 0;
          const name = provider === 'monetag' ? 'Monetag' : 'Adsterra';
          return <RewardAdCard
            key={provider}
            provider={provider}
            title={isArabic ? `إعلانات ${name}` : `${name} ads`}
            description={provider === 'monetag'
              ? (isArabic ? 'أكمل جلسة الإعلان لتُضاف المكافأة' : 'Complete the ad session to get the reward')
              : available
                ? (isArabic ? `ابقَ في الصفحة ${config.browseSeconds} ثانية حتى ينتهي العداد` : `Stay ${config.browseSeconds} seconds until the timer ends`)
                : (isArabic ? `لا توجد شيفرات ${name} مفعّلة حاليًا.` : `No ${name} ad codes are enabled yet.`)}
            available={available}
            reward={rewardFor(provider)}
            completed={daily[provider]}
            limit={limitFor(provider)}
            blocked={activeProvider !== null || monetagBusy || !available}
            isArabic={isArabic}
            onStart={() => startProvider(provider)}
          />;
        })}
        <LuckyWheelCard isArabic={isArabic} blocked={activeProvider !== null || monetagBusy || wheelOpen} onStart={() => setWheelOpen(true)} />

      {wheelOpen && (
        <LuckyWheelPage userId={userId} isArabic={isArabic} onReward={onReward} onClose={() => setWheelOpen(false)} />
      )}

      {activeProvider === 'adstera' && (
        <AdsterraExperience
          isArabic={isArabic}
          provider={activeProvider}
          reward={config.adsteraReward}
          banners={activeBannerAds}
          cardCount={config.cardCount}
          browseSeconds={config.browseSeconds}
          refreshSeconds={config.refreshSeconds}
          onClaim={(sessionId) => { void completeAd(activeProvider, sessionId); }}
          claiming={claiming}
          claimError={claimError}
        />
      )}
    </main>
  );
}
