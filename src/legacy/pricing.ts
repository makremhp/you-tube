import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

export type PricingPlatform = 'youtube' | 'tiktok' | 'telegram';
export type PricingTier = { value: number; price: number };
export type LocalPricing = Record<PricingPlatform, PricingTier[]>;

export const DEFAULT_PRICING: LocalPricing = {
  youtube: [
    { value: 10, price: 1.5 },
    { value: 20, price: 2 },
    { value: 40, price: 2.8 },
    { value: 80, price: 3.2 },
  ],
  tiktok: [
    { value: 100, price: 2 },
    { value: 200, price: 3.9 },
    { value: 350, price: 5.5 },
    { value: 500, price: 7 },
  ],
  telegram: [
    { value: 100, price: 0.7 },
    { value: 300, price: 1.9 },
    { value: 500, price: 2.6 },
    { value: 700, price: 3 },
  ],
};

// كل الأسعار يحفظها الخادم وهو المرجع الوحيد؛ القيم الافتراضية هنا للعرض فقط لحين وصول الردّ.
// Telegram وTikTok من settings/pricing، وYouTube (CPM لكل مدة) من youtube/settings.
type YoutubeServerSettings = { cpmOptions?: Record<string, number>; viewerShare?: number; platformShare?: number };

function mergeServerPricing(value: unknown, youtube?: YoutubeServerSettings | null): LocalPricing {
  const source = value && typeof value === 'object' ? value as Partial<LocalPricing> : {};
  return Object.fromEntries((Object.keys(DEFAULT_PRICING) as PricingPlatform[]).map((platform) => {
    const defaults = DEFAULT_PRICING[platform];
    if (platform === 'youtube') {
      const tiers = Object.entries(youtube?.cpmOptions ?? {})
        .map(([seconds, cpm]) => ({ value: Number(seconds), price: Number(cpm) }))
        .filter((tier) => Number.isFinite(tier.value) && Number.isFinite(tier.price))
        .sort((a, b) => a.value - b.value);
      return [platform, tiers.length === defaults.length ? tiers : defaults];
    }
    const saved = source[platform];
    const tiers = Array.isArray(saved) && saved.length === defaults.length
      ? saved.map((tier, index) => ({
        value: Number.isFinite(Number(tier?.value)) && Number(tier?.value) > 0 ? Number(tier.value) : defaults[index].value,
        price: Number.isFinite(Number(tier?.price)) && Number(tier?.price) >= 0 ? Number(tier.price) : defaults[index].price,
      }))
      : defaults;
    return [platform, tiers];
  })) as LocalPricing;
}

export const PRICING_UPDATED_EVENT = 'vidreward:pricing-updated';

export function notifyPricingUpdated() {
  window.dispatchEvent(new CustomEvent(PRICING_UPDATED_EVENT));
}

export function usePackagePricing() {
  const [pricing, setPricing] = useState<LocalPricing>(DEFAULT_PRICING);
  useEffect(() => {
    let alive = true;
    const load = () => {
      Promise.all([
        apiGet<unknown>('settings/pricing').catch(() => null),
        apiGet<YoutubeServerSettings>('youtube/settings').catch(() => null),
      ]).then(([packages, youtube]) => { if (alive) setPricing(mergeServerPricing(packages, youtube)); });
    };
    load();
    window.addEventListener(PRICING_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(PRICING_UPDATED_EVENT, load);
    };
  }, []);
  return pricing;
}
