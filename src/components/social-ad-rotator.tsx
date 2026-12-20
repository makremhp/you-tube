import { useEffect, useRef } from 'react';
import { useAdsteraAds, type AdsteraAd } from '@/lib/adsteraAds';

/*
 * أكواد Social على كل الصفحات: كود واحد عشوائي داخل body لمدة 10 ثوانٍ،
 * ثم يُحذف مع العناصر التي أضافها، وبعد راحة 10 ثوانٍ يأتي كود مختلف.
 */
const SHOW_MS = 10_000;
const REST_MS = 10_000;
const FIRST_DELAY_MS = 3_000; // مهلة قصيرة حتى تكتمل تهيئة Telegram و Monetag و Google.

// عناصر لا تخص أكواد Social ولا يجوز حذفها.
const KEEP = [
  '#root',
  '[data-radix-focus-guard]',
  'ins.adsbygoogle',
  '[id^="google_"]',
  '[id^="aswift"]',
  'iframe[src*="google"]',
  'iframe[src*="doubleclick"]',
  'script[src*="google"]',
  'script[src*="telegram.org"]',
  'script[src*="libtl.com"]',
].join(',');

// أثناء إعلان المكافأة (Monetag) يتوقف التدوير حتى لا يغطيه أو يحذف عناصره.
const BUSY_EVENT = 'vidreward:reward-ad-busy';
let rewardAdBusy = false;

export function isRewardAdBusy() {
  return rewardAdBusy;
}

export function setRewardAdBusy(busy: boolean) {
  if (rewardAdBusy === busy) return;
  rewardAdBusy = busy;
  window.dispatchEvent(new Event(BUSY_EVENT));
}

// عناصر React (النوافذ والتنبيهات) تحمل خاصية __react ولا تُحذف.
function isProtected(node: Element) {
  return node.matches(KEEP) || Object.keys(node).some((key) => key.startsWith('__react'));
}

function shuffle(items: string[]) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function inject(ad: AdsteraAd): Element[] {
  const parsed = new DOMParser().parseFromString(ad.code, 'text/html');
  // وسم script وحده يضعه المحلّل داخل head، لذلك نقرأ head و body معًا.
  return [...Array.from(parsed.head.children), ...Array.from(parsed.body.children)].map((source) => {
    let node: Element;
    if (source.tagName === 'SCRIPT') {
      const script = document.createElement('script');
      Array.from(source.attributes).forEach(({ name, value }) => {
        if (name !== 'async') script.setAttribute(name, value);
      });
      script.async = false;
      script.textContent = source.textContent;
      node = script;
    } else {
      node = document.importNode(source, true);
    }
    node.setAttribute('data-vr-social', ad.id);
    document.body.appendChild(node);
    return node;
  });
}

export function SocialAdRotator() {
  const { ads } = useAdsteraAds();
  const codesRef = useRef<AdsteraAd[]>([]);
  codesRef.current = ads.filter((ad) => ad.enabled && ad.format === 'social');

  useEffect(() => {
    let timer = 0;
    let showing = false;
    let added: Element[] = [];
    let queue: string[] = [];
    let lastId = '';

    // كل الأكواد تظهر بترتيب عشوائي قبل أن يتكرر أي منها، ولا يتكرر كود مرتين متتاليتين.
    const pick = () => {
      const codes = codesRef.current;
      queue = queue.filter((id) => codes.some((ad) => ad.id === id));
      if (!queue.length) {
        queue = shuffle(codes.map((ad) => ad.id));
        if (queue.length > 1 && queue[0] === lastId) queue.push(queue.shift()!);
      }
      const id = queue.shift();
      if (id) lastId = id;
      return codes.find((ad) => ad.id === id);
    };

    const observer = new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach((node) => {
        if (!(node instanceof Element) || isProtected(node)) return;
        if (showing) added.push(node);
        else node.remove(); // عنصر أعاد الكود إضافته خلال فترة الراحة.
      }));
    });

    const clear = () => {
      showing = false;
      added.forEach((node) => node.remove());
      added = [];
    };

    const show = () => {
      const ad = document.visibilityState === 'visible' ? pick() : undefined;
      if (!ad) {
        timer = window.setTimeout(show, REST_MS);
        return;
      }
      showing = true;
      observer.observe(document.documentElement, { childList: true });
      observer.observe(document.body, { childList: true });
      added.push(...inject(ad));
      timer = window.setTimeout(rest, SHOW_MS);
    };

    const rest = () => {
      clear();
      timer = window.setTimeout(show, REST_MS);
    };

    const onBusyChange = () => {
      window.clearTimeout(timer);
      if (rewardAdBusy) {
        observer.disconnect();
        clear();
      } else {
        timer = window.setTimeout(show, REST_MS);
      }
    };

    window.addEventListener(BUSY_EVENT, onBusyChange);
    if (!rewardAdBusy) timer = window.setTimeout(show, FIRST_DELAY_MS);

    return () => {
      window.removeEventListener(BUSY_EVENT, onBusyChange);
      window.clearTimeout(timer);
      observer.disconnect();
      clear();
    };
  }, []);

  return null;
}
