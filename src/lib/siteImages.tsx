import { useSyncExternalStore, type ImgHTMLAttributes } from 'react';
import { apiGet } from '@/lib/api';

/*
 * صور المنصة القابلة للتبديل من لوحة الإدارة.
 * الخادم هو المرجع: settings/images تعيد إصدار كل صورة مخصصة، وإن لم توجد تُستخدم الصورة الافتراضية من public/assets.
 */

export type SiteImageSlot = 'logo' | 'stars' | 'web3' | 'binance' | 'balance' | 'monetag' | 'adstera' | 'maintenance' | 'banned';

export const SITE_IMAGE_SLOTS: Array<{ slot: SiteImageSlot; label: string; where: string; file: string }> = [
  { slot: 'logo', label: 'شعار المنصة', where: 'الشريط العلوي والقائمة الجانبية (بجانب اسم VidReward)', file: 'vidreward-mark.png' },
  { slot: 'stars', label: 'محفظة Stars', where: 'صفحة الإيداع (نجوم تيليجرام) وسجل المعاملات', file: 'stars-wallet.png' },
  { slot: 'web3', label: 'محفظة Web3', where: 'صفحتا الإيداع والسحب وسجل المعاملات', file: 'web3-wallet.png' },
  { slot: 'binance', label: 'محفظة Binance', where: 'صفحة السحب وسجل المعاملات', file: 'binance-wallet.png' },
  { slot: 'balance', label: 'رصيد بالدولار', where: 'بطاقات الرصيد', file: 'dollar-balance.png' },
  { slot: 'monetag', label: 'شعار Monetag', where: 'بطاقة إعلانات Monetag في صفحة Ads', file: 'monetag-logo.jpg' },
  { slot: 'adstera', label: 'شعار Adsterra', where: 'بطاقة إعلانات Adsterra في صفحة Ads', file: 'adstera-logo.jpeg' },
  { slot: 'maintenance', label: 'صورة الصيانة', where: 'شاشة «المنصة تحت الصيانة»', file: 'maintenance-work.png' },
  { slot: 'banned', label: 'صورة الحظر', where: 'شاشة «تم حظر حسابك»', file: 'account-banned.png' },
];

const CACHE_KEY = 'vr-site-image-versions';
type Versions = Partial<Record<SiteImageSlot, string>>;

function readCache(): Versions {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

let versions: Versions = typeof window === 'undefined' ? {} : readCache();
let started = false;
const listeners = new Set<() => void>();

function publish(next: Versions) {
  if (JSON.stringify(next) === JSON.stringify(versions)) return;
  versions = next;
  try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* التخزين المحلي اختياري */ }
  listeners.forEach((listener) => listener());
}

export async function refreshSiteImages() {
  try {
    const remote = await apiGet<Versions>('settings/images');
    publish(remote && typeof remote === 'object' && !Array.isArray(remote) ? remote : {});
  } catch {
    // عند فشل الشبكة نُبقي آخر إصدارات معروفة بدل إظهار صور مكسورة.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    void refreshSiteImages();
  }
  return () => { listeners.delete(listener); };
}

const getSnapshot = () => versions;

export function siteImageSrc(slot: SiteImageSlot, current: Versions = versions) {
  const base = import.meta.env.BASE_URL;
  const version = current[slot];
  if (version) return `${base}api/site-image/${slot}?v=${encodeURIComponent(version)}`;
  const entry = SITE_IMAGE_SLOTS.find((item) => item.slot === slot);
  return `${base}assets/${entry?.file ?? ''}`;
}

export function useSiteImages() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useSiteImageSrc(slot: SiteImageSlot) {
  return siteImageSrc(slot, useSiteImages());
}

export function SiteImage({ slot, alt, ...rest }: { slot: SiteImageSlot; alt: string } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'>) {
  const src = useSiteImageSrc(slot);
  return <img src={src} alt={alt} {...rest} />;
}
