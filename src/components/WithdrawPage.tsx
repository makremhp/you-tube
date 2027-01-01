import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/i18n';
import { PaperTag, PaperTags } from '@/components/paper';
import { PageBannerAd } from '@/components/page-banner-ad';
import { ApiError, apiGet } from '@/lib/api';
import {
  formatHistoryDate, formatUsd,
  WalletArtwork,
  type TelegramUser, type WithdrawMethod, type WithdrawRecord,
} from '@/legacy/shared';

export function WithdrawPage({
  viewerBalance,
  telegramUser,
  onWithdraw,
  records,
}: {
  records: WithdrawRecord[];
  viewerBalance: number;
  telegramUser: TelegramUser | null;
  onWithdraw: (record: WithdrawRecord) => Promise<void>;
}) {
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<WithdrawMethod>('binance');
  const [destination, setDestination] = useState('');
  const [message, setMessage] = useState('');
  const [minimums, setMinimums] = useState({ binanceWithdrawMin: 1, web3WithdrawMin: 1 });
  const [minimumLoaded, setMinimumLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [messageIsError, setMessageIsError] = useState(false);
  const minimumLoadFailedRef = useRef(false);
  useEffect(() => {
    let active = true;
    const loadMinimums = () => {
      apiGet<{ binanceWithdrawMin: number; web3WithdrawMin: number }>('withdrawal/settings')
      .then((settings) => {
        if (active) {
          setMinimums({
            binanceWithdrawMin: Number(settings.binanceWithdrawMin) || 1,
            web3WithdrawMin: Number(settings.web3WithdrawMin) || 1,
          });
          setMinimumLoaded(true);
          if (minimumLoadFailedRef.current) {
            minimumLoadFailedRef.current = false;
            setMessage('');
            setMessageIsError(false);
          }
        }
      })
      .catch(() => {
        if (active) {
          minimumLoadFailedRef.current = true;
          setMessage(language === 'ar' ? 'تعذر تحميل الحد الأدنى للسحب من الخادم. أعد المحاولة لاحقًا.' : 'Could not load the withdrawal minimum from the server. Please retry.');
          setMessageIsError(true);
        }
      });
    };
    const timer = window.setInterval(loadMinimums, 5000);
    window.addEventListener('focus', loadMinimums);
    loadMinimums();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', loadMinimums);
    };
  }, [language]);
  const numericAmount = Number(amount);
  const minimum = method === 'binance' ? minimums.binanceWithdrawMin : minimums.web3WithdrawMin;
  const validAddress = /^0x[a-fA-F0-9]{40}$/.test(destination.trim());
  const validBinanceId = /^\d{3,20}$/.test(destination.trim());
  const validDestination = method === 'binance' ? validBinanceId : validAddress;
  const valid = minimumLoaded && Number.isFinite(numericAmount) && numericAmount >= minimum && numericAmount <= viewerBalance && validDestination;

  const submit = async () => {
    if (!valid) return;
    setSubmitting(true);
    setMessage('');
    setMessageIsError(false);
    try {
      await onWithdraw({
        id: `WDR-${Date.now()}`,
        amount: numericAmount,
        method,
        destination: destination.trim(),
        memoTag: '',
        createdAt: formatHistoryDate(new Date(), language),
        status: 'قيد المعالجة',
      });
      setMessage(language === 'ar'
        ? `تم إرسال طلب السحب بقيمة ${numericAmount.toFixed(4)} USDT.`
        : `Withdrawal request for ${numericAmount.toFixed(4)} USDT submitted.`);
      setAmount('');
      setDestination('');
    } catch (error) {
      if (error instanceof ApiError && error.message.startsWith('Minimum withdrawal is')) {
        setMessage(language === 'ar'
          ? `الحد الأدنى للسحب بهذه الطريقة هو ${minimum} USDT.`
          : `The minimum withdrawal for this method is ${minimum} USDT.`);
      } else {
        setMessage(error instanceof Error
          ? error.message
          : (language === 'ar' ? 'تعذر إرسال طلب السحب. تحقق من البيانات وحاول مجددًا.' : 'Could not submit the withdrawal. Check the details and try again.'));
      }
      setMessageIsError(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main dir={dir} className="mx-auto flex w-full max-w-[430px] flex-col gap-[14px] bg-white px-4 pb-32 pt-[18px] leading-[1.2] text-[#1C2650] [font-family:Tajawal,sans-serif]">
      <div className="flex items-center justify-between">
        <h1 className="text-[26px] font-extrabold [font-family:Tajawal,sans-serif]">{ar ? 'سحب الأرباح' : 'Withdraw'}</h1>
        <img src={`${import.meta.env.BASE_URL}vidreward-mark.webp`} alt="" className="h-12 w-12 object-contain" />
      </div>
      <PageBannerAd position="top" />

      <div className="relative flex h-[190px] flex-col items-center justify-center text-white">
        {['inset-0 bg-[#DCE6FF]', 'inset-x-4 inset-y-3 bg-[#9DB6FF]', 'inset-x-8 inset-y-6 bg-[#4C6FE8]'].map((layer) => (
          <div key={layer} aria-hidden="true" className={`absolute rounded-[48%_52%_50%_50%/55%_50%_50%_45%] shadow-[0_6px_10px_rgba(28,38,80,.22)] ${layer}`} />
        ))}
        <div className="relative flex flex-col items-center">
          <WalletArtwork method="balance" size="sm" className="h-[52px] w-[52px]" />
          <span className="text-[13px]">{ar ? 'المتاح للسحب' : 'Available'}</span>
          <b dir="ltr" className="text-[40px] font-extrabold">{formatUsd(viewerBalance)}</b>
        </div>
      </div>

      <PaperTags>
        <PaperTag color="bg-[#FFE3A3]" tilt="-rotate-3" label={ar ? 'أقل سحب' : 'Minimum'} value={minimumLoaded ? `$${minimum}` : '…'} />
        <PaperTag color="bg-[#CDEBD9]" tilt="rotate-1" label={ar ? 'قيد المعالجة' : 'Pending'} value={formatUsd(records.filter((record) => record.status === 'قيد المعالجة').reduce((sum, record) => sum + record.amount, 0))} />
        <PaperTag color="bg-[#FFD2C7]" tilt="rotate-3" label={ar ? 'طلباتك' : 'Requests'} value={String(records.length)} />
      </PaperTags>

      <div className="grid grid-cols-2 gap-3">
        {(['binance', 'web3'] as WithdrawMethod[]).map((value) => (
          <div key={value} className={`drop-shadow-[0_6px_6px_rgba(28,38,80,.22)] ${value === 'binance' ? '-rotate-2' : 'rotate-2'}`}>
            <button type="button" data-testid={`button-withdraw-method-${value}`} data-selected={method === value} onClick={() => setMethod(value)} className={`flex w-full flex-col items-center py-3 [clip-path:polygon(22px_0,100%_0,100%_100%,0_100%,0_22px)] ${value === 'binance' ? 'bg-[#FFF0C2]' : 'bg-[#E7DEFF]'}`}>
              <WalletArtwork method={value} size="sm" className="h-[62px] w-[62px]" />
              <span className="text-[15px]">{value === 'binance' ? 'Binance' : 'USDT'}</span>
              <span className={`text-[11px] ${method === value ? 'font-extrabold text-[#0F6B4C]' : ''}`}>{method === value ? (ar ? '✓ مختار' : '✓ Selected') : value === 'binance' ? 'Binance ID' : 'Polygon'}</span>
            </button>
          </div>
        ))}
      </div>

      <div className="drop-shadow-[0_6px_6px_rgba(28,38,80,.22)]">
        <div className="flex flex-col gap-2 bg-[#DCE6FF] px-4 py-3 [clip-path:polygon(24px_0,100%_0,100%_100%,0_100%,0_24px)]">
          <label className="text-[13px]">{method === 'binance' ? (ar ? 'معرّف Binance الرقمي' : 'Binance ID') : (ar ? 'عنوان محفظة USDT (Polygon)' : 'USDT address (Polygon)')}
            <input value={destination} onChange={(event) => setDestination(method === 'binance' ? event.target.value.replace(/\D/g, '') : event.target.value)} inputMode={method === 'binance' ? 'numeric' : 'text'} dir="ltr" placeholder={method === 'binance' ? '782946315' : '0x...'} data-testid={method === 'binance' ? 'input-withdraw-binance-id' : 'input-withdraw-address'} className="mt-1 w-full rounded-md bg-white px-3 py-2.5 text-[16px] shadow-[inset_0_2px_5px_rgba(28,38,80,.18)] outline-none focus:ring-2 focus:ring-[#4C6FE8]" />
          </label>
          {destination && !validDestination && <span className="text-[11px] text-rose-600">{method === 'binance' ? (ar ? 'أدخل Binance ID رقميًا فقط (3 إلى 20 رقمًا).' : 'Digits only (3 to 20).') : (ar ? 'أدخل عنوان Polygon صحيحاً مكوناً من 42 رمزاً.' : 'Enter a valid 42-character Polygon address.')}</span>}
          <label className="text-[13px]">{ar ? 'المبلغ (USDT)' : 'Amount (USDT)'}
            <input value={amount} onChange={(event) => setAmount(event.target.value)} type="number" min={minimum} max={viewerBalance} step="0.0001" dir="ltr" placeholder="0.00" data-testid="input-withdraw-amount" className="mt-1 w-full rounded-md bg-white px-3 py-2.5 text-[16px] shadow-[inset_0_2px_5px_rgba(28,38,80,.18)] outline-none focus:ring-2 focus:ring-[#4C6FE8]" />
          </label>
          <p className="text-[11px] text-[#5B6280]">{ar ? 'راجع البيانات قبل الإرسال. يُخصم الرصيد عند إرسال الطلب للمراجعة.' : 'Check your details. The balance is deducted when you submit.'}</p>
        </div>
      </div>

      <button type="button" data-testid="button-submit-withdraw" onClick={() => void submit()} disabled={!valid || submitting} className="min-h-[52px] bg-[#FFC94A] text-[17px] font-extrabold [clip-path:polygon(16px_0,100%_0,calc(100%_-_16px)_100%,0_100%)] disabled:opacity-50">
        {submitting ? (ar ? 'جارٍ الإرسال…' : 'Submitting…') : ar ? 'إرسال طلب السحب' : 'Submit request'}
      </button>
      {message && <div role={messageIsError ? 'alert' : 'status'} className={`rounded-xl p-3 text-center text-[13px] font-bold ${messageIsError ? 'bg-rose-50 text-rose-700' : 'bg-[#D8F0E3] text-[#0F6B4C]'}`}>{message}</div>}
      <PageBannerAd position="bottom" />
    </main>
  );
}
