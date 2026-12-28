import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

// v = إصدار الصورة المرفوعة من الإدارة؛ بدونه تُستخدم الصورة الأصلية.
export const frameUrl = (id: string, v?: string | null) => (v
  ? `${import.meta.env.BASE_URL}api/frame-image/${id}?v=${v}`
  : `${import.meta.env.BASE_URL}assets/frames/${id}.${id === 'admin' ? 'svg' : 'webp'}`);

// آخر إطار معروف يُحفظ محليًا لكل حساب حتى يظهر مع الصورة من أول لحظة.
const cacheKey = () => `vr-frame:${window.Telegram?.WebApp?.initDataUnsafe?.user?.id ?? ''}`;
function readCache(): string | null {
  try { return window.localStorage.getItem(cacheKey()); } catch { return null; }
}

// '' = معروف أنه بلا إطار، null = غير معروف بعد.
let current: string | null = typeof window === 'undefined' ? null : readCache();
if (current) new Image().src = current;
let fetched = false;
const listeners = new Set<(value: string | null) => void>();

function publish(value: string) {
  current = value;
  try { window.localStorage.setItem(cacheKey(), value); } catch { /* التخزين المحلي اختياري */ }
  listeners.forEach((listener) => listener(value));
}

export const setEquippedFrame = (url: string | null) => publish(url ?? '');

export function useFrameState() {
  const [value, setValue] = useState(current);
  useEffect(() => {
    listeners.add(setValue);
    setValue(current);
    if (!fetched && window.Telegram?.WebApp?.initData) {
      fetched = true;
      apiGet<{ equipped: string | null; equippedVersion: string | null }>('store')
        .then((data) => setEquippedFrame(data.equipped && frameUrl(data.equipped, data.equippedVersion)))
        .catch(() => { fetched = false; publish(current ?? ''); });
    }
    return () => { listeners.delete(setValue); };
  }, []);
  return { frame: value || null, known: value !== null };
}

export const useEquippedFrame = () => useFrameState().frame;
