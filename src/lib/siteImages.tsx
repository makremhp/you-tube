import { useSyncExternalStore, type CSSProperties, type ImgHTMLAttributes, type ReactNode } from 'react';
import { apiGet } from '@/lib/api';

/*
 * صور المنصة القابلة للتبديل من لوحة الإدارة.
 * الخادم هو المرجع: settings/images تعيد إصدار كل صورة مخصصة، وإن لم توجد تُستخدم الصورة الافتراضية من public/assets.
 */

export type SiteImageSlot = 'logo' | 'stars' | 'web3' | 'binance' | 'balance' | 'monetag' | 'adstera' | 'maintenance' | 'banned';

export const SITE_IMAGE_SLOTS: Array<{ slot: SiteImageSlot; label: string; where: string; file: string; width: number; height: number }> = [
  { slot: 'logo', label: 'شعار المنصة', where: 'الشريط العلوي والقائمة الجانبية (بجانب اسم VidReward)', file: 'vidreward-mark.webp', width: 40, height: 40 },
  { slot: 'stars', label: 'محفظة Stars', where: 'صفحة الإيداع (نجوم تيليجرام) وسجل المعاملات', file: 'stars-wallet.webp', width: 40, height: 40 },
  { slot: 'web3', label: 'محفظة Web3', where: 'صفحتا الإيداع والسحب وسجل المعاملات', file: 'web3-wallet.webp', width: 40, height: 40 },
  { slot: 'binance', label: 'محفظة Binance', where: 'صفحة السحب وسجل المعاملات', file: 'binance-wallet.webp', width: 40, height: 40 },
  { slot: 'balance', label: 'رصيد بالدولار', where: 'بطاقات الرصيد', file: 'dollar-balance.webp', width: 40, height: 40 },
  { slot: 'monetag', label: 'شعار Monetag', where: 'بطاقة إعلانات Monetag في صفحة Ads', file: 'monetag-logo.jpg', width: 44, height: 44 },
  { slot: 'adstera', label: 'شعار Adsterra', where: 'بطاقة إعلانات Adsterra في صفحة Ads', file: 'adstera-logo.jpeg', width: 44, height: 44 },
  { slot: 'maintenance', label: 'صورة الصيانة', where: 'شاشة «المنصة تحت الصيانة»', file: 'maintenance-work.webp', width: 224, height: 224 },
  { slot: 'banned', label: 'صورة الحظر', where: 'شاشة «تم حظر حسابك»', file: 'account-banned.webp', width: 224, height: 224 },
];

const CACHE_KEY = 'vr-site-images-v2';
type Versions = Partial<Record<SiteImageSlot, string>>;
export type SiteImageSize = { width: number | null; height: number | null };
type Sizes = Partial<Record<SiteImageSlot, SiteImageSize>>;
type SiteImageState = { images: Versions; sizes: Sizes };

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function normalize(value: unknown): SiteImageState {
  const source = isRecord(value) ? value : {};
  return {
    images: isRecord(source.images) ? source.images as Versions : {},
    sizes: isRecord(source.sizes) ? source.sizes as Sizes : {},
  };
}

function readCache(): SiteImageState {
  try {
    return normalize(JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? '{}'));
  } catch {
    return normalize(null);
  }
}

let state: SiteImageState = typeof window === 'undefined' ? normalize(null) : readCache();
let started = false;
const listeners = new Set<() => void>();

function publish(next: SiteImageState) {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* التخزين المحلي اختياري */ }
  listeners.forEach((listener) => listener());
}

export async function refreshSiteImages() {
  try {
    publish(normalize(await apiGet<unknown>('settings/images')));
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

const getSnapshot = () => state;

export function siteImageSrc(slot: SiteImageSlot, current: Versions = state.images) {
  const base = import.meta.env.BASE_URL;
  const version = current[slot];
  if (version) return `${base}api/site-image/${slot}?v=${encodeURIComponent(version)}`;
  const entry = SITE_IMAGE_SLOTS.find((item) => item.slot === slot);
  return `${base}assets/${entry?.file ?? ''}`;
}

/* الحالة الكاملة (الإصدارات + الأحجام) لواجهة الإدارة. */
export function useSiteImages() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useSiteImageSrc(slot: SiteImageSlot) {
  return siteImageSrc(slot, useSiteImages().images);
}

/*
 * الحجم الذي حدّده المشرف للصورة، مقيسًا على حجمها الافتراضي.
 * base = حجم هذا الموضع بالبكسل بدون تخصيص؛ يُضرب بنسبة (الحجم المخصص ÷ الحجم الافتراضي).
 * إن لم يُحدَّد حجم تُرجع undefined فتبقى أصناف التصميم الأصلية.
 */
export function siteImageBoxStyle(slot: SiteImageSlot, sizes: Sizes, base?: { width: number; height: number }): CSSProperties | undefined {
  const custom = sizes[slot];
  if (!custom || (!custom.width && !custom.height)) return undefined;
  const entry = SITE_IMAGE_SLOTS.find((item) => item.slot === slot);
  if (!entry) return undefined;
  const from = base ?? { width: entry.width, height: entry.height };
  const width = Math.round(from.width * ((custom.width ?? entry.width) / entry.width));
  const height = Math.round(from.height * ((custom.height ?? entry.height) / entry.height));
  return { width, height, maxWidth: 'none' };
}

export function useSiteImageBoxStyle(slot: SiteImageSlot, base?: { width: number; height: number }) {
  return siteImageBoxStyle(slot, useSiteImages().sizes, base);
}

export function SiteImage({ slot, alt, style, ...rest }: { slot: SiteImageSlot; alt: string } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'>) {
  const src = useSiteImageSrc(slot);
  return <img src={src} alt={alt} style={style} {...rest} />;
}

/* حاوية بحجم الصورة المخصص (أو بأصنافها الأصلية إن لم يُحدَّد حجم). */
export function SiteImageBox({ slot, base, className, children }: { slot: SiteImageSlot; base?: { width: number; height: number }; className?: string; children: ReactNode }) {
  const style = useSiteImageBoxStyle(slot, base);
  return <div className={className} style={style}>{children}</div>;
}
