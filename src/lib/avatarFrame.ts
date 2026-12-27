import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

// v = إصدار الصورة المرفوعة من الإدارة؛ بدونه تُستخدم الصورة الأصلية.
export const frameUrl = (id: string, v?: string | null) => (v
  ? `${import.meta.env.BASE_URL}api/frame-image/${id}?v=${v}`
  : `${import.meta.env.BASE_URL}assets/frames/${id}.${id === 'admin' ? 'svg' : 'webp'}`);

let current: string | null = null;
let loaded = false;
const listeners = new Set<(id: string | null) => void>();

export function setEquippedFrame(id: string | null) {
  current = id;
  loaded = true;
  listeners.forEach((listener) => listener(id));
}

export function useEquippedFrame() {
  const [frame, setFrame] = useState(current);
  useEffect(() => {
    listeners.add(setFrame);
    setFrame(current);
    if (!loaded && window.Telegram?.WebApp?.initData) {
      loaded = true;
      apiGet<{ equipped: string | null; equippedVersion: string | null }>('store')
        .then((data) => setEquippedFrame(data.equipped && frameUrl(data.equipped, data.equippedVersion))).catch(() => { loaded = false; });
    }
    return () => { listeners.delete(setFrame); };
  }, []);
  return frame;
}
