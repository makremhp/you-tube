import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  UserRoundPlus,
  UsersRound,
  Eye,
  Clapperboard,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import { PaperTag, PaperTags } from '@/components/paper';
import { PageBannerAd } from '@/components/page-banner-ad';
import { apiGet, apiPost } from '@/lib/api';

type AchievementSnapshot = {
  referralsTotal: number;
  referralsToday: number;
  browsingSessions: number;
  monetagSessions: number;
  claimed: string[];
  claimedToday: string[];
  settings?: Partial<Record<'monetag_200' | 'monetag_500', { reward: number; target: number }>>;
};

type AchievementId = 'invite_daily' | 'referrals_20' | 'referrals_50' | 'referrals_100' | 'browse_100' | 'monetag_200' | 'monetag_500';

type Achievement = {
  id: AchievementId;
  title: string;
  description: string;
  reward: number;
  target: number;
  value: number;
  icon: typeof UsersRound;
  tone: 'blue' | 'violet' | 'cyan' | 'amber';
  action: 'invite' | 'browse' | 'monetag';
  daily?: boolean;
};

const EMPTY: AchievementSnapshot = {
  referralsTotal: 0,
  referralsToday: 0,
  browsingSessions: 0,
  monetagSessions: 0,
  claimed: [],
  claimedToday: [],
};

export function AchievementsPage({
  onNavigate,
  onNotify,
}: {
  onNavigate: (screen: 'publish' | 'ads') => void;
  onNotify?: (tone: 'success' | 'info' | 'warning', title: string, message: string) => void;
}) {
  const { dir, isArabic } = useLanguage();
  const [snapshot, setSnapshot] = useState<AchievementSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claiming, setClaiming] = useState<AchievementId | null>(null);
  const [error, setError] = useState('');
  const text = (ar: string, en: string) => isArabic ? ar : en;

  const loadProgress = async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      setSnapshot(await apiGet<AchievementSnapshot>('achievements'));
    } catch {
      setError(text('تعذّر تحميل الإنجازات. افتح التطبيق من Telegram ثم أعد المحاولة.', 'Achievements could not be loaded. Open the app in Telegram and try again.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadProgress();
  }, []);

  const current = snapshot ?? EMPTY;
  const tasks = useMemo<Achievement[]>(() => [
    {
      id: 'invite_daily',
      title: text('ادعُ 3 أصدقاء اليوم', 'Invite 3 friends today'),
      description: text('كل 3 أصدقاء جدد يسجّلون عبر رابطك يفتحون مكافأتك اليومية.', 'Earn this daily reward when 3 new friends join through your referral link.'),
      reward: 0.007,
      target: 3,
      value: current.referralsToday,
      icon: UserRoundPlus,
      tone: 'blue',
      action: 'invite',
      daily: true,
    },
    {
      id: 'referrals_20',
      title: text('وصل إلى 20 إحالة', 'Reach 20 referrals'),
      description: text('اجمع 20 إحالة مسجّلة لتحصل على مكافأة لمرة واحدة.', 'Bring in 20 registered referrals to unlock this one-time reward.'),
      reward: 0.04,
      target: 20,
      value: current.referralsTotal,
      icon: UsersRound,
      tone: 'violet',
      action: 'invite',
    },
    {
      id: 'referrals_50',
      title: text('وصل إلى 50 إحالة', 'Reach 50 referrals'),
      description: text('واصل مشاركة رابطك وافتح مكافأة هذا الإنجاز.', 'Keep sharing your link to unlock this milestone reward.'),
      reward: 0.1,
      target: 50,
      value: current.referralsTotal,
      icon: UsersRound,
      tone: 'cyan',
      action: 'invite',
    },
    {
      id: 'referrals_100',
      title: text('وصل إلى 100 إحالة', 'Reach 100 referrals'),
      description: text('أكمل 100 إحالة مسجّلة للحصول على أعلى مكافأة إحالات.', 'Reach 100 registered referrals for the top referral milestone.'),
      reward: 0.2,
      target: 100,
      value: current.referralsTotal,
      icon: Sparkles,
      tone: 'amber',
      action: 'invite',
    },
    {
      id: 'browse_100',
      title: text('أكمل 100 عملية تصفّح اليوم', 'Complete 100 browsing sessions today'),
      description: text('تُحتسب جلسات التصفح المكتملة والمسجّلة في رصيدك.', 'Completed, server-recorded browsing sessions count toward this goal.'),
      reward: 0.01,
      target: 100,
      value: current.browsingSessions,
      icon: Eye,
      tone: 'blue',
      action: 'browse',
      daily: true,
    },
    ...(['monetag_200', 'monetag_500'] as const).map((id): Achievement => {
      const { reward, target } = current.settings?.[id] ?? { reward: 0.01, target: id === 'monetag_200' ? 200 : 500 };
      return {
        id,
        title: text(`أكمل ${target} جلسة Monetag اليوم`, `Complete ${target} Monetag sessions today`),
        description: text('كل مرة ينجح فيها الإعلانان وتُسجَّل مكافأتهما تُحتسب جلسة واحدة.', 'One session counts only after both ads succeed and their reward is recorded.'),
        reward,
        target,
        value: current.monetagSessions,
        icon: Clapperboard,
        tone: 'violet',
        action: 'monetag',
        daily: true,
      };
    }),
  ], [current, isArabic]);

  const claim = async (task: Achievement) => {
    if (claiming) return;
    if (task.value < task.target) {
      onNavigate(task.action === 'invite' ? 'publish' : 'ads');
      return;
    }
    setClaiming(task.id);
    setError('');
    try {
      const result = await apiPost<{ reward: number; progress: AchievementSnapshot }>('achievements/claim', { id: task.id });
      setSnapshot(result.progress);
      onNotify?.('success', text('تم استلام المكافأة', 'Reward claimed'), text(`أُضيفت $${Number(result.reward).toFixed(3)} إلى رصيدك.`, `$${Number(result.reward).toFixed(3)} was added to your balance.`));
    } catch (claimError) {
      const message = claimError instanceof Error && /already claimed/i.test(claimError.message)
        ? text('سبق استلام مكافأة هذا الإنجاز.', 'This achievement has already been claimed.')
        : text('لم تكتمل المهمة بعد أو تعذّر تسجيل المكافأة. حدّث التقدم وحاول مجددًا.', 'The goal is not complete yet, or the reward could not be recorded. Refresh and try again.');
      setError(message);
      onNotify?.('warning', text('تعذّر استلام المكافأة', 'Could not claim reward'), message);
      await loadProgress(true);
    } finally {
      setClaiming(null);
    }
  };

  const todayClaimed = new Set(current.claimedToday);
  const onceClaimed = new Set(current.claimed);
  const dailyTasks = tasks.filter((task) => task.daily);
  const oneTimeTasks = tasks.filter((task) => !task.daily);
  const totalClaimed = tasks.filter((task) => task.daily ? todayClaimed.has(task.id) : onceClaimed.has(task.id)).length;

  const colors = ['bg-[#E7DEFF] -rotate-2', 'bg-[#FFE0D3] rotate-2', 'bg-[#D8F0E3] rotate-1', 'bg-[#FFF0C2] -rotate-1'];

  const renderCard = (task: Achievement, index: number) => {
    const reached = task.value >= task.target;
    const claimed = task.daily ? todayClaimed.has(task.id) : onceClaimed.has(task.id);
    const isClaiming = claiming === task.id;
    const state = isClaiming ? text('جارٍ الاستلام', 'Claiming') : claimed ? text('تم الاستلام ✓', 'Claimed ✓') : reached ? text('استلم المكافأة', 'Claim') : '';

    return (
      <div key={task.id} data-testid={`achievement-${task.id}`} className="drop-shadow-[0_6px_6px_rgba(28,38,80,.22)]">
        <button
          type="button"
          data-testid={`button-achievement-${task.id}`}
          onClick={() => void claim(task)}
          disabled={loading || Boolean(claiming) || claimed}
          className={`flex h-full w-full flex-col items-center gap-0.5 px-2 py-3 text-center [clip-path:polygon(20px_0,100%_0,100%_100%,0_100%,0_20px)] ${task.daily ? colors[index % 4] : `bg-[#DCE6FF] ${index === 1 ? 'rotate-1' : '-rotate-1'}`}`}
        >
          <span className="text-[13px]">{task.title}</span>
          <b dir="ltr" className="text-[22px] font-extrabold tabular-nums">{Math.min(task.value, task.target)}/{task.target}</b>
          <b dir="ltr" className="rounded-full bg-white px-3 text-[13px] font-extrabold text-[#0F7F70] shadow-sm">+${task.reward.toFixed(3)}</b>
          {state && <span className={`mt-1 rounded-lg px-2 py-1 text-[11px] font-extrabold ${claimed ? 'text-[#0F6B4C]' : 'bg-[#FFC94A]'}`}>{state}</span>}
        </button>
      </div>
    );
  };

  return (
    <main data-testid="page-achievements" dir={dir} className="mx-auto flex w-full max-w-[430px] flex-col gap-[14px] bg-white px-4 pb-32 pt-[18px] leading-[1.2] text-[#1C2650] [font-family:Tajawal,sans-serif]">
      <div className="flex items-center justify-between">
        <h1 className="text-[26px] font-extrabold [font-family:Tajawal,sans-serif]">{text('الإنجازات', 'Achievements')}</h1>
        <button type="button" data-testid="button-refresh-achievements" aria-label={text('تحديث', 'Refresh')} onClick={() => void loadProgress(true)} disabled={loading || refreshing}>
          <img src={`${import.meta.env.BASE_URL}vidreward-mark.webp`} alt="" className={`h-12 w-12 object-contain ${refreshing ? 'animate-pulse' : ''}`} />
        </button>
      </div>
      <PaperTags>
        <PaperTag color="bg-[#FFE3A3]" tilt="-rotate-3" label={text('الإحالات', 'Referrals')} value={current.referralsTotal.toLocaleString()} />
        <PaperTag color="bg-[#CDEBD9]" tilt="rotate-1" label={text('مستلمة', 'Claimed')} value={String(totalClaimed)} />
        <PaperTag color="bg-[#FFD2C7]" tilt="rotate-3" label={text('تصفّح اليوم', 'Browsing')} value={current.browsingSessions.toLocaleString()} />
      </PaperTags>

      <PageBannerAd position="top" />
      {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-[#FFF0C2] px-4 py-3 text-[12px]"><span>{error}</span><button type="button" onClick={() => void loadProgress(true)} className="shrink-0 font-bold underline">{text('إعادة المحاولة', 'Retry')}</button></div>}

      <h2 className="text-[15px] font-medium [font-family:Tajawal,sans-serif]">{text('يومية · تتجدد 00:00 UTC', 'Daily · resets 00:00 UTC')}</h2>
      <div className="grid grid-cols-2 gap-3">{loading ? <LoadingCards /> : dailyTasks.map(renderCard)}</div>

      <PageBannerAd position="middle" />
      <h2 className="text-[15px] font-medium [font-family:Tajawal,sans-serif]">{text('دائمة · مرة واحدة', 'Lifetime · one time')}</h2>
      <div className="grid grid-cols-3 gap-3">{loading ? <LoadingCards /> : oneTimeTasks.map(renderCard)}</div>
      <PageBannerAd position="bottom" />
    </main>
  );
}

function LoadingCards() {
  return <div className="min-h-[185px] animate-pulse rounded-[22px] border border-slate-200/80 bg-white p-5"><div className="h-10 w-10 rounded-2xl bg-slate-100" /><div className="mt-4 h-3 w-1/2 rounded bg-slate-100" /><div className="mt-3 h-2 w-full rounded bg-slate-100" /><div className="mt-5 h-9 w-28 rounded-xl bg-slate-100" /></div>;
}
