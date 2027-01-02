import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Star, Ticket, UserPlus, Zap } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { setRewardAdBusy } from '@/components/social-ad-rotator';
import { setBrowseTaskActive } from '@/components/page-banner-ad';

type Wheel = { prizes: { amount: number; weight: number }[]; stars: number; spins: number; invited: number; invitesPerSpin: number };
const COLORS = ['#2457d6', '#0f9f8f', '#7c4ddb', '#d9467a', '#e8771e', '#1b86c9', '#c99312', '#d33a3a'];
const SPIN_MS = 4000;

// Web Audio: يُفتح الصوت عند ضغطة المستخدم، فيعمل لاحقًا حتى بعد انتظار الدفع.
let audio: AudioContext | null = null;
const buffers: Partial<Record<'spin' | 'win', Promise<AudioBuffer | null>>> = {};
function loadSound(name: 'spin' | 'win') {
  if (!audio) audio = new AudioContext();
  const ctx = audio;
  return (buffers[name] ??= fetch(`${import.meta.env.BASE_URL}sounds/wheel-${name}.mp3`)
    .then((r) => r.arrayBuffer()).then((data) => ctx.decodeAudioData(data)).catch(() => null));
}
function unlockSounds() {
  try { void loadSound('spin'); void loadSound('win'); void audio?.resume(); } catch { /* الصوت اختياري */ }
}
// تعيد دالة لإيقاف الصوت. صوت الدوران يتكرر حتى تتوقف العجلة.
function playSound(name: 'spin' | 'win', loop = false) {
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  try {
    void loadSound(name).then((buffer) => {
      if (stopped || !buffer || !audio) return;
      source = audio.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.connect(audio.destination);
      source.start();
    });
  } catch { /* الصوت اختياري */ }
  return () => { stopped = true; try { source?.stop(); } catch { /* توقف مسبقًا */ } };
}

// نقطة على الدائرة؛ الزاوية بالدرجات من الأعلى مع عقارب الساعة.
const at = (deg: number, r: number) => `${150 + r * Math.sin((deg * Math.PI) / 180)} ${150 - r * Math.cos((deg * Math.PI) / 180)}`;

export function LuckyWheelCard({ isArabic, blocked, onStart }: { isArabic: boolean; blocked: boolean; onStart: () => void }) {
  const [wheel, setWheel] = useState<Wheel | null>(null);
  // يُعاد التحميل بعد إغلاق صفحة العجلة (blocked يتغير عند فتحها وإغلاقها).
  useEffect(() => { apiGet<Wheel>('wheel').then(setWheel).catch(() => undefined); }, [blocked]);
  const top = wheel?.prizes?.length ? Math.max(...wheel.prizes.map((p) => p.amount)) : 0.2;
  const per = wheel?.invitesPerSpin || 2;
  const done = wheel ? wheel.invited % per : 0;
  return (
    <section data-testid="card-lucky-wheel" className="paper-card paper-card--gold relative isolate overflow-hidden rounded-2xl border border-amber-200/60 bg-[radial-gradient(circle_at_94%_0%,rgba(255,224,130,.45),transparent_8rem),linear-gradient(135deg,#8a6212_0%,#5a3d0c_55%,#2b1d08_100%)] p-3 text-white shadow-xl shadow-amber-950/20 transition duration-200 hover:-translate-y-0.5">
      <div className="flex items-center gap-3 rounded-xl px-1.5 py-1">
        <img src={`${import.meta.env.BASE_URL}wheel-card.webp`} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-lg" />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span className="text-[9px] font-bold uppercase tracking-[.13em] text-amber-200">{isArabic ? 'لف واربح' : 'SPIN & EARN'}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold text-amber-50/80">Stars</span>
          </div>
          <h2 className="truncate text-sm font-bold">{isArabic ? 'عجلة الحظ' : 'Lucky wheel'}</h2>
        </div>
        <span dir="ltr" className="shrink-0 rounded-xl bg-[#ffd76a] px-2.5 py-1.5 font-mono text-[10px] font-bold leading-4 text-[#2b1d08]">${top}</span>
      </div>
      <div className="mt-2 px-1">
        <p className="truncate text-[11px] leading-4 text-amber-50/80">{isArabic ? `ادعُ ${per} أصدقاء للحصول على لفة مجانية.` : `Invite ${per} friends for a free spin.`}</p>
        <div className="mb-1.5 mt-3 flex items-center justify-between text-[10px] font-semibold text-amber-50/80">
          <span>{isArabic ? 'لفاتك' : 'Your spins'}: {wheel?.spins ?? 0}</span>
          <span dir="ltr" className="font-mono">{done} / {per}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full bg-[#ffd76a]" style={{ width: `${Math.max(2, (done / per) * 100)}%` }} /></div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        <span className="text-[10px] text-amber-50/65">{isArabic ? `اللفة المدفوعة: ${wheel?.stars ?? 5} نجوم` : `Paid spin: ${wheel?.stars ?? 5} Stars`}</span>
        <button type="button" disabled={blocked} onClick={onStart} className="flex min-h-9 items-center gap-2 rounded-lg bg-[#ffd76a] px-3 text-[11px] font-bold text-[#2b1d08] active:scale-[.98] disabled:opacity-50">
          <Zap size={14} />{isArabic ? 'ابدأ' : 'Start'}
        </button>
      </div>
    </section>
  );
}

export function LuckyWheelPage({ userId, isArabic, onReward, onClose }: {
  userId: number | null;
  isArabic: boolean;
  onReward: (amount: number, title: string, message: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const t = (ar: string, en: string) => (isArabic ? ar : en);
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const [rotation, setRotation] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [won, setWon] = useState<number | null>(null);
  const alive = useRef(true);
  const stopSpin = useRef<() => void>(() => undefined);
  const load = () => apiGet<Wheel>('wheel').then(setWheel).catch(() => setNote(t('تعذر تحميل العجلة. أغلق الصفحة وحاول مجددًا.', 'Could not load the wheel. Close and retry.')));

  useEffect(() => {
    alive.current = true;
    setBrowseTaskActive(true);
    setRewardAdBusy(true);
    void load();
    return () => { alive.current = false; stopSpin.current(); setBrowseTaskActive(false); setRewardAdBusy(false); };
  }, []);

  const animate = (prize: number) => {
    const index = Math.max(0, wheel!.prizes.findIndex((p) => p.amount === prize));
    const target = 360 - (index + 0.5) * (360 / wheel!.prizes.length);
    setRotation((r) => r + 360 * 6 + ((target - (r % 360) + 360) % 360));
    stopSpin.current = playSound('spin', true);
    window.setTimeout(() => {
      stopSpin.current();
      if (!alive.current) return;
      playSound('win');
      setBusy(false);
      setWon(prize);
      void onReward(prize, t('مبروك!', 'Congratulations!'), t(`أُضيفت ${prize}$ إلى رصيدك.`, `$${prize} was added to your balance.`));
      void load();
    }, SPIN_MS + 100);
  };

  const fail = (message: string) => { setNote(message); setBusy(false); };
  const start = () => { unlockSounds(); setBusy(true); setNote(''); setWon(null); };

  const spinFree = async () => {
    start();
    try {
      animate((await apiPost<{ prize: number }>('wheel/spin')).prize);
    } catch {
      fail(t('تعذر تنفيذ اللفة. حاول مجددًا.', 'Spin failed. Try again.'));
    }
  };

  // بعد الدفع ننتظر تأكيد الخادم (من ويبهوك Telegram) ثم تدور العجلة.
  const waitForPrize = async (spinId: string) => {
    for (let i = 0; i < 30 && alive.current; i += 1) {
      const spin = await apiGet<{ status: string; prize: number }>(`wheel/spin/${spinId}`).catch(() => null);
      if (spin?.status === 'done') return animate(spin.prize);
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    fail(t('تأخر تأكيد الدفع. ستُضاف جائزتك إلى رصيدك فور وصول التأكيد.', 'Confirmation is delayed. Your prize will be added once it arrives.'));
  };

  const spinStars = async () => {
    const app = window.Telegram?.WebApp;
    if (!app?.openInvoice) return setNote(t('افتح التطبيق داخل Telegram للدفع.', 'Open the app in Telegram to pay.'));
    start();
    try {
      const { spinId, invoiceUrl } = await apiPost<{ spinId: string; invoiceUrl: string }>('wheel/invoice');
      app.openInvoice(invoiceUrl, (status) => {
        if (status === 'paid') void waitForPrize(spinId);
        else fail(t('لم يكتمل الدفع.', 'Payment was not completed.'));
      });
    } catch {
      fail(t('تعذر إنشاء الفاتورة. حاول مجددًا.', 'Could not create the invoice.'));
    }
  };

  const invite = () => {
    const link = `https://t.me/youTubeVieewBot/ads?startapp=ref_${userId}`;
    const share = `https://t.me/share/url?url=${encodeURIComponent(link)}`;
    const app = window.Telegram?.WebApp as { openTelegramLink?: (url: string) => void } | undefined;
    if (app?.openTelegramLink) app.openTelegramLink(share); else window.open(share, '_blank', 'noopener');
  };

  const slice = 360 / (wheel?.prizes.length || 8);
  const Back = isArabic ? ArrowRight : ArrowLeft;
  const per = wheel?.invitesPerSpin || 2;
  const progress = wheel ? wheel.invited % per : 0;

  return (
    <div dir={isArabic ? 'rtl' : 'ltr'} className="fixed inset-0 z-[80] overflow-y-auto bg-[radial-gradient(circle_at_50%_28%,#1f3274,#11172c_65%)] text-white">
      <div className="mx-auto flex w-full max-w-[390px] flex-col items-center gap-4 px-4 pb-10 pt-5">
        <header className="flex w-full items-center gap-3">
          <button type="button" onClick={onClose} disabled={busy} aria-label={t('رجوع', 'Back')} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 disabled:opacity-40"><Back size={18} /></button>
          <h1 className="flex-1 text-lg font-bold">{t('عجلة الحظ', 'Lucky wheel')}</h1>
          <div className="flex items-center gap-1.5 rounded-xl border border-[#f6c453]/40 bg-[#f6c453]/10 px-3 py-2 text-xs font-bold text-[#f6c453]">
            <Ticket size={15} /> {t('لفاتك', 'Spins')}: {wheel?.spins ?? 0}
          </div>
        </header>

        <section className="w-full rounded-2xl border border-white/10 bg-white/[0.06] p-3">
          <div className="flex items-center gap-3">
            <p className="flex-1 text-xs leading-5 text-blue-100/85">{t(`قم بدعوة ${per} أصدقاء للحصول على لفة واحدة`, `Invite ${per} friends to get 1 spin`)}</p>
            <button type="button" onClick={invite} disabled={!userId} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-bold text-[#17213a]"><UserPlus size={14} />{t('دعوة', 'Invite')}</button>
          </div>
          <div className="mt-2 flex items-center gap-1.5" aria-label={`${progress} / ${per}`}>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full bg-[#f6c453]" style={{ width: `${(progress / per) * 100}%` }} /></span>
            <span dir="ltr" className="text-[10px] text-blue-100/70">{progress}/{per}</span>
          </div>
        </section>

        <div dir="ltr" className="relative my-2 w-full max-w-[320px]">
          <div aria-hidden className="absolute left-1/2 top-0 z-10 -ml-3.5 -mt-2 border-x-[14px] border-t-[28px] border-x-transparent border-t-white drop-shadow-lg" />
          <svg viewBox="0 0 300 300" className="w-full drop-shadow-[0_12px_30px_rgba(0,0,0,.5)]" role="img" aria-label={t('عجلة الجوائز', 'Prize wheel')}>
            <circle cx="150" cy="150" r="149" fill="#f6c453" />
            <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: '150px 150px', transition: `transform ${SPIN_MS}ms cubic-bezier(.15,.75,.1,1)` }}>
              {wheel?.prizes.map((p, i) => (
                <g key={i}>
                  <path d={`M150 150 L${at(i * slice, 136)} A136 136 0 0 1 ${at((i + 1) * slice, 136)}Z`} fill={COLORS[i]} stroke="#fff" strokeWidth="1.5" />
                  <text x="150" y="48" transform={`rotate(${(i + 0.5) * slice} 150 150)`} textAnchor="middle" fill="#fff" fontSize="18" fontWeight="800">${p.amount}</text>
                </g>
              ))}
            </g>
            {Array.from({ length: 14 }, (_, i) => { const [x, y] = at((i * 360) / 14, 142.5).split(' '); return <circle key={i} cx={x} cy={y} r="3.5" fill="#fff" />; })}
            <circle cx="150" cy="150" r="24" fill="#f6c453" stroke="#fff" strokeWidth="5" />
          </svg>
        </div>

        <p role="status" className="min-h-6 text-center text-sm font-bold text-[#f6c453]">
          {won !== null ? t(`🎉 مبروك! ربحت ${won}$`, `🎉 You won $${won}`) : note}
        </p>

        <div className="grid w-full grid-cols-2 gap-3">
          <button type="button" onClick={() => void spinFree()} disabled={busy || !wheel?.spins} className="h-13 min-h-12 rounded-xl bg-[#f6c453] text-base font-bold text-[#17213a] active:scale-[.98] disabled:opacity-45">{t('لف', 'Spin')}</button>
          <button type="button" onClick={() => void spinStars()} disabled={busy || !wheel} className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-sky-300/50 bg-[#2286d6] text-base font-bold active:scale-[.98] disabled:opacity-45">
            {t('لف بـ', 'Spin for')} {wheel?.stars ?? 5} <Star size={18} className="fill-[#ffd84d] text-[#ffd84d]" />
          </button>
        </div>
      </div>
    </div>
  );
}
