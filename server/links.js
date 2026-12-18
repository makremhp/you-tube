import { HttpError } from './errors.js';

const PLATFORM_HOSTS = {
  telegram: ['t.me', 'www.t.me'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
};

const MESSAGES = {
  telegram: 'رابط Telegram يجب أن يبدأ بـ https://t.me/',
  tiktok: 'الرابط يجب أن يكون من tiktok.com',
  youtube: 'الرابط يجب أن يكون من youtube.com أو youtu.be',
};

export function assertPlatformLink(platform, link) {
  let host = '';
  try {
    host = new URL(link).hostname.toLowerCase();
  } catch {
    // يُرفض أدناه.
  }
  if (!PLATFORM_HOSTS[platform]?.includes(host)) throw new HttpError(400, MESSAGES[platform] ?? 'Invalid request');
}
