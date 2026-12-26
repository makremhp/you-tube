import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Star, Ticket, UserPlus } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { setRewardAdBusy } from '@/components/social-ad-rotator';
import { setBrowseTaskActive } from '@/components/page-banner-ad';

type Wheel = { prizes: { amount: number; weight: number }[]; stars: number; spins: number; invited: number; invitesPerSpin: number };
const COLORS = ['#2457d6', '#0f9f8f', '#7c4ddb', '#d9467a', '#e8771e', '#1b86c9', '#c99312'];
const SPIN_MS = 4000;

// نقطة على الدائرة؛ الزاوية بالدرجات من الأعلى مع عقارب الساعة.
const at = (deg: number, r: number) => `${150 + r * Math.sin((deg * Math.PI) / 180)} ${150 - r * Math.cos((deg * Math.PI) / 180)}`;

export function LuckyWheelCard({ isArabic, blocked, onStart }: { isArabic: boolean; blocked: boolean; onStart: () => void }) {
  return (
    <section data-testid="card-lucky-wheel" className="flex items-center gap-3 rounded-2xl border border-[#f6c453]/40 bg-[linear-gradient(135deg,#0d5c55,#12303f_60%,#141a30)] p-4 text-white shadow-xl">
      <div aria-hidden className="h-12 w-12 shrink-0 rounded-full border-[3px] border-[#f6c453]" style={{ background: `conic-gradient(${COLORS.map((c, i) => `${c} ${(i * 100) / 7}% ${((i + 1) * 100) / 7}%`).join(',')})` }} />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold">{isArabic ? 'عجلة الحظ' : 'Lucky wheel'}</h2>
        <p className="mt-1 text-[11px] text-emerald-100/75">{isArabic ? 'جوائز من 0.01$ حتى 0.2$' : 'Prizes from $0.01 to $0.2'}</p>
      </div>
      <button type="button" disabled={blocked} onClick={onStart} className="min-h-10 rounded-lg bg-[#f6c453] px-5 text-xs font-bold text-[#17213a] active:scale-[.98] disabled:opacity-50">
        {isArabic ? 'ابدأ' : 'Start'}
      </button>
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
  const load = () => apiGet<Wheel>('wheel').then(setWheel).catch(() => setNote(t('تعذر تحميل العجلة. أغلق الصفحة وحاول مجددًا.', 'Could not load the wheel. Close and retry.')));

  useEffect(() => {
    alive.current = true;
    setBrowseTaskActive(true);
    setRewardAdBusy(true);
    void load();
    return () => { alive.current = false; setBrowseTaskActive(false); setRewardAdBusy(false); };
  }, []);

  const animate = (prize: number) => {
    const index = wheel!.prizes.findIndex((p) => p.amount === prize);
    const target = 360 - (index + 0.5) * (360 / wheel!.prizes.length);
    setRotation((r) => r + 360 * 6 + ((target - (r % 360) + 360) % 360));
    window.setTimeout(() => {
      setBusy(false);
      setWon(prize);
      void onReward(prize, t('مبروك!', 'Congratulations!'), t(`أُضيفت ${prize}$ إلى رصيدك.`, `$${prize} was added to your balance.`));
      void load();
    }, SPIN_MS + 100);
  };

  const fail = (message: string) => { setNote(message); setBusy(false); };
  const start = () => { setBusy(true); setNote(''); setWon(null); };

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

  const slice = 360 / (wheel?.prizes.length || 7);
  const Back = isArabic ? ArrowRight : ArrowLeft;
  const progress = wheel ? wheel.invited % wheel.invitesPerSpin : 0;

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
            <p className="flex-1 text-xs leading-5 text-blue-100/85">{t('قم بدعوة صديقين للحصول على لفة واحدة', 'Invite 2 friends to get 1 spin')}</p>
            <button type="button" onClick={invite} disabled={!userId} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-bold text-[#17213a]"><UserPlus size={14} />{t('دعوة', 'Invite')}</button>
          </div>
          <div className="mt-2 flex items-center gap-1.5" aria-label={`${progress} / 2`}>
            {[0, 1].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < progress ? 'bg-[#f6c453]' : 'bg-white/15'}`} />)}
            <span dir="ltr" className="text-[10px] text-blue-100/70">{progress}/2</span>
          </div>
        </section>

        <div dir="ltr" className="relative my-2 w-full max-w-[320px]">
          <div aria-hidden className="absolute left-1/2 top-0 z-10 -ml-3.5 -mt-2 border-x-[14px] border-t-[28px] border-x-transparent border-t-white drop-shadow-lg" />
          <svg viewBox="0 0 300 300" className="w-full drop-shadow-[0_12px_30px_rgba(0,0,0,.5)]" role="img" aria-label={t('عجلة الجوائز', 'Prize wheel')}>
            <circle cx="150" cy="150" r="149" fill="#f6c453" />
            <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: '150px 150px', transition: `transform ${SPIN_MS}ms cubic-bezier(.15,.75,.1,1)` }}>
              {wheel?.prizes.map((p, i) => (
                <g key={p.amount}>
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
            {t('لف بـ', 'Spin for')} {wheel?.stars ?? 5}<Star size={18} className="fill-[#ffd84d] text-[#ffd84d]" />
          </button>
        </div>

        {wheel && (
          <section className="w-full text-center">
            <h2 className="mb-2 text-xs text-blue-100/70">{t('فرص الفوز بكل جائزة', 'Chance of each prize')}</h2>
            <ul dir="ltr" className="grid grid-cols-4 gap-1.5 text-[11px]">
              {wheel.prizes.map((p) => <li key={p.amount} className="rounded-lg bg-white/[0.06] py-1.5"><b className="block">${p.amount}</b><span className="text-blue-100/60">{p.weight}%</span></li>)}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
