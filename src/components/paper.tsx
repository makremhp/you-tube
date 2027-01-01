import { useState, type ReactNode } from 'react';

export function PaperTag({ color, tilt, label, value }: { color: string; tilt: string; label: string; value: string }) {
  return (
    <div className="w-full max-w-[104px] justify-self-center drop-shadow-[0_6px_6px_rgba(28,38,80,.22)]">
      <div className={`relative flex flex-col items-center px-1 pb-[10px] pt-[18px] text-center [clip-path:polygon(50%_0,100%_14%,100%_100%,0_100%,0_14%)] ${color} ${tilt}`}>
        <i aria-hidden="true" className="absolute top-2 h-2 w-2 rounded-full bg-white shadow-[inset_0_1px_2px_rgba(0,0,0,.35)]" />
        <b dir="ltr" className="text-[16px] font-extrabold leading-[1.1]">{value}</b>
        <span className="text-[11px]">{label}</span>
      </div>
    </div>
  );
}

// ثلاث بطاقات بينها مسافة ثابتة 16px على كل مقاسات الهاتف.
export function PaperTags({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-3 gap-4 px-2">{children}</div>;
}

const NAV = [
  ['watch', 'الرئيسية', 'Home', 'M4 11l8-7 8 7v9H4z', 'button-mobile-earn'],
  ['ads', 'الإعلانات', 'Ads', 'M4 9v6h4l9 5V4L8 9z', 'button-mobile-ads'],
  ['telegram-tasks', 'اربح', 'Earn', 'M8 5v14l11-7z', 'button-mobile-telegram-tasks'],
  ['store', 'المتجر', 'Store', 'M5 8h14l-1 12H6zM9 8a3 3 0 016 0', 'button-mobile-store'],
] as const;

const MORE = [
  ['tiktok-tasks', 'مهام TikTok', 'TikTok tasks', 'button-mobile-tiktok-tasks'],
  ['achievements', 'الإنجازات', 'Achievements', 'button-mobile-achievements'],
  ['withdraw', 'سحب الأرباح', 'Withdraw', 'button-mobile-earnings'],
  ['withdraw-history', 'سجل السحب', 'Withdraw history', 'button-mobile-withdraw-history'],
  ['publish', 'نظام النشر', 'Publishing', 'button-mobile-publish'],
] as const;

type NavScreen = (typeof NAV)[number][0] | (typeof MORE)[number][0];

// شريط التنقل الورقي: خمسة أزرار، و«المزيد» يفتح باقي الأقسام.
export function PaperNav({ screen, isArabic, onNavigate }: { screen: string; isArabic: boolean; onNavigate: (screen: NavScreen) => void }) {
  const [open, setOpen] = useState(false);
  const go = (next: NavScreen) => { setOpen(false); onNavigate(next); };
  const moreActive = MORE.some(([id]) => id === screen);
  const button = (key: string, label: string, path: string, active: boolean, raised: boolean, testId: string, onClick: () => void) => (
    <button key={key} type="button" data-testid={testId} onClick={onClick} aria-current={active ? 'page' : undefined} className={`flex min-h-12 min-w-[60px] flex-col items-center gap-[3px] text-[12px] ${active ? 'font-extrabold' : 'font-medium'}`}>
      <span className={`grid place-items-center ${raised ? '-mt-[30px] h-[58px] w-[58px] rounded-full bg-[#FFC94A] shadow-[0_5px_0_#B98300]' : `h-[30px] w-12 rounded-[10px] ${active ? 'bg-[#FFC94A]' : ''}`}`}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={path} /></svg>
      </span>
      {label}
    </button>
  );

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 text-[#1C2650] [font-family:Tajawal,sans-serif] lg:hidden">
      {open && (
        <div className="mx-3 mb-2 grid grid-cols-2 gap-3 drop-shadow-[0_6px_8px_rgba(28,38,80,.25)]">
          {MORE.map(([id, ar, en, testId]) => (
            <button key={id} type="button" data-testid={testId} onClick={() => go(id)} className="min-h-12 bg-[#FFF0C2] text-[14px] [clip-path:polygon(16px_0,100%_0,100%_100%,0_100%,0_16px)]">
              {isArabic ? ar : en}
            </button>
          ))}
        </div>
      )}
      <div className="relative h-[104px] drop-shadow-[0_-4px_8px_rgba(28,38,80,.2)]">
        <div aria-hidden="true" className="absolute inset-0 bg-[#DCE6FF] [clip-path:polygon(0_26px,8%_22px,20%_27px,35%_21px,50%_0,65%_21px,80%_26px,92%_22px,100%_27px,100%_100%,0_100%)]" />
        <div className="absolute inset-x-1 bottom-[10px] flex items-end justify-around">
          {NAV.map(([id, ar, en, path, testId], index) => button(id, isArabic ? ar : en, path, screen === id, index === 2, testId, () => go(id)))}
          {button('more', isArabic ? 'المزيد' : 'More', 'M4 6h16M4 12h16M4 18h16', open || moreActive, false, 'button-mobile-more', () => setOpen((value) => !value))}
        </div>
      </div>
    </nav>
  );
}
