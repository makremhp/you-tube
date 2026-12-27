import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';
import { frameUrl } from '@/lib/avatarFrame';

type Item = { id: string; name: string; price: number; active: boolean; v: string | null };
type Settings = { items: Item[]; adminFrame: { v: string | null }; maxPrice: number };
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
      announce('تم حفظ الأسعار');
    } catch (error) {
      announce(message(error));
    }
    setSaving(false);
  };
  const setImage = async (id: string, image: string | null) => {
    try {
      const next = await apiPatch<Settings>('admin/settings/frame-image', { id, image });
      // تبقى الأسعار غير المحفوظة كما كتبتها.
      setValue({ ...next, items: next.items.map((item) => {
        const draft = value.items.find((entry) => entry.id === item.id);
        return draft ? { ...item, price: draft.price, active: draft.active } : item;
      }) });
      announce('تم تحديث صورة الإطار');
    } catch (error) {
      announce(message(error));
    }
  };
  const upload = (id: string, file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { announce('حجم الصورة أكبر من 2MB'); return; }
    const reader = new FileReader();
    reader.onload = () => void setImage(id, String(reader.result));
    reader.readAsDataURL(file);
  };
  const imageCell = (id: string, v: string | null) => (
    <div className="flex items-center gap-2">
      <img src={frameUrl(id, v)} alt="" className="h-14 w-14 rounded-xl bg-slate-900" />
      <label className="cursor-pointer text-xs font-bold text-[#1557ee]">تبديل
        <input type="file" accept="image/png,image/webp" className="hidden" onChange={(e) => { upload(id, e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {v && <button type="button" className="text-xs text-rose-600" onClick={() => void setImage(id, null)}>الأصلية</button>}
    </div>
  );
  return (
    <section className="mt-4 overflow-x-auto rounded-2xl border border-amber-200 bg-white p-4 text-slate-700 sm:p-5">
      <h2 className="mb-1 font-extrabold">متجر الإطارات</h2>
      <p className="mb-3 text-xs text-slate-500">الصورة البديلة: PNG أو WEBP مربعة بخلفية شفافة، ووسطها فارغ، حتى 2MB.</p>
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-slate-500"><th className="text-start">الإطار</th><th>السعر ⭐</th><th>معروض</th></tr></thead>
        <tbody>
          <tr className="border-t border-slate-100">
            <td className="py-2"><b>إطار الأدمن</b>{imageCell('admin', value.adminFrame.v)}</td>
            <td className="text-center text-xs" colSpan={2}>لا يُباع</td>
          </tr>
          {value.items.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td className="py-2"><b>{item.name}</b>{imageCell(item.id, item.v)}</td>
              <td className="text-center"><input type="number" inputMode="numeric" min={1} max={value.maxPrice} aria-label={`سعر ${item.name}`} value={item.price || ''} onChange={(e) => change(item.id, { price: Number(e.target.value) })} className="w-20 rounded-xl border border-slate-200 bg-white px-2 py-2 text-center" /></td>
              <td className="text-center"><input type="checkbox" aria-label={`عرض ${item.name}`} checked={item.active} onChange={(e) => change(item.id, { active: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" disabled={saving} onClick={() => void save()} className="mt-3 min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50">حفظ الأسعار</button>
    </section>
  );
}
