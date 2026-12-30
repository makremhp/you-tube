import { useState, type ReactNode } from 'react';

// مقاسات كل رسم بوحدة بكسل الصورة الأصلية:
// w,h أبعادها، slices حدود الأجزاء المتمددة، pad المساحة المحجوزة للزخارف [أعلى، يمين، أسفل، يسار]، height ارتفاع العرض.
const FRAMES: Record<string, { w: number; h: number; slices: number[]; pad: number[]; height: number }> = {
  admin: { w: 2576, h: 976, slices: [760, 880, 1700, 1820], pad: [420, 500, 290, 590], height: 76 },
  royal: { w: 2158, h: 661, slices: [1012, 1100, 1418, 1440], pad: [190, 220, 140, 580], height: 52 },
  pirate: { w: 2045, h: 767, slices: [700, 800, 1245, 1320], pad: [170, 420, 130, 550], height: 50 },
  sakura: { w: 2041, h: 732, slices: [730, 840, 1230, 1290], pad: [190, 370, 140, 490], height: 52 },
  hiphop: { w: 2025, h: 753, slices: [560, 780, 1180, 1400], pad: [190, 420, 150, 510], height: 52 },
};
const MAX_HEIGHT = 96;
const key = (id: string) => id.replace(/^bubble-/, '');

export const bubbleUrl = (id: string) => `${import.meta.env.BASE_URL}assets/bubbles/${key(id)}.webp`;

export function BubbleFrame({ id, children }: { id: string; children: ReactNode }) {
  const frame = FRAMES[key(id)];
  const [height, setHeight] = useState(frame?.height ?? 0);
  if (!frame) return <>{children}</>;
  const { w, h, slices: [a, b, c, d], pad: [top, right, bottom, left] } = frame;
  const scale = height / h;
  const image = `url(${bubbleUrl(id)})`;
  // [بداية، نهاية، يتمدد؟]
  const parts: [number, number, boolean][] = [[0, a, false], [a, b, true], [b, c, false], [c, d, true], [d, w, false]];
  const fixed = w - (b - a) - (d - c);
  // يكبر الإطار فقط إذا لم يتسع للنص (سطران مثلًا).
  const fit = (element: HTMLDivElement | null) => {
    if (!element) return;
    const needed = Math.min(MAX_HEIGHT, Math.ceil((element.offsetHeight * h) / (h - top - bottom)));
    if (needed > height) setHeight(needed);
  };

  return (
    <div dir="ltr" className="relative flex w-fit max-w-full items-center justify-center" style={{ height, minWidth: fixed * scale }}>
      <div aria-hidden className="pointer-events-none absolute inset-0 flex">
        {parts.map(([start, end, stretch]) => (
          <span
            key={start}
            style={{
              flex: stretch ? `${end - start} 1 0px` : `0 0 ${(end - start) * scale}px`,
              // تداخل نصف بكسل يخفي الخطوط بين الأجزاء.
              marginInlineEnd: end === w ? 0 : -0.5,
              paddingInlineEnd: end === w ? 0 : 0.5,
              backgroundImage: image,
              backgroundRepeat: 'no-repeat',
              backgroundSize: `${(w / (end - start)) * 100}% 100%`,
              backgroundPositionX: `${(start / (w - (end - start))) * 100}%`,
              backgroundOrigin: 'border-box',
            }}
          />
        ))}
      </div>
      <div className="relative flex h-full min-w-0 items-center justify-center text-center" style={{ padding: `${top * scale}px ${right * scale + 8}px ${bottom * scale}px ${left * scale + 8}px` }}>
        <div ref={fit} className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
