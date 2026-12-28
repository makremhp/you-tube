import { useEffect, useState } from 'react';
import { SiteImage } from '@/lib/siteImages';
import { apiGet, apiPost } from '@/lib/api';
import { useLanguage } from '@/i18n';
import { frameUrl, setEquippedFrame } from '@/lib/avatarFrame';
import type { TelegramUser } from '@/legacy/shared';

type Item = { id: string; name: string; nameEn: string; price?: number; owned: boolean; v: string | null; exclusive?: boolean; photo?: string | null };
type Store = { items: Item[]; equipped: string | null; equippedVersion: string | null };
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
  const [store, setStore] = useState<Store | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    const data = await apiGet<Store>('store');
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
            if (data?.items.find((entry) => entry.id === item.id)?.owned) break;
          }
        }
        setBusy(false);
      });
    } catch {
      onNotify(ar ? 'تعذر إنشاء الفاتورة. حاول مرة أخرى.' : 'Could not create the invoice. Try again.');
      setBusy(false);
    }
  };

  const equip = async (id: string | null) => {
    setBusy(true);
    try {
      await apiPost('store/equip', { itemId: id });
      await load();
    } catch {
      onNotify(ar ? 'تعذر تغيير الإطار.' : 'Could not change the frame.');
    }
    setBusy(false);
  };

  if (failed) return <p className="p-6 text-center text-sm">{ar ? 'تعذر تحميل المتجر.' : 'Could not load the store.'}</p>;
  if (!store) return <p className="p-6 text-center text-sm">…</p>;
  const shown = selected ?? store.equipped;
  const shownItem = store.items.find((item) => item.id === shown);
  const shownUrl = shownItem ? frameUrl(shownItem.id, shownItem.v) : null;

  return (
    <section dir={ar ? 'rtl' : 'ltr'} className="mx-auto mb-28 max-w-md rounded-3xl bg-[#07070a] p-3 text-[#f4efe2] lg:mb-6">
      <div className="rounded-2xl border border-[#e9c36a33] bg-white/5 p-3 text-center">
        <div className="mx-auto w-44"><Preview photo={telegramUser?.photo_url} frame={shownUrl} /></div>
        <b>{telegramUser?.first_name}</b>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {store.items.map((item) => (
          <div key={item.id} className={`rounded-2xl border bg-white/5 p-2 text-center ${shown === item.id ? 'border-[#f6d77a]' : 'border-[#e9c36a33]'}`}>
            <button type="button" className="w-full" onClick={() => setSelected(item.id)}>
              <Preview photo={(item.exclusive && item.photo) || telegramUser?.photo_url} frame={frameUrl(item.id, item.v)} />
              <b className="text-sm">{ar ? item.name : item.nameEn}</b>
            </button>
            {item.owned ? (
              <button type="button" disabled={busy} onClick={() => equip(store.equipped === item.id ? null : item.id)} className="mt-1 w-full rounded-xl border border-[#e9c36a66] py-2 text-sm font-bold">
                {store.equipped === item.id ? (ar ? 'إزالة' : 'Remove') : (ar ? 'استخدم' : 'Use')}
              </button>
            ) : item.exclusive ? (
              <p className="mt-1 py-2 text-sm font-bold text-[#f6d77a]">{ar ? 'حصري للأدمن' : 'Admin only'}</p>
            ) : (
              <button type="button" disabled={busy} onClick={() => buy(item)} className={`mt-1 flex w-full items-center justify-center gap-1 rounded-xl py-2 text-sm font-extrabold disabled:opacity-50 ${gold}`}>
                {ar ? 'شراء' : 'Buy'} {item.price} <SiteImage slot="stars" alt="Stars" className="h-5 w-5 object-contain" />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
