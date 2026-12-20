import { useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '@/i18n';
import { buildAdsteraDocument, useAdsteraAds, type AdsteraAd } from '@/lib/adsteraAds';
import { isRewardAdBusy } from '@/components/social-ad-rotator';

/*
 * بانر 320×50 داخل الصفحات العادية.
 * - يثبت 30 ثانية ثم يتبدّل بكود آخر (تحديث) من أكواد 320×50 المفعّلة في لوحة الإدارة.
 * - العدّاد يعمل فقط والبانر ظاهر على الشاشة والتبويب نشط، ويتوقف أثناء إعلان المكافأة.
 * - لا يظهر في صفحة Ads ولا في لوحة الإدارة ولا أثناء مهمة جارية.
 * - top و bottom يظهران دائمًا إن اتّسع العرض؛ middle يظهر فقط في الصفحات الطويلة
 *   فيكون عدد البانرات في الصفحة بين اثنين وثلاثة حسب المساحة.
 */
const HOLD_MS = 30_000;
const TICK_MS = 1_000;
const MIDDLE_MIN_PAGE_RATIO = 1.8; // ارتفاع الصفحة ÷ ارتفاع الشاشة
const BANNER_WIDTH = 320;
const BANNER_HEIGHT = 50;

// أثناء مهمة التصفح تتوقف بانرات الصفحات وتختفي، لتظهر الأكواد كلها في كروت المهمة.
const BROWSE_TASK_EVENT = 'vidreward:browse-task-active';
let browseTaskActive = false;

export function setBrowseTaskActive(active: boolean) {
  if (browseTaskActive === active) return;
  browseTaskActive = active;
  window.dispatchEvent(new Event(BROWSE_TASK_EVENT));
}

// لكل بانر على الصفحة رقم؛ نسجّل الكود المعروض حتى لا يتكرر نفس الكود في بانرين معًا.
const inUse = new Map<string, string>();

function pickAd(codes: AdsteraAd[], slotId: string, currentId: string): AdsteraAd {
  const usedElsewhere = new Set<string>();
  inUse.forEach((adId, key) => { if (key !== slotId) usedElsewhere.add(adId); });
  let pool = codes.filter((ad) => !usedElsewhere.has(ad.id) && ad.id !== currentId);
  if (!pool.length) pool = codes.filter((ad) => ad.id !== currentId);
  if (!pool.length) pool = codes;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function PageBannerAd({
  position = 'top',
  className = '',
}: {
  position?: 'top' | 'middle' | 'bottom';
  className?: string;
}) {
  const { isArabic } = useLanguage();
  const { ads } = useAdsteraAds();
  const codes = ads.filter((ad) => ad.enabled && ad.format === '320x50' && ad.code.trim().length > 0);
  const codesRef = useRef<AdsteraAd[]>([]);
  codesRef.current = codes;
  const hasCodes = codes.length > 0;

  const slotId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(false);
  const [paused, setPaused] = useState(() => browseTaskActive);

  useEffect(() => {
    const sync = () => setPaused(browseTaskActive);
    sync();
    window.addEventListener(BROWSE_TASK_EVENT, sync);
    return () => window.removeEventListener(BROWSE_TASK_EVENT, sync);
  }, []);

  // هل توجد مساحة كافية لهذا البانر؟ (عرض الحاوية، وطول الصفحة للبانر الأوسط)
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const widthOk = (wrap.parentElement?.clientWidth ?? 0) >= BANNER_WIDTH;
      const tallEnough = position !== 'middle'
        || document.documentElement.scrollHeight >= window.innerHeight * MIDDLE_MIN_PAGE_RATIO;
      setRoomy(widthOk && tallEnough);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    if (wrap.parentElement) observer.observe(wrap.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [position]);

  // عرض الكود وتبديله كل 30 ثانية.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !roomy || !hasCodes || paused) return;

    let inView = false;
    let elapsed = 0;
    let currentId = '';

    const show = () => {
      const list = codesRef.current;
      if (!list.length) return;
      const ad = pickAd(list, slotId, currentId);
      currentId = ad.id;
      inUse.set(slotId, ad.id);
      const frame = document.createElement('iframe');
      frame.title = `${ad.provider === 'monetag' ? 'Monetag' : 'Adsterra'} ${ad.name}`;
      frame.width = String(BANNER_WIDTH);
      frame.height = String(BANNER_HEIGHT);
      frame.scrolling = 'no';
      frame.referrerPolicy = 'no-referrer-when-downgrade';
      frame.style.display = 'block';
      frame.style.maxWidth = '100%';
      frame.style.border = '0';
      frame.dataset.vidrewardPageBanner = ad.id;
      frame.srcdoc = buildAdsteraDocument(ad);
      host.replaceChildren(frame);
      elapsed = 0;
    };

    const visibility = new IntersectionObserver(([entry]) => {
      inView = Boolean(entry?.isIntersecting);
      if (inView && !currentId) show(); // أول ظهور على الشاشة
    }, { threshold: 0.5 });
    visibility.observe(host);

    const timer = window.setInterval(() => {
      if (!inView || document.visibilityState !== 'visible' || isRewardAdBusy()) return;
      elapsed += TICK_MS;
      if (elapsed >= HOLD_MS) show();
    }, TICK_MS);

    return () => {
      visibility.disconnect();
      window.clearInterval(timer);
      inUse.delete(slotId);
      host.replaceChildren();
    };
  }, [roomy, hasCodes, paused, slotId]);

  return (
    <div
      ref={wrapRef}
      data-testid={`page-banner-${position}`}
      className={`${roomy && hasCodes && !paused ? 'flex' : 'hidden'} mx-auto my-5 w-full flex-col items-center gap-1 ${className}`}
    >
      <span className="text-[9px] font-bold tracking-wide text-slate-400">{isArabic ? 'إعلان' : 'Ad'}</span>
      <div
        ref={hostRef}
        className="h-[50px] w-[320px] max-w-full overflow-hidden rounded-lg bg-slate-100/70"
        aria-label={isArabic ? 'إعلان بانر' : 'Banner ad'}
      />
    </div>
  );
}
