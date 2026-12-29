import { useEffect, useState } from 'react';
import { SiteImage } from '@/lib/siteImages';
import { apiGet, apiPost } from '@/lib/api';
import { useLanguage } from '@/i18n';
import { frameUrl, setEquippedFrame } from '@/lib/avatarFrame';
import { StoreSkeleton } from '@/components/skeleton';
import { BubbleFrame } from '@/components/bubble-frame';
import type { TelegramUser } from '@/legacy/shared';

type Item = { id: string; name: string; nameEn: string; price?: number; owned: boolean; v: string | null; exclusive?: boolean; photo?: string | null; trial?: boolean };
type Store = { items: Item[]; equipped: string | null; equippedVersion: string | null; bubbles?: Item[]; equippedBubble?: string | null; free?: { active: boolean; until: string | null } };
// آخر رد يبقى في الذاكرة ليظهر المتجر فورًا عند العودة إليه، ثم يُحدَّث.
let cached: Store | null = null;
const gold = 'bg-gradient-to-br from-[#f6d77a] to-[#a8741f] text-[#1a1204]';

function Preview({ photo, frame }: { photo?: string; frame: string | null }) {
  return (
    <div className="relative mx-auto aspect-square w-full">
      <div className="absolute inset-[15%] overflow-hidden rounded-full bg-[#1b1b24]">
        {photo && <img src={photo} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
      </div>
      {frame && <img src={frame} alt="" className="absolute inset-0 h-full w-full" />}
    </div>
  );
}

export function StorePage({ telegramUser, onNotify }: { telegramUser: TelegramUser | null; onNotify: (text: string) => void }) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [store, setStore] = useState<Store | null>(cached);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'avatar' | 'bubble'>('avatar');

  const load = async () => {
    const data = await apiGet<Store>('store');
    cached = data;
    setStore(data);
    setEquippedFrame(data.equipped && frameUrl(data.equipped, data.equippedVersion));
    return data;
  };
  useEffect(() => { load().catch(() => setFailed(true)); }, []);

  const buy = async (item: Item) => {
    setBusy(true);
    setSelected(item.id);
    try {
      const { invoiceUrl } = await apiPost<{ invoiceUrl: string }>('store/invoice', { itemId: item.id });
      const webApp = window.Telegram?.WebApp as unknown as { openInvoice?: (url: string, done: (status: string) => void) => void } | undefined;
      if (!webApp?.openInvoice) throw new Error('unsupported');
      webApp.openInvoice(invoiceUrl, async (status) => {
        if (status === 'paid') {
          // الويبهوك قد يتأخر لحظات بعد نجاح الدفع.
          for (let i = 0; i < 5; i += 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 1500));
            const data = await load().catch(() => null);
            if (data && [...data.items, ...(data.bubbles ?? [])].some((entry) => entry.id === item.id && entry.owned)) break;
          }
        }
        setBusy(false);
      });
    } catch {
      onNotify(ar ? 'تعذر إنشاء الفاتورة. حاول مرة أخرى.' : 'Could not create the invoice. Try again.');
      setBusy(false);
    }
  };

  const equip = async (id: string | null, type: 'avatar' | 'bubble') => {
    setBusy(true);
    try {
      await apiPost('store/equip', { itemId: id, type });
      await load();
    } catch {
      onNotify(ar ? 'تعذر تغيير الإطار.' : 'Could not change the frame.');
    }
    setBusy(false);
  };

  if (failed && !store) return <p className="p-6 text-center text-sm">{ar ? 'تعذر تحميل المتجر.' : 'Could not load the store.'}</p>;
  if (!store) return <StoreSkeleton />;
  const bubbles = store.bubbles ?? [];
  const isBubble = tab === 'bubble';
  const equippedId = isBubble ? store.equippedBubble ?? null : store.equipped;
  const picked = selected && (isBubble ? bubbles : store.items).some((item) => item.id === selected) ? selected : null;
  const shown = picked ?? equippedId;
  const sample = ar ? 'مساء الخير يا جماعة' : 'Good evening all';
  const useButton = (item: Item) => (
    <button type="button" disabled={busy} onClick={() => equip(equippedId === item.id ? null : item.id, tab)} className={`mt-1 rounded-xl border border-[#e9c36a66] text-sm font-bold ${isBubble ? 'px-5 py-1.5' : 'w-full py-2'}`}>
      {equippedId === item.id ? (ar ? 'إزالة' : 'Remove') : item.trial ? (ar ? 'جرّب مجاناً' : 'Try free') : (ar ? 'استخدم' : 'Use')}
    </button>
  );
  const actions = (item: Item) => (item.owned ? useButton(item) : item.exclusive ? (
    <p className="mt-1 py-2 text-sm font-bold text-[#f6d77a]">{ar ? 'حصري للأدمن' : 'Admin only'}</p>
  ) : (
    <>
      {item.trial && useButton(item)}
      <button type="button" disabled={busy} onClick={() => buy(item)} className={`mt-1 flex items-center justify-center gap-1 rounded-xl text-sm font-extrabold disabled:opacity-50 ${isBubble ? 'px-5 py-1.5' : 'w-full py-2'} ${gold}`}>
        {ar ? 'شراء' : 'Buy'} {item.price} <SiteImage slot="stars" alt="Stars" className="h-5 w-5 object-contain" />
      </button>
    </>
  ));
  const card = (item: Item) => `rounded-2xl border bg-white/5 p-2 text-center ${shown === item.id ? 'border-[#f6d77a]' : 'border-[#e9c36a33]'}`;
  const shownItem = store.items.find((item) => item.id === shown);
  const shownUrl = shownItem ? frameUrl(shownItem.id, shownItem.v) : null;

  return (
    <section dir={ar ? 'rtl' : 'ltr'} className="mx-auto mb-28 max-w-md rounded-3xl bg-[#07070a] p-3 text-[#f4efe2] lg:mb-6">
      {store.free?.active && (
        <p className="mb-3 rounded-2xl border border-[#3ee6a0] p-2 text-center text-sm font-bold text-[#3ee6a0]">
          {ar ? 'كل الإطارات مجانية للتجربة' : 'All frames are free to try'}
          {store.free.until && <span className="block text-xs font-normal">{ar ? 'حتى ' : 'Until '}{new Date(store.free.until).toLocaleString(ar ? 'ar' : 'en')}</span>}
        </p>
      )}
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-[#e9c36a33] bg-white/5 p-1">
        {(['avatar', 'bubble'] as const).map((key) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`rounded-xl py-2 text-sm font-extrabold ${tab === key ? gold : ''}`}>
            {key === 'avatar' ? (ar ? 'إطارات الصورة' : 'Photo frames') : (ar ? 'إطارات الرسائل' : 'Message frames')}
          </button>
        ))}
      </div>
      <div className="rounded-2xl border border-[#e9c36a33] bg-white/5 p-3 text-center">
        {isBubble ? (
          <div data-no-translate className="flex min-h-20 items-center justify-center">
            {shown ? <BubbleFrame key={shown} id={shown}><p dir="auto" className="text-sm">{sample}</p></BubbleFrame>
              : <p className="rounded-2xl border border-white/10 bg-[#17161f] px-3 py-1.5 text-sm">{sample}</p>}
          </div>
        ) : (
          <>
            <div className="mx-auto w-44"><Preview photo={telegramUser?.photo_url} frame={shownUrl} /></div>
            <b>{telegramUser?.first_name}</b>
          </>
        )}
      </div>
      {isBubble ? (
        <div className="mt-3 space-y-2">
          {bubbles.map((item) => (
            <div key={item.id} className={card(item)}>
              <button type="button" className="flex w-full flex-col items-center gap-1" onClick={() => setSelected(item.id)}>
                <BubbleFrame id={item.id}><p className="text-sm">{ar ? item.name : item.nameEn}</p></BubbleFrame>
              </button>
              <div className="flex flex-wrap justify-center gap-2">{actions(item)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {store.items.map((item) => (
            <div key={item.id} className={card(item)}>
              <button type="button" className="w-full" onClick={() => setSelected(item.id)}>
                <Preview photo={(item.exclusive && item.photo) || telegramUser?.photo_url} frame={frameUrl(item.id, item.v)} />
                <b className="text-sm">{ar ? item.name : item.nameEn}</b>
              </button>
              {actions(item)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
