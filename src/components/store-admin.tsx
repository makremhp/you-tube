import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';

type Item = { id: string; name: string; price: number; active: boolean };
type Settings = { items: Item[]; maxPrice: number };
const message = (error: unknown) => (error instanceof Error ? error.message : 'تعذر الاتصال بالخادم');

export function StoreSettingsPanel({ announce }: { announce: (text: string) => void }) {
  const [value, setValue] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiGet<Settings>('admin/settings/store').then(setValue).catch((error) => announce(message(error))); }, []);
  if (!value) return <p className="mt-4 rounded-2xl bg-white p-4 text-sm font-bold text-slate-600">جارٍ تحميل المتجر… إن لم يظهر، تأكد من رفع ملفات server.</p>;
  const change = (id: string, patch: Partial<Item>) =>
    setValue({ ...value, items: value.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  const save = async () => {
    setSaving(true);
    try {
      setValue(await apiPatch<Settings>('admin/settings/store', { items: value.items }));
      announce('تم حفظ إعدادات المتجر');
    } catch (error) {
      announce(message(error));
    }
    setSaving(false);
  };
  return (
    <section className="mt-4 rounded-2xl border border-amber-200 bg-white p-4 sm:p-5">
      <h2 className="mb-3 font-extrabold">متجر الإطارات</h2>
      <div className="space-y-2">
        {value.items.map((item) => (
          <div key={item.id} className="flex items-center gap-3 text-sm text-slate-700">
            <span className="flex-1 font-bold">{item.name}</span>
            <select aria-label={`سعر ${item.name}`} value={item.price} onChange={(e) => change(item.id, { price: Number(e.target.value) })} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              {Array.from({ length: value.maxPrice }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} نجمة</option>)}
            </select>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={item.active} onChange={(e) => change(item.id, { active: e.target.checked })} />معروض</label>
          </div>
        ))}
      </div>
      <button type="button" disabled={saving} onClick={save} className="mt-3 min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50">حفظ المتجر</button>
    </section>
  );
}
