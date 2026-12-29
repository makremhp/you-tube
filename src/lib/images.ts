const MAX_SIDE = 512;

const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
  reader.readAsDataURL(blob);
});

/* يصغّر صورة الإطار ويحوّلها إلى WEBP. يعيد الأصل إن كانت متحركة أو لم يصغر حجمها. */
export async function compressImage(blob: Blob): Promise<string> {
  const original = await readBlob(blob);
  const head = await blob.slice(0, 4096).text();
  // الرسم على canvas يلغي الحركة، لذلك تبقى الصور المتحركة كما هي.
  if (head.includes('ANIM') || head.includes('acTL')) return original;
  const image = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  // بعض المتصفحات (Safari) لا تنتج WEBP وتعيد PNG، وهو مقبول أيضًا.
  const result = canvas.toDataURL('image/webp', 0.86);
  return result.length < original.length ? result : original;
}

/* يعيد تحميل صور المنصة التي فشلت (شبكة ضعيفة أو خادم نائم) مرتين بفاصل متزايد. */
export function retryFailedImages() {
  document.addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    const source = image.getAttribute('src');
    if (!source || !/\/(api|assets)\//.test(source)) return;
    const tries = image.dataset.retrySrc === source ? Number(image.dataset.retries) : 0;
    if (tries >= 2) return;
    image.dataset.retrySrc = source;
    image.dataset.retries = String(tries + 1);
    window.setTimeout(() => {
      if (image.getAttribute('src') === source) image.setAttribute('src', source);
    }, 1500 * (tries + 1));
  }, true);
}
