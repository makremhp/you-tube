import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

export const frameUrl = (id: string) => `${import.meta.env.BASE_URL}assets/frames/${id}.webp`;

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
      apiGet<{ equipped: string | null }>('store').then((data) => setEquippedFrame(data.equipped)).catch(() => { loaded = false; });
    }
    return () => { listeners.delete(setFrame); };
  }, []);
  return frame;
}
