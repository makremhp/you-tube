import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';

type Item = { key: string; title: string; text: string };
type Texts = { payoutChannel: string; winChannel: string; winText: string; bot: Record<string, string>; replace: { from: string; to: string }[]; items?: Item[] };
const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800';
const button = 'min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50';

export function TextsPanel({ announce }: { announce: (text: string) => void }) {
  const [v, setV] = useState<Texts | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const fail = (e: unknown) => announce(e instanceof Error ? e.message : 'تعذر الاتصال بالخادم');
  useEffect(() => {
    apiGet<Texts>('admin/texts').then((data) => { setV(data); setItems(data.items || []); setKey(data.items?.[0]?.key || ''); }).catch(fail);
  }, []);
  if (!v) return null;
  const item = items.find((i) => i.key === key);
  const save = async () => {
    setSaving(true);
    try {
      setV(await apiPatch<Texts>('admin/texts', v));
      announce('تم حفظ النصوص والقنوات');
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  const setRow = (n: number, field: 'from' | 'to', value: string) =>
    setV({ ...v, replace: v.replace.map((r, i) => (i === n ? { ...r, [field]: value } : r)) });
  return (
    <section data-no-translate className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs font-bold text-slate-600 sm:p-5">
      <h2 className="text-base font-extrabold text-slate-800">القنوات ونصوص الإشعارات</h2>
      <label className="block">قناة السحوبات المدفوعة<input dir="ltr" className={input} placeholder="https://t.me/..." value={v.payoutChannel} onChange={(e) => setV({ ...v, payoutChannel: e.target.value })} /></label>
      <label className="block">قناة فائزي العجلة (فارغة = رسالة خاصة للفائز)<input dir="ltr" className={input} placeholder="https://t.me/..." value={v.winChannel} onChange={(e) => setV({ ...v, winChannel: e.target.value })} /></label>
      <label className="block">رسالة الفوز · المتغيرات {'{username} {amount}'}<textarea rows={3} className={input} value={v.winText} onChange={(e) => setV({ ...v, winText: e.target.value })} /></label>

      <label className="block">رسائل البوت
        <select className={input} value={key} onChange={(e) => setKey(e.target.value)}>
          {items.map((i) => <option key={i.key} value={i.key}>{i.title}{v.bot[i.key] ? ' ✎' : ''}</option>)}
        </select>
      </label>
      {item && (
        <>
          <textarea aria-label="نص رسالة البوت" dir="auto" rows={9} className={input} value={v.bot[key] ?? item.text} onChange={(e) => setV({ ...v, bot: { ...v.bot, [key]: e.target.value } })} />
          <button type="button" className="text-[#1557ee]" onClick={() => { const bot = { ...v.bot }; delete bot[key]; setV({ ...v, bot }); }}>استعادة النص الأصلي</button>
          <p className="font-normal">أبقِ الكلمات بين {'{ }'} كما هي، فهي تُستبدل بالقيم الحقيقية.</p>
        </>
      )}

      <p>نصوص التطبيق (إشعارات، أزرار، رسائل التحميل): اكتب النص القديم كما يظهر تمامًا ثم الجديد. إن كان فيه رقم متغير فاستبدل الجزء الثابت فقط.</p>
      {v.replace.map((r, n) => (
        <div key={n} className="flex gap-2">
          <input aria-label="النص القديم" placeholder="القديم" className={input} value={r.from} onChange={(e) => setRow(n, 'from', e.target.value)} />
          <input aria-label="النص الجديد" placeholder="الجديد" className={input} value={r.to} onChange={(e) => setRow(n, 'to', e.target.value)} />
          <button type="button" aria-label="حذف" className="px-2 text-red-600" onClick={() => setV({ ...v, replace: v.replace.filter((_, i) => i !== n) })}>✕</button>
        </div>
      ))}
      <button type="button" className="block text-[#1557ee]" onClick={() => setV({ ...v, replace: [...v.replace, { from: '', to: '' }] })}>+ إضافة استبدال</button>
      <button type="button" className={button} disabled={saving} onClick={() => void save()}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
    </section>
  );
}
