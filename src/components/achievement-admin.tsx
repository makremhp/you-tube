import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';

type Id = 'monetag_200' | 'monetag_500';
type Draft = Record<Id, { reward: string; target: string }>;
type Saved = Record<Id, { reward: number; target: number }>;

const IDS: [Id, string][] = [['monetag_200', 'مهمة Monetag الأولى'], ['monetag_500', 'مهمة Monetag الثانية']];
const toDraft = (saved: Saved) => Object.fromEntries(
  IDS.map(([id]) => [id, { reward: String(saved[id].reward), target: String(saved[id].target) }]),
) as Draft;
const message = (error: unknown) => (error instanceof Error ? error.message : 'تعذر الحفظ');

export function AchievementSettingsPanel({ announce }: { announce: (text: string) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiGet<Saved>('admin/settings/achievements').then((saved) => setDraft(toDraft(saved))).catch((error) => announce(message(error))); }, []);
  if (!draft) return null;

  const save = async () => {
    setSaving(true);
    try {
      setDraft(toDraft(await apiPatch<Saved>('admin/settings/achievements', draft)));
      announce('تم حفظ مهام الإنجازات');
    } catch (error) {
      announce(message(error));
    }
    setSaving(false);
  };

  return (
    <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 font-extrabold">مهام الإنجازات (Monetag)</h2>
      {IDS.map(([id, label]) => (
        <fieldset key={id} className="mb-3 grid grid-cols-2 gap-2">
          <legend className="mb-1 text-sm font-bold">{label}</legend>
          {(['target', 'reward'] as const).map((field) => (
            <label key={field} className="text-xs text-slate-500">
              {field === 'target' ? 'عدد الجلسات' : 'المكافأة ($)'}
              <input type="number" inputMode="decimal" min={0} step={field === 'reward' ? '0.001' : '1'} value={draft[id][field]}
                onChange={(e) => setDraft({ ...draft, [id]: { ...draft[id], [field]: e.target.value } })}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800" />
            </label>
          ))}
        </fieldset>
      ))}
      <button type="button" disabled={saving} onClick={() => void save()} className="min-h-11 w-full rounded-xl bg-[#1557ee] px-4 text-xs font-bold text-white disabled:opacity-50">حفظ</button>
    </section>
  );
}
