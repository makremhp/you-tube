import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';
import { translateText } from '@/i18n';

type Item = { key: string; title: string; text: string };
type Texts = { payoutChannel: string; winChannel: string; winText: string; bot: Record<string, string>; replace: { from: string; to: string }[]; items?: Item[] };
const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800';
const button = 'min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50';

type Rule = { from: string; to: string };

// كل نصوص التطبيق جاهزة: عدّل النص مباشرة ثم احفظ.
function AppTexts({ rules, onChange }: { rules: Rule[]; onChange: (rules: Rule[]) => void }) {
  const [catalog, setCatalog] = useState<{ ar: string; en?: string }[]>([]);
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(20);
  useEffect(() => { void import('@/lib/textCatalog.json').then((m) => setCatalog(m.default)); }, []);
  const all = [...new Set(catalog.map((c) => (lang === 'ar' ? c.ar : c.en || translateText(c.ar, 'en'))))]
    .filter((text) => lang === 'ar' || !/[\u0621-\u064A]/.test(text));
  const current = new Map(rules.map((r) => [r.from, r.to]));
  const q = query.trim().toLowerCase();
  const found = all.filter((text) => !q || text.toLowerCase().includes(q) || current.get(text)?.toLowerCase().includes(q));
  const set = (from: string, to: string | null) => {
    const rest = rules.filter((r) => r.from !== from);
    onChange(to === null ? rest : [...rest, { from, to }]);
  };
  return (
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <p className="text-sm text-slate-800">نصوص التطبيق ({found.length})</p>
      <div className="flex gap-2">
        <input aria-label="بحث" placeholder="ابحث: رصيد، إعلان…" className={input} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(20); }} />
        <button type="button" className="shrink-0 rounded-xl border px-3" onClick={() => { setLang(lang === 'ar' ? 'en' : 'ar'); setLimit(20); }}>{lang === 'ar' ? 'عربي' : 'English'}</button>
      </div>
      {found.slice(0, limit).map((text) => (
        <div key={text}>
          <textarea aria-label={text} dir="auto" rows={2} className={`${input} ${current.has(text) ? '!border-amber-400 !bg-amber-50' : ''}`} value={current.get(text) ?? text} onChange={(e) => set(text, e.target.value === text ? null : e.target.value)} />
          {current.has(text) && <button type="button" className="text-[#1557ee]" onClick={() => set(text, null)}>استعادة: {text}</button>}
        </div>
      ))}
      {found.length > limit && <button type="button" className="block text-[#1557ee]" onClick={() => setLimit(limit + 20)}>عرض المزيد</button>}
      <p className="font-normal">أبقِ {'{1}'} و {'{2}'} كما هي، فهي مكان الأرقام المتغيرة.</p>
    </div>
  );
}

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

      <AppTexts rules={v.replace} onChange={(replace) => setV({ ...v, replace })} />
      <button type="button" className={button} disabled={saving} onClick={() => void save()}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
    </section>
  );
}
