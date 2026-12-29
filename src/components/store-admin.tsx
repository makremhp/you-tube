import { useEffect, useState } from 'react';
import { apiGet, apiPatch, apiPost } from '@/lib/api';
import { SiteImage } from '@/lib/siteImages';
import { frameUrl } from '@/lib/avatarFrame';
import { compressImage } from '@/lib/images';
import { bubbleUrl } from '@/components/bubble-frame';

type Item = { id: string; name: string; price: number; active: boolean; v: string | null; custom?: boolean; type?: 'avatar' | 'bubble' };
type Free = { active: boolean; until: string | null };
type Settings = { free?: Free; items: Item[]; adminFrame: { v: string | null }; maxPrice: number };
const message = (error: unknown) => (error instanceof Error ? error.message : 'تعذر الاتصال بالخادم');

export function StoreSettingsPanel({ announce }: { announce: (text: string) => void }) {
  const [value, setValue] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ name: '', price: '', image: '' });
  const [hours, setHours] = useState('');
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
  // تبقى الأسعار غير المحفوظة كما كتبتها بعد إضافة إطار.
  const add = async () => {
    setSaving(true);
    try {
      const next = await apiPost<Settings>('admin/settings/frame', { name: draft.name, price: Number(draft.price), image: draft.image });
      setValue({ ...next, items: next.items.map((item) => {
        const old = value.items.find((entry) => entry.id === item.id);
        return old ? { ...item, price: old.price, active: old.active } : item;
      }) });
      setDraft({ name: '', price: '', image: '' });
      announce('تمت إضافة الإطار إلى المتجر');
    } catch (error) {
      announce(message(error));
    }
    setSaving(false);
  };
  const setFree = async (duration: number | null) => {
    setSaving(true);
    try {
      const free = await apiPatch<Free>('admin/settings/store-free', { hours: duration });
      setValue((current) => current && { ...current, free });
      announce(free.active ? 'المتجر مجاني الآن' : 'تم إيقاف المتجر المجاني');
    } catch (error) {
      announce(message(error));
    }
    setSaving(false);
  };
  const free = value.free?.active ? value.free : null;
  const freeButton = 'min-h-11 rounded-xl border border-emerald-600 px-3 text-xs font-bold text-emerald-700 disabled:opacity-50';
  const upload = (file: File | undefined, done: (image: string) => void) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { announce('حجم الصورة أكبر من 10MB'); return; }
    void compressImage(file).then(done).catch(() => announce('تعذر قراءة الصورة'));
  };
  // يضغط الصور المرفوعة سابقًا واحدة واحدة، ولا يستبدل إلا ما يصغر بوضوح.
  const compressAll = async () => {
    setSaving(true);
    const frames = [
      ...value.items.filter((item) => item.type !== 'bubble').map((item) => ({ id: item.id, v: item.v })),
      { id: 'admin', v: value.adminFrame?.v ?? null },
    ].filter((frame) => frame.v);
    let done = 0;
    let failed = 0;
    for (const frame of frames) {
      try {
        const response = await fetch(frameUrl(frame.id, frame.v));
        if (!response.ok) throw new Error(String(response.status));
        const blob = await response.blob();
        const image = await compressImage(blob);
        // طول base64 يساوي تقريبًا 4/3 حجم الملف.
        if (image.length * 0.75 > blob.size * 0.9) continue;
        await apiPatch('admin/settings/frame-image', { id: frame.id, image });
        done += 1;
      } catch {
        failed += 1;
      }
    }
    try {
      const next = await apiGet<Settings>('admin/settings/store');
      // تبقى الأسعار غير المحفوظة كما كتبتها.
      setValue({ ...next, items: next.items.map((item) => {
        const old = value.items.find((entry) => entry.id === item.id);
        return old ? { ...item, price: old.price, active: old.active } : item;
      }) });
    } catch { /* يظهر الجديد عند إعادة فتح الصفحة */ }
    announce(failed ? `ضُغطت ${done} صورة وفشلت ${failed}` : `ضُغطت ${done} صورة`);
    setSaving(false);
  };
  const imageCell = (id: string, v: string | null, custom = false) => (
    <div className="flex items-center gap-2">
      <img src={frameUrl(id, v)} alt="" className="h-14 w-14 rounded-xl bg-slate-900" />
      <label className="cursor-pointer text-xs font-bold text-[#1557ee]">تبديل
        <input type="file" accept="image/png,image/webp" className="hidden" onChange={(e) => { upload(e.target.files?.[0], (image) => void setImage(id, image)); e.target.value = ''; }} />
      </label>
      {v && !custom && <button type="button" className="text-xs text-rose-600" onClick={() => void setImage(id, null)}>الأصلية</button>}
    </div>
  );
  return (
    <section className="mt-4 overflow-x-auto rounded-2xl border border-amber-200 bg-white p-4 text-slate-700 sm:p-5">
      <h2 className="mb-1 font-extrabold">متجر الإطارات</h2>
      <div className={`mb-4 space-y-2 rounded-xl border p-3 ${free ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
        <b className="block text-sm">المتجر المجاني: {free ? 'يعمل' : 'متوقف'}</b>
        <p className="text-xs text-slate-500">
          {free ? (free.until ? `ينتهي: ${new Date(free.until).toLocaleString('ar')}` : 'مفتوح حتى توقفه') : 'كل المستخدمين يجربون كل الإطارات المعروضة مجانًا طوال المدة.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={saving} onClick={() => void setFree(1)} className={freeButton}>ساعة</button>
          <button type="button" disabled={saving} onClick={() => void setFree(24)} className={freeButton}>يوم</button>
          <button type="button" disabled={saving} onClick={() => void setFree(null)} className={freeButton}>حتى أوقفه</button>
        </div>
        <div className="flex gap-2">
          <input type="number" inputMode="numeric" min={1} max={720} aria-label="عدد الساعات" placeholder="عدد الساعات" value={hours} onChange={(e) => setHours(e.target.value)} className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
          <button type="button" disabled={saving || !(Number(hours) >= 1 && Number(hours) <= 720)} onClick={() => void setFree(Number(hours))} className={freeButton}>تشغيل</button>
        </div>
        {free && <button type="button" disabled={saving} onClick={() => void setFree(0)} className="min-h-11 w-full rounded-xl bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-50">إيقاف المجاني</button>}
      </div>
      <button type="button" disabled={saving} onClick={() => void compressAll()} className="mb-3 min-h-11 w-full rounded-xl border border-[#1557ee] px-4 text-xs font-bold text-[#1557ee] disabled:opacity-50">ضغط صور الإطارات المرفوعة</button>
      <p className="mb-3 text-xs text-slate-500">الصورة البديلة: PNG أو WEBP مربعة بخلفية شفافة، ووسطها فارغ، حتى 2MB.</p>
      <div className="mb-4 space-y-2 rounded-xl border border-dashed border-amber-300 p-3">
        <b className="text-sm">إضافة إطار جديد</b>
        <input aria-label="اسم الإطار" placeholder="اسم الإطار" maxLength={24} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
        <input type="number" inputMode="numeric" min={1} aria-label="سعر الإطار بالنجوم" placeholder="السعر بالنجوم" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1557ee]">
          {draft.image && <img src={draft.image} alt="" className="h-14 w-14 rounded-xl bg-slate-900" />}
          اختر صورة الإطار (PNG أو WEBP)
          <input type="file" accept="image/png,image/webp" className="hidden" onChange={(e) => { upload(e.target.files?.[0], (image) => setDraft((current) => ({ ...current, image }))); e.target.value = ''; }} />
        </label>
        <button type="button" disabled={saving || !draft.name.trim() || !draft.price || !draft.image} onClick={() => void add()} className="min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50">إضافة للمتجر</button>
      </div>
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-slate-500"><th className="text-start">الإطار</th><th>السعر <SiteImage slot="stars" alt="نجوم" className="inline h-4 w-4 object-contain" /></th><th>معروض</th></tr></thead>
        <tbody>
          <tr className="border-t border-slate-100">
            <td className="py-2"><b>إطار الأدمن</b>{imageCell('admin', value.adminFrame.v)}</td>
            <td className="text-center text-xs" colSpan={2}>لا يُباع</td>
          </tr>
          {value.items.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td className="py-2">
                <b>{item.type === 'bubble' ? `رسائل: ${item.name}` : item.name}</b>
                {item.type === 'bubble' ? <img src={bubbleUrl(item.id)} alt="" className="h-10 w-28 rounded-xl bg-slate-900 object-contain" /> : imageCell(item.id, item.v, item.custom)}
              </td>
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
