import { HttpError } from './errors.js';

export const MAX_CAMPAIGN_IMAGE_BYTES = 200 * 1024;

const SIGNATURES = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  webp: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

// لا صورة => null. صورة غير صالحة أو كبيرة => 400 (لا تُحذف بصمت).
export function readCampaignImage(value) {
  if (value === undefined || value === null || value === '') return null;
  const match = typeof value === 'string' ? /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value) : null;
  if (!match) throw new HttpError(400, 'صورة الإعلان غير صالحة. استخدم JPG أو PNG أو WEBP.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > MAX_CAMPAIGN_IMAGE_BYTES) throw new HttpError(400, 'حجم صورة الإعلان يجب ألا يتجاوز 200KB.');
  if (!SIGNATURES[match[1]](bytes)) throw new HttpError(400, 'محتوى الملف ليس صورة صالحة.');
  return value;
}
