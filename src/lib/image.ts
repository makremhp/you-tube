// يضغط الصورة في المتصفح إلى JPEG لا يتجاوز maxBytes.
export async function compressImage(file: File, maxBytes: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    for (let side = 1280; side >= 160; side = Math.round(side * 0.75)) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.68, 0.54]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (((data.length - data.indexOf(',') - 1) * 3) / 4 <= maxBytes) return data;
      }
    }
    throw new Error('too-large');
  } finally {
    URL.revokeObjectURL(url);
  }
}
