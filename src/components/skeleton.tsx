/* أشكال رمادية نابضة تظهر مكان المحتوى حتى تصل البيانات. */
const block = 'animate-pulse bg-white/10';

export function ChatSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-3">
      {['w-40', 'w-56', 'w-32', 'w-48', 'w-44'].map((width, index) => (
        <div key={width} className={`flex items-start gap-3 ${index % 2 ? 'flex-row-reverse' : ''}`}>
          <span className={`h-[34px] w-[34px] shrink-0 rounded-full ${block}`} />
          <div className={`flex flex-col gap-2 ${index % 2 ? 'items-end' : 'items-start'}`}>
            <span className={`h-2.5 w-16 rounded-full ${block}`} />
            <span className={`h-9 rounded-2xl ${width} ${block}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function StoreSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-md">
      <div className={`mb-3 h-12 rounded-2xl ${block}`} />
      <div className={`h-52 rounded-2xl ${block}`} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {[1, 2, 3, 4].map((key) => <div key={key} className={`h-44 rounded-2xl ${block}`} />)}
      </div>
    </div>
  );
}
