import { useEffect, useState } from 'react';
import { apiGet, apiPatch, apiPost } from '@/lib/api';

type Settings = { stars: number | string; invitesPerSpin: number | string; prizes: { amount: number | string; weight: number | string }[] };
const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800';
const button = 'min-h-11 rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50';
const message = (error: unknown) => (error instanceof Error ? error.message : 'تعذر الاتصال بالخادم');

export function WheelSettingsPanel({ announce }: { announce: (text: string) => void }) {
  const [v, setV] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiGet<Settings>('admin/settings/wheel').then(setV).catch((e) => announce(message(e))); }, []);
  if (!v) return null;
  const setPrize = (i: number, key: 'amount' | 'weight', value: string) =>
    setV({ ...v, prizes: v.prizes.map((p, n) => (n === i ? { ...p, [key]: value } : p)) });
  const save = async () => {
    setSaving(true);
    try {
      setV(await apiPatch<Settings>('admin/settings/wheel', v));
      announce('تم حفظ إعدادات العجلة');
    } catch (e) {
      announce(message(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="mt-4 rounded-2xl border border-amber-200 bg-white p-4 sm:p-5">
      <h2 className="mb-3 font-extrabold">عجلة الحظ</h2>
      <div className="grid grid-cols-2 gap-3 text-xs font-bold text-slate-600">
        <label>سعر اللفة (نجوم)<input type="number" min="1" className={input} value={v.stars} onChange={(e) => setV({ ...v, stars: e.target.value })} /></label>
        <label>الدعوات لكل لفة<input type="number" min="1" className={input} value={v.invitesPerSpin} onChange={(e) => setV({ ...v, invitesPerSpin: e.target.value })} /></label>
      </div>
      <p className="my-3 text-xs text-slate-500">الجوائز الثماني: المبلغ بالدولار، والوزن (فرصة الظهور بالنسبة لمجموع الأوزان).</p>
      <div className="space-y-2">
        {v.prizes.map((p, i) => (
          <div key={i} className="grid grid-cols-2 gap-2">
            <input aria-label={`مبلغ الجائزة ${i + 1}`} type="number" step="any" className={input} value={p.amount} onChange={(e) => setPrize(i, 'amount', e.target.value)} />
            <input aria-label={`وزن الجائزة ${i + 1}`} type="number" min="0" className={input} value={p.weight} onChange={(e) => setPrize(i, 'weight', e.target.value)} />
          </div>
        ))}
      </div>
      <button type="button" className={`${button} mt-4`} disabled={saving} onClick={() => void save()}>{saving ? 'جارٍ الحفظ…' : 'حفظ إعدادات العجلة'}</button>
    </section>
  );
}

export function WheelSpinsGrant({ userId }: { userId: number }) {
  const [count, setCount] = useState('1');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (spins: number) => {
    setBusy(true);
    try {
      const result = await apiPost<{ spins: number }>('admin/wheel/spins', { userId, spins });
      setStatus(`لفاته المتاحة: ${result.spins}`);
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void send(0); }, [userId]);
  return (
    <div className="rounded-xl bg-amber-50 p-3">
      <p className="mb-2 text-xs font-bold text-slate-700">لفات عجلة الحظ · {status}</p>
      <div className="flex gap-2">
        <input aria-label="عدد اللفات" type="number" className={input} value={count} onChange={(e) => setCount(e.target.value)} />
        <button type="button" className={`${button} shrink-0`} disabled={busy || !Number(count)} onClick={() => void send(Number(count))}>إضافة لفات</button>
      </div>
    </div>
  );
}
