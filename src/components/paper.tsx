import type { ReactNode } from 'react';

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
