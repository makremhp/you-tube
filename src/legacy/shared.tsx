import { ChatPage, chatSeenKey } from '@/pages/ChatPage';
import { apiGet } from '@/lib/api';
import { useEquippedFrame } from '@/lib/avatarFrame';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentType, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { MessageCircle, ShoppingBag,
  ArrowDownLeft,
  ImagePlus,
  ArrowUpLeft,
  Activity,
  Award,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clipboard,
  Clock3,
  Copy,
  DollarSign,
  Eye,
  ExternalLink,
  FileText,
  Film,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Link2,
  Megaphone,
  Menu,
  MoreHorizontal,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  WalletCards,
  X,
  PlaySquare,
  Info,
  Loader2,
} from 'lucide-react';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { LanguageProvider, useLanguage } from '@/i18n';
import { SiteImage, SiteImageBox, useSiteImageBoxStyle } from '@/lib/siteImages';
import { SiTelegram, SiTiktok, SiYoutube } from 'react-icons/si';

const queryClient = new QueryClient();

type TelegramUser = {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
};

type TelegramWebApp = {
  initData: string;
  initDataUnsafe?: { user?: TelegramUser };
  ready: () => void;
  expand: () => void;
  platform?: string;
  openLink?: (url: string, options?: { try_instant_view?: boolean; try_browser?: string }) => void;
  openInvoice?: (url: string, callback?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void) => void;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

function getTelegramUser(): TelegramUser | null {
  return window.Telegram?.WebApp?.initDataUnsafe?.user ?? null;
}

function getTelegramUserFromHash(): TelegramUser | null {
  try {
    const serializedUser = new URLSearchParams(window.location.hash.slice(1)).get('telegram');
    if (!serializedUser) return null;
    const parsed = JSON.parse(serializedUser) as Partial<TelegramUser>;
    const photoUrl = typeof parsed.photo_url === 'string' && /^https?:\/\//i.test(parsed.photo_url)
      ? parsed.photo_url
      : undefined;
    if (!Number.isSafeInteger(parsed.id) || Number(parsed.id) <= 0 || typeof parsed.first_name !== 'string') return null;
    return {
      id: Number(parsed.id),
      first_name: parsed.first_name.slice(0, 80),
      last_name: typeof parsed.last_name === 'string' ? parsed.last_name.slice(0, 80) : undefined,
      username: typeof parsed.username === 'string' ? parsed.username.replace(/^@/, '').slice(0, 64) : undefined,
      photo_url: photoUrl,
    };
  } catch {
    return null;
  }
}

function getShortName(name?: string) {
  return Array.from((name ?? '').trim()).slice(0, 5).join('') || 'زائر';
}

function getUserDisplayName(user: TelegramUser | null, fallback = 'زائر') {
  if (user?.username) return `@${user.username.replace(/^@/, '')}`;
  if (user) return [user.first_name, user.last_name].filter(Boolean).join(' ');
  return fallback;
}

function getGreetingName(user: TelegramUser | null, fallback = 'زائر') {
  return Array.from((user?.first_name?.trim() || fallback)).slice(0, 5).join('');
}

function UserAvatar({ user, className = '', size = 36 }: { user: TelegramUser | null; className?: string; size?: number }) {
  const initials = getShortName(user?.first_name).slice(0, 1);
  const frame = useEquippedFrame();
  return (
    <span className="relative inline-block shrink-0">
    <div
      className={`grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-[#0e2452] text-xs font-bold text-white ring-2 ring-white ${className}`}
      style={{ width: size, height: size }}
      title={user ? `${user.first_name} · Telegram ID: ${user.id}` : 'حساب المستخدم'}
      aria-label={user ? `حساب ${user.first_name}` : 'حساب المستخدم'}
    >
      {user?.photo_url ? (
        <img src={user.photo_url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
      ) : initials}
    </div>
    {user && frame && <img src={frame} alt="" className="pointer-events-none absolute -inset-[21.4%] h-[142.8%] w-[142.8%] max-w-none" />}
    </span>
  );
}

type Video = {
  id: number;
  title: string;
  creator: string;
  views: string;
  reward: string;
  cpm: number;
  duration: number;
  status: 'نشط' | 'مسودة' | 'مكتمل' | 'موقوف';
  created: string;
  art: string;
  link: string;
  requestedViews?: number;
  budget?: number;
};

type PromotionPlatform = 'telegram' | 'tiktok';
type PromotionCampaign = {
  id: string;
  platform: PromotionPlatform;
  title: string;
  link: string;
  image?: string;
  targetCount: number;
  price: number;
  status: 'نشط' | 'بانتظار تحقق البوت' | 'موقوف';
  joinedCount?: number;
  completedCount?: number;
  joinedUserIds?: number[];
  completedUserIds?: number[];
  created: string;
};
type TaskProof = {
  campaignId: string;
  userId?: number;
  image: string;
  status: 'قيد المراجعة' | 'معتمد' | 'مرفوض';
  submittedAt: string;
};

const telegramPackageOptions = [
  { count: 100, price: 0.7 },
  { count: 300, price: 1.9 },
  { count: 500, price: 2.6 },
  { count: 700, price: 3 },
];
const tiktokPackageOptions = [
  { count: 100, price: 2 },
  { count: 200, price: 3.9 },
  { count: 350, price: 5.5 },
  { count: 500, price: 7 },
];

function formatDuration(seconds: number) {
  return `${seconds}s`;
}

const durationOptions = [
  { seconds: 10, cpm: '1.5', label: formatDuration(10) },
  { seconds: 20, cpm: '2', label: formatDuration(20) },
  { seconds: 40, cpm: '2.8', label: formatDuration(40) },
  { seconds: 80, cpm: '3.2', label: formatDuration(80) },
];

type TransactionStatus = 'تم' | 'قيد المعالجة' | 'تم الإلغاء' | 'مرفوض';
type PaymentMethod = 'stars' | 'binance' | 'web3';
type DepositMethod = 'stars' | 'web3';
type WithdrawMethod = 'binance' | 'web3';
type AppScreen = 'overview' | 'campaigns' | 'campaign-detail' | 'watch' | 'publish' | 'achievements' | 'store' | 'more' | 'add' | 'deposit' | 'withdraw' | 'deposit-history' | 'withdraw-history' | 'telegram-tasks' | 'tiktok-tasks' | 'tiktok-task' | 'ads' | 'admin-overview' | 'admin-users' | 'admin-banned' | 'admin-deposits' | 'admin-withdrawals' | 'admin-campaigns' | 'admin-proofs' | 'admin-ads' | 'admin-ad-stats' | 'admin-settings' | 'admin-maintenance' | 'admin-notifications' | 'admin-notification-preview' | 'admin-notification-images' | 'admin-suspicious' | 'admin-audit' | 'admin-images' | 'admin-store';

type DepositRecord = {
  id: string;
  amount: number;
  method: DepositMethod;
  destination: string;
  memoTag: string;
  blockchainTxId?: string;
  createdAt: string;
  status: TransactionStatus;
};

type WithdrawRecord = {
  id: string;
  amount: number;
  method: WithdrawMethod;
  destination: string;
  memoTag: string;
  blockchainTxId?: string;
  createdAt: string;
  status: TransactionStatus;
};

type AdvertisementSessionStatus = 'active' | 'paused' | 'completed';

type AdvertisementSession = {
  id: string;
  videoId: number;
  elapsedMs: number;
  requiredMs: number;
  status: AdvertisementSessionStatus;
  lastStartedAt?: number;
  lastStoppedAt?: number;
  credited: boolean;
};

function calculateViewerReward(cpm: number) {
  return cpm / 1000 * 0.2;
}

function formatUsd(amount: number) {
  return `$${amount.toFixed(4)}`;
}

function formatBalanceUsd(amount: number) {
  const precision = amount > 0 && amount < 0.01 ? 4 : 2;
  return `$${amount.toFixed(precision)}`;
}

function getEmbedUrl(url: string) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) {
      return `https://www.youtube.com/embed/${parsed.pathname.slice(1)}?rel=0`;
    }
    if (parsed.hostname.includes('youtube.com')) {
      const id = parsed.searchParams.get('v');
      return id ? `https://www.youtube.com/embed/${id}?rel=0` : url;
    }
    return url;
  } catch {
    return '';
  }
}

function getYoutubeVideoId(url: string) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) return parsed.pathname.slice(1);
    if (parsed.hostname.includes('youtube.com')) return parsed.searchParams.get('v') ?? '';
  } catch {
    return '';
  }
  return '';
}

function getBrowserVideoUrl(url: string) {
  // رابط الفيديو المباشر فقط (بدون صفحات وسيطة). صيغة /embed لا يلتقطها تطبيق YouTube فيبقى المشاهد في المتصفح.
  const videoId = getYoutubeVideoId(url);
  return /^[\w-]{11}$/.test(videoId) ? `https://www.youtube.com/embed/${videoId}` : url;
}

function openVideoInBrowser(url: string) {
  const target = getBrowserVideoUrl(url);
  const webApp = window.Telegram?.WebApp;
  if (webApp?.openLink) {
    // try_browser يفتح الرابط في متصفح الجهاز الخارجي بدل المتصفح المدمج أو تطبيق YouTube.
    const platform = String(webApp.platform ?? '').toLowerCase();
    const preferredBrowser = platform === 'android' ? 'chrome' : platform === 'ios' ? 'safari' : undefined;
    webApp.openLink(target, preferredBrowser
      ? { try_instant_view: false, try_browser: preferredBrowser }
      : { try_instant_view: false });
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}

function getVideoThumbnail(url: string) {
  const videoId = getYoutubeVideoId(url);
  return videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : '';
}

function createBrowserWatchUrl(user: TelegramUser | null) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
  const url = new URL(`${basePath}/`, window.location.origin);
  url.searchParams.set('view', 'earn');
  if (user) {
    // The fragment is not sent to the web server; it carries display-only profile context.
    url.hash = new URLSearchParams({
      telegram: JSON.stringify({
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        username: user.username,
        photo_url: user.photo_url,
      }),
    }).toString();
  }
  return url.toString();
}

function IconButton({
  label,
  children,
  onClick,
  className = '',
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      aria-label={label}
      data-testid={`button-${label}`}
      onClick={onClick}
      variant="icon"
      size="icon"
      className={`grid place-items-center rounded-xl ${className}`}
    >
      {children}
    </Button>
  );
}

function BrandMark() {
  const { dir } = useLanguage();
  return (
    <div className="flex items-center gap-3" dir={dir}>
      <SiteImageBox slot="logo" base={{ width: 40, height: 40 }} className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[13px] bg-[#1557ee] shadow-[0_8px_20px_rgba(21,87,238,.24)]">
        <SiteImage slot="logo" alt="VidReward" className="h-full w-full object-contain" />
      </SiteImageBox>
      <div className="leading-none">
        <div className="font-display text-[17px] font-bold tracking-tight text-[#0f1f46]">VidReward</div>
        <div className="mt-1 text-[9px] font-semibold tracking-[.18em] text-slate-400">WATCH · EARN · GROW</div>
      </div>
    </div>
  );
}

type WalletArtworkMethod = PaymentMethod | 'balance';

// الصور نفسها تُدار من لوحة الإدارة (صور المنصة)؛ هنا النص البديل فقط.
const walletArtwork: Record<WalletArtworkMethod, { alt: string }> = {
  stars: { alt: 'Stars wallet' },
  web3: { alt: 'محفظة Web3' },
  binance: { alt: 'محفظة Binance' },
  balance: { alt: 'رصيد بالدولار' },
};

function WalletArtwork({
  method,
  size = 'sm',
  className = '',
}: {
  method: WalletArtworkMethod;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizes = {
    xs: 'h-7 w-7',
    sm: 'h-10 w-10',
    md: 'h-16 w-16',
    lg: 'h-24 w-24',
  };
  const pixels = { xs: 28, sm: 40, md: 64, lg: 96 }[size];
  const boxStyle = useSiteImageBoxStyle(method, { width: pixels, height: pixels });
  return (
    <SiteImage
      slot={method}
      style={boxStyle}
      alt={walletArtwork[method].alt}
      className={`wallet-artwork shrink-0 ${sizes[size]} ${className}`}
      data-testid={`img-wallet-${method}`}
    />
  );
}

function PaymentMethodBadge({ method, compact = false }: { method: PaymentMethod; compact?: boolean }) {
  const { t } = useLanguage();
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 font-bold ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
      <WalletArtwork method={method} size="xs" />
      <span className="truncate">{t(methodLabel(method))}</span>
    </span>
  );
}

function Sidebar({
  mode,
  screen,
  telegramUser,
  adminEnabled,
  onModeChange,
  onNavigate,
  onAdd,
  onClose,
  open,
}: {
  mode: 'creator' | 'viewer' | 'admin';
  screen: AppScreen;
  telegramUser: TelegramUser | null;
  adminEnabled: boolean;
  onModeChange: (mode: 'creator' | 'viewer' | 'admin') => void;
  onNavigate: (screen: AppScreen) => void;
  onAdd: () => void;
  onClose?: () => void;
  open?: boolean;
}) {
  const { dir } = useLanguage();
  const navItems = mode === 'admin'
    ? [
        { icon: BarChart3, label: 'نظرة عامة', screen: 'admin-overview' as AppScreen },
        { icon: Users, label: 'مستخدمو Telegram', screen: 'admin-users' as AppScreen },
        { icon: ShieldCheck, label: 'المستخدمون المحظورون', screen: 'admin-banned' as AppScreen },
        { icon: DollarSign, label: 'الإيداعات', screen: 'admin-deposits' as AppScreen },
        { icon: WalletCards, label: 'السحوبات', screen: 'admin-withdrawals' as AppScreen },
        { icon: Megaphone, label: 'الحملات', screen: 'admin-campaigns' as AppScreen },
        { icon: CheckCircle2, label: 'إثباتات المهام', screen: 'admin-proofs' as AppScreen },
        { icon: FileText, label: 'مخزون Adstera', screen: 'admin-ads' as AppScreen },
        { icon: BarChart3, label: 'إحصائيات الإعلانات', screen: 'admin-ad-stats' as AppScreen },
        { icon: Settings2, label: 'الإعدادات', screen: 'admin-settings' as AppScreen },
        { icon: Activity, label: 'الصيانة', screen: 'admin-maintenance' as AppScreen },
        { icon: ImagePlus, label: 'صور المنصة', screen: 'admin-images' as AppScreen },
        { icon: ShoppingBag, label: 'متجر الإطارات', screen: 'admin-store' as AppScreen },
        { icon: Share2, label: 'الإشعارات', screen: 'admin-notifications' as AppScreen },
        { icon: BellRing, label: 'معاينة إشعارات البوت', screen: 'admin-notification-preview' as AppScreen },
        { icon: ImagePlus, label: 'صور الإشعارات', screen: 'admin-notification-images' as AppScreen },
        { icon: Timer, label: 'مستخدمون مشبوهون', screen: 'admin-suspicious' as AppScreen },
        { icon: Activity, label: 'سجل إجراءات الإدارة', screen: 'admin-audit' as AppScreen },
      ]
    : mode === 'creator'
      ? [
        { icon: BarChart3, label: 'نظرة عامة', screen: 'overview' as AppScreen },
        { icon: Film, label: 'إعلاناتي', screen: 'campaigns' as AppScreen },
        { icon: WalletCards, label: 'إيداع رصيد', screen: 'deposit' as AppScreen },
        { icon: History, label: 'سجل الإيداع', screen: 'deposit-history' as AppScreen },
      ]
    : [
        { icon: SiYoutube, label: 'شاهد واربح', screen: 'watch' as AppScreen },
        { icon: SiTelegram, label: 'مهام Telegram', screen: 'telegram-tasks' as AppScreen },
        { icon: SiTiktok, label: 'مهام TikTok', screen: 'tiktok-tasks' as AppScreen },
        { icon: Megaphone, label: 'Ads', screen: 'ads' as AppScreen },
        { icon: Award, label: 'الإنجازات', screen: 'achievements' as AppScreen },
        { icon: ShoppingBag, label: 'المتجر', screen: 'store' as AppScreen },
        { icon: Share2, label: 'نظام النشر', screen: 'publish' as AppScreen },
        { icon: WalletCards, label: 'سحب الأرباح', screen: 'withdraw' as AppScreen },
        { icon: History, label: 'سجل السحب', screen: 'withdraw-history' as AppScreen },
      ];

  return (
    <aside
      className={`${open ? 'translate-x-0' : 'translate-x-full'} fixed inset-y-0 right-0 z-50 flex min-h-0 w-[236px] flex-col overflow-y-auto overscroll-contain border-l border-slate-200 bg-white p-4 shadow-2xl transition-transform duration-300 lg:static lg:z-auto lg:w-[224px] lg:translate-x-0 lg:rounded-l-[28px] lg:border lg:shadow-none`}
      dir={dir}
    >
      <div className="flex items-center justify-between lg:block">
        <BrandMark />
        <IconButton label="إغلاق القائمة" onClick={onClose} className="lg:hidden">
          <X className="h-4 w-4" />
        </IconButton>
      </div>
      <div className="mt-10 rounded-[18px] border border-blue-100 bg-[#f4f8ff] p-1.5">
        <Button
          type="button"
          data-testid="button-switch-creator"
          onClick={() => { onModeChange('creator'); onClose?.(); }}
          variant="unstyled"
          size="fit"
          className={`flex w-full items-center gap-3 rounded-[13px] px-3 py-3 text-right text-sm font-semibold transition ${mode === 'creator' ? 'bg-white text-[#1557ee] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          <LayoutDashboard className="h-[18px] w-[18px]" />
          <span>نشر إعلان</span>
          {mode === 'creator' && <span className="mr-auto h-1.5 w-1.5 rounded-full bg-[#1557ee]" />}
        </Button>
        <Button
          type="button"
          data-testid="button-switch-viewer"
          onClick={() => { onModeChange('viewer'); onClose?.(); }}
          variant="unstyled"
          size="fit"
          className={`flex w-full items-center gap-3 rounded-[13px] px-3 py-3 text-right text-sm font-semibold transition ${mode === 'viewer' ? 'bg-white text-[#1557ee] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          <TrendingUp className="h-[18px] w-[18px]" />
          <span>اربح</span>
          {mode === 'viewer' && <span className="mr-auto h-1.5 w-1.5 rounded-full bg-[#1557ee]" />}
        </Button>
        {adminEnabled && (
          <Button
            type="button"
            data-testid="button-switch-admin"
            onClick={() => { onModeChange('admin'); }}
            variant="unstyled"
            size="fit"
            className={`flex w-full items-center gap-3 rounded-[13px] px-3 py-3 text-right text-sm font-semibold transition ${mode === 'admin' ? 'bg-white text-[#1557ee] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            <ShieldCheck className="h-[18px] w-[18px]" />
            <span>الإدارة</span>
            {mode === 'admin' && <span className="mr-auto h-1.5 w-1.5 rounded-full bg-[#1557ee]" />}
          </Button>
        )}
      </div>
      <div className="mt-8">
        <div className="mb-3 px-3 text-[10px] font-bold tracking-[.16em] text-slate-400">{mode === 'creator' ? 'إدارة الإعلانات' : mode === 'admin' ? 'صفحات الإدارة' : 'مساحة الربح'}</div>
        <nav className="space-y-1 pb-4">
          {navItems.map(({ icon: NavIcon, label, screen: itemScreen }, index) => (
            <Button
              type="button"
              key={label}
              data-testid={`button-side-${index}`}
              onClick={() => { onNavigate(itemScreen); onClose?.(); }}
              variant="unstyled"
              size="fit"
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition ${screen === itemScreen ? 'bg-[#edf3ff] font-bold text-[#1557ee]' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}
            >
              <NavIcon className="h-[17px] w-[17px]" />
              <span>{label}</span>
            </Button>
          ))}
        </nav>
      </div>
      <div className="mt-auto">
        {mode !== 'admin' && <div className="paper-card paper-card--blue mb-4 rounded-2xl bg-[#0e2452] p-4 text-white">
          <div className="mb-3 flex items-center justify-between">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10"><Sparkles className="h-4 w-4 text-cyan-300" /></span>
            <span className="text-[10px] font-semibold text-blue-200">ميزة جديدة</span>
          </div>
          <p className="text-sm font-bold">{mode === 'creator' ? 'موّل إعلانك بسهولة' : 'ابدأ بجمع أرباحك'}</p>
          <p className="mt-1 text-[11px] leading-5 text-blue-100/65">{mode === 'creator' ? 'أضف إعلاناً جديداً وحدد ميزانيته.' : 'أكمل المشاهدة وأضف الأرباح إلى رصيدك.'}</p>
           <Button type="button" data-testid="button-sidebar-add" onClick={() => mode === 'creator' ? onAdd() : onNavigate('watch')} variant="unstyled" size="fit" className="mt-4 flex items-center gap-1 text-xs font-bold text-cyan-300">
              {mode === 'creator' ? 'أضف إعلان الآن' : 'اذهب إلى المشاهدة'} <ArrowUpLeft className="h-3.5 w-3.5" />
           </Button>
        </div>}
        <div className="flex items-center gap-3 border-t border-slate-100 pt-4">
          <UserAvatar user={telegramUser} className="bg-[#dbe8ff] text-[#1557ee] ring-0" />
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-800">{telegramUser ? [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ') : 'زائر'}</div>
            <div className="mt-0.5 truncate text-[10px] text-slate-400">{telegramUser ? `Telegram ID: ${telegramUser.id}` : 'حساب منشئ'}</div>
          </div>
          <Settings2 className="mr-auto h-4 w-4 text-slate-400" />
        </div>
      </div>
    </aside>
  );
}

type ToastTone = 'success' | 'info' | 'warning';

type ToastMessage = {
  id: number;
  tone: ToastTone;
  title: string;
  message: string;
};

function ToastViewport({ toasts, onDismiss }: { toasts: ToastMessage[]; onDismiss: (id: number) => void }) {
  const { dir, t } = useLanguage();
  return (
    <div className="pointer-events-none fixed inset-x-4 top-4 z-[90] flex flex-col items-center gap-3 sm:inset-x-auto sm:right-6 sm:items-end" dir={dir} aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} data-testid={`toast-${toast.id}`} role={toast.tone === 'warning' ? 'alert' : 'status'} className="paper-card paper-card--blue pointer-events-auto flex w-full max-w-[410px] items-start gap-3 rounded-2xl border border-white/10 bg-[#0e2452] p-4 text-start text-white shadow-[0_16px_40px_rgba(14,36,82,.28)] backdrop-blur-md animate-rise">
          <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${toast.tone === 'success' ? 'bg-emerald-400/15 text-emerald-300' : toast.tone === 'warning' ? 'bg-amber-300/15 text-amber-300' : 'bg-cyan-300/15 text-cyan-200'}`}>
            {toast.tone === 'success' ? <CheckCircle2 className="h-4 w-4" /> : toast.tone === 'warning' ? <Timer className="h-4 w-4" /> : <Info className="h-4 w-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-white">{t(toast.title)}</div>
            {toast.message && <div className="mt-1 text-[11px] leading-5 text-blue-100/75">{t(toast.message)}</div>}
          </div>
           <Button type="button" data-testid={`button-dismiss-toast-${toast.id}`} onClick={() => onDismiss(toast.id)} variant="ghost" size="icon" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-blue-100/60 transition hover:bg-white/10 hover:text-white" aria-label={t('إغلاق التنبيه')}>
            <X className="h-3.5 w-3.5" />
           </Button>
        </div>
      ))}
    </div>
  );
}

function Header({
  mode,
  screen,
  telegramUser,
  viewerBalance,
  advertiserBalance,
  onMenu,
  onAdd,
}: {
  mode: 'creator' | 'viewer' | 'admin';
  screen: AppScreen;
  telegramUser: TelegramUser | null;
  viewerBalance: number;
  advertiserBalance: number;
  onMenu: () => void;
  onAdd: () => void;
}) {
  const isViewer = mode === 'viewer';
  const balance = isViewer ? viewerBalance : advertiserBalance;
  const formattedBalance = balance.toFixed(2);
  const pageTitle = screen === 'deposit'
    ? 'إيداع رصيد'
    : screen === 'withdraw'
      ? 'سحب الأرباح'
      : screen === 'deposit-history'
        ? 'سجل الإيداع'
        : screen === 'withdraw-history'
          ? 'سجل السحب'
      : screen === 'add'
        ? 'إعلان جديد'
        : screen === 'campaigns'
          ? 'إعلاناتي'
          : screen === 'campaign-detail'
            ? 'تفاصيل الإعلان'
          : screen === 'watch'
            ? 'شاهد واربح'
              : screen === 'telegram-tasks'
                ? 'مهام Telegram'
                : screen === 'tiktok-tasks'
                  ? 'مهام TikTok'
                  : screen === 'tiktok-task'
                    ? 'مهمة TikTok'
                    : screen === 'ads'
                      ? 'Ads'
                      : screen === 'store'
        ? 'المتجر'
      : screen === 'achievements'
                        ? 'الإنجازات'
        : screen === 'publish'
          ? 'نظام النشر'
            : mode === 'admin' ? 'الإدارة' : mode === 'creator' ? 'نظرة عامة' : 'شاهد واربح';

  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    if (chatOpen || !window.Telegram?.WebApp?.initData) { setUnread(false); return undefined; }
    let active = true;
    let timer = 0;
    const check = async () => {
      if (document.visibilityState === 'visible') {
        const data = await apiGet<{ id: number }>('chat/latest').catch(() => null);
        let seen = 0;
        try { seen = Number(window.localStorage.getItem(chatSeenKey()) ?? 0); } catch { /* اختياري */ }
        if (active && data) setUnread(data.id > seen);
      }
      if (active) timer = window.setTimeout(check, 20000);
    };
    void check();
    return () => { active = false; window.clearTimeout(timer); };
  }, [chatOpen]);

  return (
    <header className="flex items-center justify-between border-b border-slate-200/80 bg-white/80 px-4 py-4 backdrop-blur md:px-8 lg:px-10">
      <div className="flex items-center gap-3">
        <IconButton label="فتح القائمة" onClick={onMenu} className="lg:hidden">
          <Menu className="h-5 w-5" />
        </IconButton>
        <IconButton label="المحادثة" onClick={() => setChatOpen(true)}>
          <span className="relative">
            <MessageCircle className="h-5 w-5" />
            {unread && <span className="absolute -end-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white" />}
          </span>
        </IconButton>
        {chatOpen && <ChatPage onClose={() => setChatOpen(false)} />}
        <div className="hidden items-center gap-2 text-sm text-slate-400 sm:flex">
          <span>الرئيسية</span>
          <ChevronLeft className="h-3.5 w-3.5" />
          <span className="font-semibold text-slate-700">{pageTitle}</span>
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        {mode === 'creator' && (
          <Button type="button" data-testid="button-header-add" onClick={onAdd} variant="primary" size="sm" className="hidden items-center gap-2 text-xs font-bold sm:flex">
            <Plus className="h-4 w-4" /> إضافة إعلان
          </Button>
        )}
        <div className="hidden h-9 w-px bg-slate-200 sm:block" />
        <span
          data-testid={isViewer ? 'header-viewer-balance' : 'header-advertiser-balance'}
          aria-label={`${formattedBalance}$`}
          dir="ltr"
          className={`rounded-full border px-2.5 py-1.5 font-mono text-[11px] font-bold tabular-nums sm:px-3 ${
            isViewer
              ? 'border-emerald-100 bg-[#f3fbf8] text-[#138c79]'
              : 'border-blue-100 bg-blue-50 text-[#2457d6]'
          }`}
        >
          {formattedBalance}$
        </span>
        <UserAvatar user={telegramUser} size={43.2} />
      </div>
    </header>
  );
}

function StatCard({
  icon: StatIcon,
  label,
  value,
  change,
  tone,
  iconClassName = '',
}: {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value: string;
  change?: string;
  tone: 'blue' | 'cyan' | 'navy' | 'sand';
  iconClassName?: string;
}) {
  const tones = {
    blue: 'bg-[#eff4ff] text-[#1557ee]',
    cyan: 'bg-[#e9fbfc] text-[#0796a5]',
    navy: 'bg-[#eef1f8] text-[#253961]',
    sand: 'bg-[#fff6e8] text-[#c98017]',
  };
  return (
    <div className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-[var(--shadow-soft)] transition hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
      <div className="flex items-start justify-between">
        <div className={`grid h-10 w-10 place-items-center rounded-xl ${tones[tone]}`}><StatIcon aria-hidden={true} className={`h-[19px] w-[19px] ${iconClassName}`} /></div>
        {change && <span className="flex items-center gap-0.5 text-[10px] font-bold text-[#13a18c]"><ArrowUpLeft className="h-3 w-3" /> {change}</span>}
      </div>
      <div className="mt-5 text-[12px] font-medium text-slate-400">{label}</div>
      <div className="mt-1 text-[25px] font-bold tracking-tight text-[#12234b]">{value}</div>
    </div>
  );
}

function VideoArtwork({ video, compact = false }: { video: Video; compact?: boolean }) {
  const thumbnail = getVideoThumbnail(video.link);

  return (
    <div className={`relative aspect-video w-full overflow-hidden ${compact ? 'rounded-xl' : 'rounded-[20px]'} ${thumbnail ? 'bg-slate-900' : video.art}`}>
      {thumbnail ? (
        <img src={thumbnail} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 opacity-[.12] [background-image:linear-gradient(120deg,transparent_25%,white_25%,white_27%,transparent_27%,transparent_62%,white_62%,white_64%,transparent_64%)]" />
      )}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="absolute h-[45px] w-[45px] rounded-full border border-white/25" />
        <span className="relative z-10 grid h-[34px] w-[34px] place-items-center rounded-full border border-white/50 bg-white/20 text-white backdrop-blur-md">
          <Play className="mr-[-1px] h-4 w-4 fill-current" />
        </span>
      </div>
    </div>
  );
}

function WatchPanel({
  video,
  progress,
  isPlaying,
  completed,
  session,
  onOpenVideo,
  onComplete,
  onClose,
}: {
  video: Video;
  progress: number;
  isPlaying: boolean;
  completed: boolean;
  session: AdvertisementSession | null;
  onOpenVideo: () => void;
  onComplete: () => Promise<boolean> | boolean | void;
  onClose: () => void;
}) {
  const { dir } = useLanguage();
  const [hasOpenedVideo, setHasOpenedVideo] = useState(false);
  const [rewardClaimed, setRewardClaimed] = useState(Boolean(session?.credited));
  const [claiming, setClaiming] = useState(false);
  const claimLockRef = useRef(false);

  // لا تظهر شاشة النجاح إلا بعد أن يؤكد الخادم المكافأة؛ عند الفشل يبقى الزر متاحًا لإعادة المحاولة.
  const claimReward = async () => {
    if (!completed || isPlaying || claimLockRef.current) return;
    claimLockRef.current = true;
    setClaiming(true);
    try {
      const result = await onComplete();
      if (result !== false) setRewardClaimed(true);
    } finally {
      claimLockRef.current = false;
      setClaiming(false);
    }
  };
  const percent = Math.min(100, (progress / video.duration) * 100);

  const openVideo = () => {
    onOpenVideo();
    openVideoInBrowser(video.link);
    setHasOpenedVideo(true);
  };

  return (
    <div className="watch-modal-backdrop fixed inset-0 z-[60] flex items-end justify-center bg-[#061333]/45 p-0 backdrop-blur-sm sm:items-center sm:p-5" dir={dir}>
      <div className="watch-modal-card max-h-[94vh] w-full max-w-[920px] overflow-y-auto rounded-t-[26px] bg-white shadow-2xl sm:rounded-[26px]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-7">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1557ee]"><Sparkles className="h-4 w-4" /> جلسة مشاهدة موثقة</div>
          </div>
          <IconButton label="إغلاق المشاهدة" onClick={onClose}><X className="h-4 w-4" /></IconButton>
        </div>
        <div className="grid md:grid-cols-[1.1fr_.9fr]">
          <div className="p-4 md:p-7">
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-[#0e2452]">
              <div className={`h-full w-full ${video.art} flex flex-col items-center justify-center px-6 text-center text-white`}>
                <div className="grid h-14 w-14 place-items-center rounded-2xl border border-white/30 bg-white/15 backdrop-blur-sm"><PlaySquare className="h-7 w-7" /></div>
                <div className="mt-4 text-sm font-bold">الفيديو جاهز للمشاهدة</div>
                <p className="mt-1 max-w-[260px] text-[11px] leading-5 text-white/70">سيُفتح الفيديو في المتصفح مباشرةً؛ شاهده ثم عد إلى هنا لإكمال التحقق.</p>
                <Button type="button" data-testid="button-open-youtube" onClick={openVideo} variant="secondary" size="sm" className="mt-4 flex items-center gap-2 bg-white text-xs font-bold text-[#12234b]">
                  <ExternalLink className="h-3.5 w-3.5" /> فتح الفيديو في المتصفح
                </Button>
              </div>
            </div>
            <div className="mt-5 flex items-start justify-between gap-4">
              <div><h2 data-no-translate className="text-lg font-bold leading-7 text-[#12234b]">{video.title}</h2><p data-no-translate className="mt-1 text-xs text-slate-400">{video.creator}</p></div>
              <span className="shrink-0 rounded-lg bg-[#eafbf8] px-2.5 py-2 text-sm font-bold text-[#159b89]">+ {video.reward}</span>
            </div>
            <div className="mt-5">
              <div className="mb-2 flex justify-between text-[10px] text-slate-400"><span>تقدم المشاهدة</span><span>{progress} / {formatDuration(video.duration)}</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#1557ee] transition-all duration-500" style={{ width: `${percent}%` }} /></div>
            </div>
          </div>
          <div className="border-t border-slate-100 bg-[#fbfcff] p-5 md:border-r md:border-t-0 md:p-7">
            {rewardClaimed || session?.credited ? (
              <div className="flex h-full min-h-[270px] flex-col items-center justify-center text-center">
                <div className="grid h-16 w-16 place-items-center rounded-full bg-[#eafbf8] text-[#159b89]"><Check className="h-8 w-8" /></div>
                <h3 className="mt-5 text-xl font-bold text-[#12234b]">أحسنت، تمت المشاهدة</h3>
                <p className="mt-2 max-w-[230px] text-xs leading-6 text-slate-400">أضيفت الأرباح إلى رصيدك بنجاح.</p>
                <div className="mt-5 rounded-xl bg-white px-7 py-3 text-lg font-bold text-[#159b89] shadow-sm">+ {video.reward}</div>
                <Button type="button" data-testid="button-close-complete" onClick={onClose} variant="ghost" size="fit" className="mt-5 text-xs font-bold text-[#1557ee]">مشاهدة فيديو آخر</Button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between"><span className="text-xs font-bold text-[#12234b]">أكمل المدة المطلوبة</span><Clock3 className="h-4 w-4 text-[#1557ee]" /></div>
                <div className="mt-5 rounded-2xl border border-blue-100 bg-[#eff4ff] p-4">
                  <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#1557ee]"><Clock3 className="h-5 w-5" /></div><div><div className="text-[11px] text-slate-500">المدة المطلوبة</div><div className="mt-0.5 text-xl font-bold text-[#12234b]">{formatDuration(video.duration)}</div></div></div>
                  <p className="mt-3 text-[11px] leading-5 text-slate-500">سيتم احتساب المكافأة بعد إكمال المشاهدة دون تخطي.</p>
                </div>
                <div className="mt-5 space-y-3">
                  <div className="flex items-center justify-between text-xs"><span className="text-slate-500">المكافأة المتوقعة</span><span className="font-bold text-[#159b89]">+ {video.reward}</span></div>
                   <div className="flex items-center justify-between text-xs"><span className="text-slate-500">حالة المشاهدة</span><span className={`font-bold ${isPlaying ? 'text-[#1557ee]' : completed ? 'text-[#159b89]' : hasOpenedVideo ? 'text-amber-600' : 'text-slate-400'}`}>{isPlaying ? 'الفيديو مفتوح — الوقت يُحتسب' : completed ? 'اكتملت المدة — جاهز للتحقق' : hasOpenedVideo ? 'المدة غير مكتملة' : 'افتح الفيديو أولاً'}</span></div>
                </div>
                 {!completed && hasOpenedVideo && !isPlaying && <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-[10px] leading-5 text-amber-700">لم تكتمل المدة بعد. ارجع إلى الفيديو وأكمل الوقت المطلوب؛ لن تُصرف المكافأة قبل إكماله.</div>}
                <Button type="button" data-testid="button-start-watch" onClick={() => { void claimReward(); }} disabled={isPlaying || !hasOpenedVideo || !completed || claiming} aria-busy={claiming} variant="primary" size="lg" className="mt-7 flex w-full items-center justify-center gap-2 text-sm font-bold">
                  {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {claiming ? 'جارٍ التحقق…' : completed ? 'تحقق واستلم المكافأة' : 'تحقق بعد إكمال مدة المشاهدة'}
                </Button>
                <div className="mt-5 flex items-center gap-2 text-[10px] leading-5 text-slate-400"><ShieldCheck className="h-4 w-4 shrink-0 text-[#159b89]" /> يُحتسب الوقت أثناء وجود التطبيق بالخلفية، وتُصرف المكافأة بعد العودة والتحقق.</div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PlatformSelector({
  selected,
  onSelect,
}: {
  selected: 'youtube' | PromotionPlatform;
  onSelect: (platform: 'youtube' | PromotionPlatform) => void;
}) {
  const options = [
    { value: 'youtube' as const, label: 'YouTube', icon: SiYoutube },
    { value: 'telegram' as const, label: 'Telegram', icon: SiTelegram },
    { value: 'tiktok' as const, label: 'TikTok', icon: SiTiktok },
  ];
  return (
    <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label="اختيار منصة الإعلان" data-testid="platform-selector">
      {options.map((option) => (
        <Button
          type="button"
          key={option.value}
          data-testid={`button-platform-${option.value}`}
          onClick={() => onSelect(option.value)}
          variant="unstyled"
          size="fit"
          aria-pressed={selected === option.value}
          className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-bold transition sm:gap-2 sm:px-4 ${selected === option.value ? 'border-[#1557ee] bg-[#edf3ff] text-[#1557ee] shadow-[0_0_0_2px_rgba(21,87,238,.08)]' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-[#1557ee]'}`}
        >
          <option.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
          {selected === option.value && <Check className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{option.label}</span>
        </Button>
      ))}
    </div>
  );
}

const invoiceLifetime = 15 * 60;
const generatedIdentifiers = new Set<string>();

function createUniqueIdentifier(prefix: string, size = 10) {
  let identifier = '';
  do {
    const randomPart = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, size).toUpperCase()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.slice(-size).toUpperCase();
    identifier = `${prefix}-${Date.now().toString(36).slice(-6).toUpperCase()}-${randomPart}`;
  } while (generatedIdentifiers.has(identifier));
  generatedIdentifiers.add(identifier);
  return identifier;
}

function formatHistoryDate(date = new Date(), language: 'ar' | 'en' = 'ar') {
  return new Intl.DateTimeFormat(language === 'ar' ? 'ar-TN' : 'en-US', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatRemaining(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainingSeconds = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainingSeconds}`;
}

function methodLabel(method: PaymentMethod) {
  if (method === 'stars') return 'Stars';
  return method === 'binance' ? 'Binance ID' : 'محفظة Web3';
}

function StatusBadge({ status }: { status: TransactionStatus }) {
  const { t } = useLanguage();
  const styles = {
    'تم': 'bg-[#eafbf8] text-[#159b89]',
    'قيد المعالجة': 'bg-amber-50 text-amber-700',
    'تم الإلغاء': 'bg-slate-100 text-slate-500',
    'مرفوض': 'bg-rose-50 text-rose-600',
  };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${styles[status]}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{t(status)}</span>;
}

function CopyableIdentifier({ label, value, tone = 'text-[#12234b]' }: { label: string; value: string; tone?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard access can be unavailable in an embedded preview.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="min-w-0">
      <div className="text-[9px] font-bold text-slate-400">{label}</div>
      <div className="mt-1 flex min-w-0 items-center gap-1">
        <code dir="ltr" className={`min-w-0 flex-1 truncate text-[10px] font-bold ${tone}`} title={value}>{value}</code>
        <Button type="button" onClick={copy} variant="ghost" size="icon" className="copy-action grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 transition hover:text-[#1557ee]" aria-label={`نسخ ${label}`}>
          {copied ? <Check className="h-3 w-3 text-[#159b89]" /> : <Copy className="h-3 w-3" />}
        </Button>
      </div>
    </div>
  );
}

function TransactionIdentifiers({ record }: { record: DepositRecord | WithdrawRecord }) {
  return (
    <div className="mt-4 grid gap-2 rounded-xl border border-slate-100 bg-[#fbfcff] p-3 sm:grid-cols-3">
      <CopyableIdentifier label="المعرّف الداخلي" value={record.id} />
      <CopyableIdentifier label="TXID الشبكة" value={record.blockchainTxId ?? 'سيظهر بعد التأكيد'} tone="text-[#1557ee]" />
      {record.memoTag && <CopyableIdentifier label="Memo / Tag" value={record.memoTag} tone="text-[#159b89]" />}
    </div>
  );
}

function CompactInvoiceValue({
  label,
  value,
  tone = 'text-[#12234b]',
  action,
}: {
  label: string;
  value: string;
  tone?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-[60px] min-w-0 items-center gap-3 rounded-[16px] border border-slate-100 bg-[#fbfcff] px-3.5 transition hover:border-blue-100 hover:bg-[#f7faff]">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[9px] font-bold tracking-wide text-slate-400">{label}</div>
        <code dir="ltr" className={`mt-1 block truncate text-[11px] font-bold ${tone}`} title={value}>{value}</code>
      </div>
      {action}
    </div>
  );
}

function HistoryStat({
  label,
  value,
  tone = 'text-[#12234b]',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex h-[60px] items-center justify-between rounded-[16px] border border-slate-200 bg-white px-4 shadow-[var(--shadow-soft)]">
      <span className="text-[10px] font-semibold text-slate-400">{label}</span>
      <strong className={`text-lg font-bold tracking-tight ${tone}`}>{value}</strong>
    </div>
  );
}

function CompactCopyableIdentifier({
  label,
  value,
  tone = 'text-[#12234b]',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard access can be unavailable in an embedded preview.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="min-w-0">
      <div className="truncate text-[9px] font-semibold text-slate-400">{t(label)}</div>
      <div className="mt-0.5 flex min-w-0 items-center gap-1">
        <code dir="ltr" className={`min-w-0 flex-1 truncate text-[10px] font-bold ${tone}`} title={value}>{value}</code>
        <Button type="button" onClick={copy} variant="ghost" size="icon" className="copy-action grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 transition hover:text-[#1557ee]" aria-label={`${t('نسخ')} ${t(label)}`} title={copied ? t('تم النسخ') : t('نسخ')}>
          {copied ? <Check className="h-2.5 w-2.5 text-[#159b89]" /> : <Copy className="h-2.5 w-2.5" />}
        </Button>
      </div>
    </div>
  );
}

function CompactHistoryRow({
  record,
  kind,
}: {
  record: DepositRecord | WithdrawRecord;
  kind: 'deposit' | 'withdraw';
}) {
  const { t, language } = useLanguage();
  const isDeposit = kind === 'deposit';
  const amount = new Intl.NumberFormat(language === 'ar' ? 'ar' : 'en', {
    minimumFractionDigits: isDeposit ? 2 : 4,
    maximumFractionDigits: isDeposit ? 2 : 4,
  }).format(record.amount);
  const iconTone = isDeposit ? 'bg-[#edf3ff] text-[#1557ee]' : 'bg-[#eafbf8] text-[#159b89]';
  const detailColumns = isDeposit ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4';

  return (
    <article data-testid={`row-${kind}-${record.id}`} className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_4px_14px_rgba(18,32,77,.035)] transition hover:border-blue-200 hover:shadow-[var(--shadow-soft)] sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconTone}`}>
            {isDeposit ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpLeft className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold text-[#12234b]">
              <span>{t(isDeposit ? 'إيداع' : 'سحب')}</span>
              <span dir="ltr">{amount} USDT</span>
            </div>
            <div className="mt-1 truncate text-[10px] text-slate-400">{t(record.createdAt)}</div>
          </div>
        </div>
        <StatusBadge status={record.status} />
      </div>

      <div className={`mt-4 grid ${detailColumns} gap-x-5 gap-y-3 border-t border-slate-100 pt-3`}>
        <div className="min-w-0">
          <div className="text-[9px] font-semibold text-slate-400">{t('الطريقة')}</div>
          <div className="mt-1 min-w-0 truncate"><PaymentMethodBadge method={record.method} compact /></div>
        </div>
        <div className="min-w-0">
          <div className="truncate text-[9px] font-semibold text-slate-400">{t(record.method === 'binance' ? 'الوجهة · Binance ID' : 'الوجهة')}</div>
          <code dir="ltr" className="mt-1 block truncate text-[10px] font-bold text-slate-600" title={record.destination}>{record.destination}</code>
        </div>
        {isDeposit && <CompactCopyableIdentifier label="Memo / Tag" value={record.memoTag} tone="text-[#159b89]" />}
        <CompactCopyableIdentifier label="رقم العملية" value={record.id} tone="text-[#1557ee]" />
        <CompactCopyableIdentifier label="TXID الشبكة" value={record.blockchainTxId ?? 'بعد التأكيد'} tone="text-[#253961]" />
      </div>
    </article>
  );
}

export type {
  TelegramUser,
  Video,
  PromotionPlatform,
  PromotionCampaign,
  TaskProof,
  TransactionStatus,
  PaymentMethod,
  DepositMethod,
  WithdrawMethod,
  AppScreen,
  DepositRecord,
  WithdrawRecord,
  AdvertisementSessionStatus,
  AdvertisementSession,
  ToastTone,
  ToastMessage,
};

export {
  getTelegramUser,
  getTelegramUserFromHash,
  getUserDisplayName,
  getGreetingName,
  formatDuration,
  calculateViewerReward,
  formatUsd,
  formatBalanceUsd,
  getEmbedUrl,
  getYoutubeVideoId,
  getVideoThumbnail,
  createBrowserWatchUrl,
  openVideoInBrowser,
  getBrowserVideoUrl,
  createUniqueIdentifier,
  formatHistoryDate,
  formatRemaining,
  methodLabel,
  UserAvatar,
  IconButton,
  BrandMark,
  WalletArtwork,
  PaymentMethodBadge,
  Sidebar,
  ToastViewport,
  Header,
  StatCard,
  VideoArtwork,
  WatchPanel,
  PlatformSelector,
  StatusBadge,
  CopyableIdentifier,
  TransactionIdentifiers,
  CompactInvoiceValue,
  HistoryStat,
  CompactCopyableIdentifier,
  CompactHistoryRow,
  telegramPackageOptions,
  tiktokPackageOptions,
  durationOptions,
  invoiceLifetime,
};
