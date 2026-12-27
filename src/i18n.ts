import { apiGet } from '@/lib/api';
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type TextRule = { from: string; to: string };
let textRules: TextRule[] = [];
// مطابقة النص كاملًا (بعد حذف الفراغات الطرفية)؛ {1} و {2} تمثل القيم المتغيرة.
function applyRules(text: string): string {
  const core = text.trim();
  if (!core) return text;
  const flat = core.replace(/\s+/g, ' ');
  for (const rule of textRules) {
    if (rule.from === flat) return text.replace(core, () => rule.to);
    if (!/\{\d+\}/.test(rule.from)) continue;
    const keys: string[] = [];
    const pattern = rule.from.split(/(\{\d+\})/).map((part) => {
      if (/^\{\d+\}$/.test(part)) { keys.push(part); return '(.*?)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    const match = flat.match(new RegExp(`^${pattern}$`));
    if (match) return text.replace(core, () => keys.reduce((out, key, i) => out.split(key).join(match[i + 1]), rule.to));
  }
  return text;
}

export type Language = 'ar' | 'en';

// نصوص الإدارة تظهر لكل اللاعبين: إن لم يوجد تعديل بلغة اللاعب يُستخدم تعديل النص العربي.
function localize(source: string, language: Language): string {
  const translated = translateText(source, language);
  const custom = applyRules(translated);
  if (custom !== translated || language === 'ar') return custom;
  const fromArabic = applyRules(source);
  return fromArabic !== source ? fromArabic : translated;
}

const LANGUAGE_STORAGE_KEY = 'vidreward-language';

function getSavedLanguage(): Language | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'ar' || saved === 'en' ? saved : null;
  } catch {
    return null;
  }
}

export function getBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  const primaryLanguage = navigator.languages?.[0] || navigator.language || '';
  return primaryLanguage.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

const exactTranslations: Record<string, string> = {
  'حساب المستخدم': 'User account',
  'إغلاق القائمة': 'Close menu',
  'فتح القائمة': 'Open menu',
  'الرئيسية': 'Home',
  'نشر إعلان': 'Publish ad',
  'اربح': 'Earn',
  'إدارة الإعلانات': 'Ad management',
  'مساحة الربح': 'Earning space',
  'نظرة عامة': 'Overview',
  'إعلاناتي': 'My campaigns',
  'إيداع رصيد': 'Deposit funds',
  'سجل الإيداع': 'Deposit history',
  'شاهد واربح': 'Watch and earn',
  'سحب الأرباح': 'Withdraw earnings',
  'سجل السحب': 'Withdrawal history',
  'ميزة جديدة': 'New feature',
  'موّل إعلانك بسهولة': 'Fund your campaign with ease',
  'ابدأ بجمع أرباحك': 'Start collecting earnings',
  'أضف إعلان الآن': 'Add an ad now',
  'اذهب إلى المشاهدة': 'Go to watch',
  'حساب منشئ': 'Creator account',
  'إضافة إعلان': 'Add campaign',
  'إعلان جديد': 'New campaign',
  'إيداع': 'Deposit',
  'سحب': 'Withdrawal',
  'الطريقة': 'Method',
  'الوجهة': 'Destination',
  'نوع Memo': 'Memo type',
  'رقم العملية': 'Transaction ID',
  'المعرّف الداخلي': 'Internal ID',
  'بعد التأكيد': 'After confirmation',
  'سيظهر بعد التأكيد': 'Appears after confirmation',
  'قيد المعالجة': 'Processing',
  'تم': 'Completed',
  'تم الإلغاء': 'Cancelled',
  'مرفوض': 'Declined',
  'Stars': 'Stars',
  'Telegram Stars': 'Stars',
  'Web3 Wallet': 'Web3 wallet',
  'محفظة Web3': 'Web3 wallet',
  'Web3': 'Web3',
  'Binance ID': 'Binance ID',
  'إيداع رصيد الإعلانات': 'Deposit campaign funds',
  'بيانات الإيداع': 'Deposit details',
  'طريقة الدفع': 'Payment method',
  'المبلغ المطلوب (دولار)': 'Amount (USD)',
  'تنبيه قبل الدفع': 'Before you pay',
  'إنشاء فاتورة الإيداع': 'Create deposit invoice',
  'الرصيد الحالي': 'Current balance',
  'طرق الإيداع': 'Deposit methods',
  'الدفع السريع': 'Quick payment',
  'التحويل المباشر': 'Direct transfer',
  'فاتورة الإيداع': 'Deposit invoice',
  'عدد النجوم': 'Star amount',
  'الوقت المتبقي': 'Time remaining',
  'تمت العملية': 'Payment completed',
  'منتهية': 'Expired',
  'جاري المعالجة': 'Processing',
  'تم التأكيد تلقائيًا': 'Automatically confirmed',
  'انتهت صلاحية الفاتورة': 'Invoice expired',
  'إنشاء فاتورة جديدة': 'Create a new invoice',
  'ادفع بالنجوم': 'Pay with Stars',
  'اضغط لفتح رابط الدفع': 'Tap to open payment link',
  'اضغط لفتح رابط دفع Telegram وإكمال الدفع': 'Tap to open the Telegram payment link and complete payment',
  'تعذر إنشاء فاتورة Stars.': 'Unable to create a Stars invoice.',
  'أنشئ فاتورة، أرسل المبلغ، وسنتحقق من العملية تلقائيًا دون الحاجة إلى تأكيد يدوي.': 'Create an invoice, send the amount, and we will verify the payment automatically.',
  'اختر Stars أو محفظة Web3': 'Choose Stars or a Web3 wallet',
  'استخدم شبكة Polygon فقط، وأرسل المبلغ نفسه الموضح في الفاتورة.': 'Use the Polygon network only and send the exact amount shown on the invoice.',
  'تم تأكيد دفع Telegram Stars وإضافة الإيداع.': 'Stars payment confirmed and deposit added.',
  'تم تأكيد دفع Stars وإضافة الإيداع.': 'Stars payment confirmed and deposit added.',
  'فاتورة Telegram آمنة': 'Secure Telegram invoice',
  'اضغط زر الدفع أسفل الفاتورة لإكمال الدفع داخل Telegram.': 'Use the payment button below to complete payment in Telegram.',
  'استخدم شبكة Polygon وأرسل المبلغ المحدد.': 'Use the Polygon network and send the specified amount.',
  'الصق هذا الرمز في خانة الملاحظات عند إرسال الإيداع.': 'Paste this code into the memo field when sending your deposit.',
  'نسخ': 'Copy',
  'نسخ وجهة الإيداع': 'Copy deposit destination',
  'نسخ Memo Tag': 'Copy memo tag',
  'مبلغ': 'Amount',
  'المبلغ': 'Amount',
  'عنوان الإيداع (Polygon)': 'Deposit address (Polygon)',
  'Memo / Tag فريد لهذه العملية': 'Unique Memo / Tag for this payment',
  'عنوان محفظة USDT (Polygon)': 'USDT wallet address (Polygon)',
  'USDT عبر Polygon': 'USDT via Polygon',
  'معرّف Binance الرقمي': 'Binance numeric ID',
  'الرصيد المتاح': 'Available balance',
  'بيانات الاستلام': 'Receiving details',
  'إرسال طلب السحب': 'Submit withdrawal request',
  'راجع البيانات قبل الإرسال': 'Review before submitting',
  'عمليات الإيداع': 'Deposits',
  'طلبات السحب': 'Withdrawal requests',
  'لا توجد عمليات إيداع بعد': 'No deposits yet',
  'لا توجد طلبات سحب بعد': 'No withdrawal requests yet',
  'إجمالي العمليات': 'Total transactions',
  'الإيداعات المكتملة': 'Completed deposits',
  'قيد المراجعة': 'Under review',
  'إجمالي الطلبات': 'Total requests',
  'تم تحويله': 'Transferred',
  'مكافآت موثوقة': 'Trusted rewards',
  'مدة واضحة': 'Clear durations',
  'أكمل المدة المطلوبة': 'Complete the required time',
  'الفيديو جاهز للمشاهدة': 'Video ready to watch',
  'فتح الفيديو على YouTube': 'Open video on YouTube',
  'تحقق واستلم المكافأة': 'Verify and claim reward',
  'تأكيد بشري': 'Human check',
  'اختر ناتج الجمع الصحيح لإكمال المهمة.': 'Choose the correct sum to finish the task.',
  'خيارات الإجابة': 'Answer choices',
  'تأكيد الإجابة واستلام المكافأة': 'Confirm answer and claim reward',
  'ابدأ التحقق واستلم المكافأة': 'Start verification and claim reward',
  'يُحدَّث وقت المشاهدة عند العودة، ويُطلب سؤال تأكيد قبل صرف المكافأة.': 'Watch time updates when you return; a confirmation question is required before the reward is paid.',
  'تعذر التحقق. حاول مرة أخرى.': 'Verification failed. Please try again.',
  'شاهد فيديو آخر': 'Watch another video',
  'تمت إضافة المكافأة': 'Reward added',
  'تم تأكيد الإيداع': 'Deposit confirmed',
  'تم إنشاء الفاتورة': 'Invoice created',
  'هذه لمحة سريعة عن أثر إعلاناتك اليوم.': 'Here is a quick look at your campaign impact today.',
  'ملخص أداء حملاتك ورصيدك في مكان واحد.': 'Your campaign performance and balance in one place.',
  'الأربعاء، ٢٣ سبتمبر ٢٠٢٦': 'Wednesday, September 23, 2026',
  'الثلاثاء، ٢٤ ديسمبر ٢٠٢٤': 'Tuesday, December 24, 2024',
  'رصيد المعلن': 'Advertiser balance',
  'جاهز للتحويل عبر Web3 · Polygon': 'Ready for Web3 transfer · Polygon',
  'إيداع رصيد جديد': 'Deposit new funds',
  'أداء هذا الشهر': 'This month’s performance',
  'إكمالات الفيديو': 'Video completions',
  'مقارنة بالأسبوع الماضي': 'Compared with last week',
  'خطواتك التالية': 'Your next steps',
  'أكمل هذه الخطوات لتحصل على أفضل نتيجة.': 'Complete these steps for the best result.',
  'موّل حملتك': 'Fund your campaign',
  'راجع الأداء': 'Review performance',
  'شارك فيديو يستحق وقت المشاهدين.': 'Share a video worth your viewers’ time.',
  'أنشئ فاتورة إيداع آمنة عبر Stars أو Web3.': 'Create a secure deposit invoice with Stars or Web3.',
  'تابع المشاهدات والإكمالات من صفحة الإعلانات.': 'Track views and completions from the campaigns page.',
  'ملخص الإنفاق': 'Spend summary',
  'آخر ٧ أيام': 'Last 7 days',
  'آخر ٣٠ يومًا': 'Last 30 days',
  'عن الأسبوع الماضي': 'from last week',
  'متاح لتمويل الحملات': 'Available for campaign funding',
  'متاح لتمويل الحملات القادمة': 'Available for upcoming campaigns',
  'الإنفاق على الإعلانات': 'Ad spend',
  'منذ بداية الشهر': 'Since the start of the month',
  'أحدث إعلاناتك': 'Your latest campaigns',
  'راقب أداء المحتوى المنشور مؤخراً': 'Track recently published content',
  'مقارنة المشاهدات المكتملة بالأسبوع السابق': 'Completed views compared with the previous week',
  'معدل التحويل': 'Conversion rate',
  'الرصيد الذي يمكنك استخدامه لتمويل إعلاناتك. ستظهر الإيداعات بعد التحقق التلقائي.': 'The balance available to fund your campaigns. Deposits appear after automatic verification.',
  'مهام Telegram': 'Telegram tasks',
  'مهام TikTok': 'TikTok tasks',
  'VidReward · المشاهدة': 'VidReward · Watch',
  'مساحة الربح / Telegram': 'Earning space / Telegram',
  'مساحة الربح / TikTok': 'Earning space / TikTok',
  'انضم إلى القناة، ثم تحقّق تلقائيًا من اشتراكك.': 'Join the channel, then automatically verify your membership.',
  'تابع الحساب وارفع لقطة شاشة واضحة لإثبات المتابعة.': 'Follow the account and upload a clear screenshot as proof.',
  'لا توجد مهام متاحة حاليًا. ستظهر المهام الحقيقية هنا فور إضافتها.': 'No tasks are available right now. Real tasks will appear here as soon as they are added.',
  'تعذر إنشاء الفاتورة. حاول مرة أخرى.': 'Could not create the invoice. Please try again.',
  'هناك حملة تنتظر تأكيد صلاحيات البوت قبل ظهورها للمهام.': 'A campaign is waiting for the bot permissions to be verified before it appears here.',
  'قناة Telegram': 'Telegram channel',
  'حساب TikTok': 'TikTok account',
  'اشتراك': 'Join',
  'متابعة': 'Follow',
  'هدف القناة': 'Channel goal',
  'هدف المتابعة': 'Follower goal',
  'لكل انضمام': 'per join',
  'لكل متابعة': 'per follow',
  'انضم إلى القناة': 'Join channel',
  'تحقق من الاشتراك': 'Verify membership',
  'جارٍ التحقق…': 'Verifying…',
  'تم التحقق': 'Verified',
  'عدت من القناة؟ اضغط «تحقق من الاشتراك» للتأكد تلقائيًا.': 'Back from the channel? Tap “Verify membership” to check automatically.',
  'يتم التحقق من العضوية عبر بوت القناة؛ العودة وحدها لا تحتسب المهمة.': 'Membership is verified by the channel bot; returning alone does not complete the task.',
  'تم التحقق من اشتراكك عبر Telegram.': 'Your Telegram membership has been verified.',
  'لم يظهر اشتراكك بعد. انضم إلى القناة ثم أعد التحقق.': 'Your membership has not appeared yet. Join the channel, then verify again.',
  'افتح التطبيق من Telegram للتحقق الآلي من العضوية.': 'Open the app from Telegram to verify your membership automatically.',
  'تعذر التحقق الآن. حاول مرة أخرى.': 'Verification failed. Please try again.',
  'أُرسل الإثبات للمراجعة اليدوية.': 'Your proof was sent for manual review.',
  'وصل الإثبات، وسيُراجع قبل اعتماد المكافأة.': 'Your proof was received and will be reviewed before the reward is approved.',
  'افتح حساب TikTok': 'Open TikTok account',
  'تابع الحساب ثم التقط صورة تظهر اسم الحساب بوضوح.': 'Follow the account, then take a screenshot that clearly shows its name.',
  'اختر صورة الإثبات': 'Choose proof image',
  'تم اختيار صورة الإثبات': 'Proof image selected',
  'أرسل الإثبات للمراجعة': 'Submit proof for review',
  'معاينة صورة الإثبات': 'Proof image preview',
  'حجم الإثبات يجب أن يكون أقل من 2 ميغابايت.': 'Proof image must be smaller than 2 MB.',
  'حجم الصورة يجب أن يكون أقل من 2 ميغابايت.': 'Image must be smaller than 2 MB.',
  'معاينة صورة الحملة': 'Campaign image preview',
  'تعذر التحقق. تأكد من إضافة البوت مشرفًا ثم حاول مجددًا.': 'Verification failed. Make sure the bot is a channel administrator, then try again.',
  'نشر إعلان / Telegram': 'Publish ad / Telegram',
  'نشر إعلان / TikTok': 'Publish ad / TikTok',
  'نمّ قناتك على Telegram': 'Grow your Telegram channel',
  'اجذب متابعين جدد على TikTok': 'Attract new TikTok followers',
  'أدخل رابط القناة وصورة الإعلان واختر عدد المشتركين.': 'Enter your channel link and ad image, then choose the subscriber target.',
  'أدخل رابط الحساب وصورة الإعلان واختر عدد المتابعين.': 'Enter your account link and ad image, then choose the follower target.',
  'عنوان الحملة': 'Campaign title',
  'مثال: انضم إلى قناتنا التقنية': 'Example: Join our tech channel',
  'مثال: تابع محتوى التصميم اليومي': 'Example: Follow our daily design content',
  'رابط القناة': 'Channel link',
  'رابط حساب TikTok': 'TikTok account link',
  'صورة الحملة': 'Campaign image',
  'اختر صورة تظهر للمستخدمين في بطاقة المهمة': 'Choose an image to show on the task card',
  'إزالة الصورة': 'Remove image',
  'باقة المشتركين': 'Subscriber package',
  'باقة المتابعين': 'Follower package',
  'اختر الباقة المناسبة لحملتك.': 'Choose the right package for your campaign.',
  'تحقق تلقائي من البوت': 'Automatic bot verification',
  'جارٍ التحقق من البوت وصلاحياته على القناة…': 'Checking the bot and its channel permissions…',
  'أدخل رابط القناة؛ سيتحقق الخادم من أن البوت مضبوط ومشرف فيها.': 'Enter a channel link; the server will check that the bot is configured and is an administrator.',
  'يُحفظ توكن البوت على الخادم في TELEGRAM_BOT_TOKEN ولا يُرسل إلى المتصفح.': 'The bot token stays on the server in TELEGRAM_BOT_TOKEN and is never sent to the browser.',
  'إعادة التحقق': 'Retry verification',
  'إعداد البوت مطلوب قبل تفعيل الحملة': 'Bot setup is required before the campaign can go live',
  'مستخدم حقيقي سيتابع الحساب ويرسل إثباتًا بصورة شاشة. الحسابات المكررة ممنوعة، وسيُراجع إثبات المتابعة يدويًا قبل اعتماد المكافأة.': 'A real user must follow the account and submit a screenshot. Duplicate accounts are not allowed, and proof is reviewed manually before rewards are approved.',
  'ميزانية الحملة': 'Campaign budget',
  'معاينة مباشرة': 'Live preview',
  'هكذا ستظهر الحملة في قائمة المهام.': 'This is how the campaign will look in the task list.',
  'عنوان القناة': 'Channel title',
  'معاينة': 'Preview',
  'مشترك': 'subscriber',
  'متابع': 'follower',
  'التحقق غير مفعّل بعد. أضف TELEGRAM_BOT_TOKEN إلى أسرار الخادم.': 'Verification is not enabled yet. Add TELEGRAM_BOT_TOKEN to the server secrets.',
  'لم يقبل Telegram توكن البوت المضبوط على الخادم. راجع TELEGRAM_BOT_TOKEN.': 'Telegram rejected the bot token configured on the server. Check TELEGRAM_BOT_TOKEN.',
  'لم يعثر Telegram على القناة. استخدم رابط قناة عامة وأضف البوت إليها مشرفًا.': 'Telegram could not find the channel. Use a public channel link and add the bot as an administrator.',
  'تعذر التواصل مع Telegram. تحقق من التوكن ورابط القناة وصلاحيات البوت ثم أعد المحاولة.': 'Could not reach Telegram. Check the token, channel link, and bot permissions, then try again.',
  'أدخل رابط قناة Telegram عامة مثل https://t.me/yourchannel.': 'Enter a public Telegram channel link such as https://t.me/yourchannel.',
  'أضف البوت مشرفًا في القناة حتى يتمكن Telegram من التحقق من الاشتراكات.': 'Add the bot as a channel administrator so Telegram can verify memberships.',
  'تعذر التحقق من جلسة Telegram. أعد فتح التطبيق من Telegram ثم حاول مجددًا.': 'Could not verify your Telegram session. Reopen the app from Telegram and try again.',
  'استخدم طلب POST.': 'Use a POST request.',
  'نوع التحقق غير صالح.': 'Invalid verification action.',
  'تأكد من إضافة البوت مشرفًا ثم حاول مجددًا.': 'Make sure the bot is an administrator, then try again.',
  'تعذر تأكيد صلاحيات البوت على القناة.': 'Could not verify the bot’s permissions on the channel.',
};

const dynamicTranslations: Array<[RegExp, (match: RegExpExecArray) => string]> = [
  [/^تم التحقق من @(.+) كمشرف على (.+)\.$/, (match) => `Verified @${match[1]} as an administrator of ${match[2]}.`],
  [/^(\d+) ث$/, (match) => `${match[1]} sec`],
  [/^(\d+) ثانية$/, (match) => `${match[1]} seconds`],
  [/^فيديو (\d+)$/, (match) => `Video ${match[1]}`],
  [/^ادفع (.+) دولار عبر Telegram Stars$/, (match) => `Pay ${match[1]} USD with Stars`],
  [/^ادفع (.+) دولار عبر Stars$/, (match) => `Pay ${match[1]} USD with Stars`],
  [/^أرسل (.+) USDT إلى العنوان التالي$/, (match) => `Send ${match[1]} USDT to this address`],
  [/^في انتظار تأكيد الدفع · تنتهي خلال (.+)$/, (match) => `Awaiting payment confirmation · expires in ${match[1]}`],
  [/^تم تأكيد دفع Telegram Stars وإضافة الإيداع\.$/, () => 'Stars payment confirmed and deposit added.'],
  [/^انتهت الفاتورة قبل وصول الدفع\.$/, () => 'The invoice expired before payment arrived.'],
  [/^اضغط زر الدفع أسفل الفاتورة لإكمال الدفع داخل Telegram\.$/, () => 'Use the payment button below to complete payment in Telegram.'],
  [/^كل 1 دولار = 100 نجمة\. سيدفع المستخدم (.+) نجمة عبر Telegram\.$/, (match) => `1 USD = 100 Stars. You will pay ${match[1]} Stars through Telegram.`],
  [/^المعرّف الداخلي (.+) · Memo \/ Tag (.+)$/, (match) => `Internal ID ${match[1]} · Memo / Tag ${match[2]}`],
  [/^تمت إضافة (.+) USDT إلى رصيد المعلن\.$/, (match) => `${match[1]} USDT was added to the advertiser balance.`],
  [/^تم إنشاء طلب السحب بقيمة (.+) USDT\. الحالة: قيد المعالجة\.$/, (match) => `Withdrawal request for ${match[1]} USDT created. Status: processing.`],
  [/^تم إرسال طلب السحب$/, () => 'Withdrawal request sent'],
  [/^جاري إنشاء الفاتورة\.\.\.$/, () => 'Creating invoice...'],
  [/^المتاح: (.+)$/, (match) => `Available: ${match[1]}`],
  [/^(\d+) فيديو متاح$/, (match) => `${match[1]} video available`],
  [/^(\d+) فيديو متاح الآن$/, (match) => `${match[1]} videos available now`],
  [/^عرض (\d+) من (\d+) فيديوهات$/, (match) => `Showing ${match[1]} of ${match[2]} videos`],
  [/^(\d+) عمليات$/, (match) => `${match[1]} transactions`],
  [/^(\d+) طلبات$/, (match) => `${match[1]} requests`],
  [/^حساب (.+)$/, (match) => `Account ${match[1]}`],
  [/^صورة إثبات (\d+)$/, (match) => `Proof image ${match[1]}`],
  [/^حذف صورة إثبات (\d+)$/, (match) => `Delete proof image ${match[1]}`],
  [/^أضيف الطلب (.+) إلى سجل السحب بحالة قيد المعالجة\.$/, (match) => `Withdrawal request ${match[1]} was added to history with a processing status.`],
  [/^أضيفت (.+) إلى رصيدك بعد إكمال المدة المطلوبة\.$/, (match) => `${match[1]} was added to your balance after completing the required duration.`],
  [/^تمت إضافة (.+) USDT إلى رصيد المعلن\.$/, (match) => `${match[1]} USDT was added to the advertiser balance.`],
  [/^تم حفظ تقدم المشاهدة\. ارجع وأكمل الوقت المطلوب لاستلام المكافأة\.$/, () => 'Your watch progress was saved. Return and finish the required time to receive the reward.'],
  [/^تمت استعادة تقدم المشاهدة دون مكافأة\. أكمل المدة المطلوبة ثم تحقق\.$/, () => 'Viewing progress was restored without a reward. Complete the required duration, then verify.'],
  [/^لم يصل تحويل مؤكد قبل انتهاء مدة الفاتورة\.$/, () => 'No confirmed transfer arrived before the invoice expired.'],
];

const fragmentTranslations: Record<string, string> = {
  'إدارة الإعلانات': 'Ad management',
  'نشر إعلان /': 'Publish ad /',
  'رابط ': 'Link ',
  'القناة': 'channel',
  'باقة ': 'Package ',
  'المشتركين': 'subscribers',
  'المتابعين': 'followers',
  'فيديو ': 'Video ',
  'صباح الخير': 'Good morning',
  'زائر': 'Guest',
  'محمد': 'Mohammed',
  'محمد العتيبي': 'Mohammed Alotaibi',
  'سارة العتيبي': 'Sarah Alotaibi',
  'محمود ناصر': 'Mahmoud Nasser',
  'نوف الحربي': 'Nouf Alharbi',
  'ستوديو عدسة': 'Lens Studio',
  'كيف صنعت أول منتج رقمي لي؟': 'How I built my first digital product',
  'جولة صباحية في استوديو التصميم': 'A morning tour of a design studio',
  'ثلاث أفكار لتطوير عاداتك': 'Three ideas for better habits',
  'دليل المبتدئين إلى التصوير بالهاتف': 'A beginner guide to phone photography',
  'منذ يومين': '2 days ago',
  'منذ 4 أيام': '4 days ago',
  'منذ أسبوع': '1 week ago',
  'منذ 9 أيام': '9 days ago',
  'قناة أخبار التقنية العربية': 'Arabic tech news channel',
  'مجتمع المبدعين الرقميين': 'Digital creators community',
  'اكتشف حساب صناع المحتوى': 'Discover a creator account',
  'تابع أحدث المقاطع القصيرة': 'Follow the latest short videos',
  'مشترك': 'subscriber',
  'متابع': 'follower',
  'معاينة': 'Preview',
  'مثال': 'Example',
  'انضم': 'Join',
  'تحقق': 'Verify',
  'تحقق…': 'Verify…',
  'الآن': 'Now',
  'اليوم، 10:12 ص': 'Today, 10:12 AM',
  'أمس، 08:20 م': 'Yesterday, 08:20 PM',
  '18 سبتمبر، 04:36 م': 'Sep 18, 04:36 PM',
  '14 سبتمبر، 01:05 م': 'Sep 14, 01:05 PM',
  '10 سبتمبر، 11:40 ص': 'Sep 10, 11:40 AM',
  '10 ثوانٍ': '10 seconds',
  '20 ثانية': '20 seconds',
  '40 ثانية': '40 seconds',
  '80 ثانية': '80 seconds',
  'مساحة الربح': 'Earning space',
  'إرشادات المشاهدة': 'Watch guidance',
  'إغلاق التنبيه': 'Dismiss notification',
  'إغلاق المشاهدة': 'Close watch session',
  'إغلاق خلفية القائمة': 'Close menu backdrop',
  'إعلاناتي': 'My campaigns',
  'إعلان جديد': 'New campaign',
  'إضافة إعلان جديد': 'Add new campaign',
  'أضف إعلان جديد': 'Add new campaign',
  'أضف إعلاناً جديداً وحدد ميزانيته.': 'Add a new campaign and set its budget.',
  'أضف إعلانك الأول': 'Add your first campaign',
  'أضف إعلان الآن': 'Add campaign now',
  'إجمالي المشاهدات': 'Total views',
  'إجمالي الإنفاق الإعلاني': 'Total ad spend',
  'إجمالي الإنفاق': 'Total spend',
  'مشاهدون جدد': 'New viewers',
  'متوسط الإكمال': 'Average completion',
  'رصيد المعلن': 'Advertiser balance',
  'رصيد الإعلانات': 'Campaign balance',
  'متاح لتمويل الحملات': 'Available for campaign funding',
  'متاح لتمويل الحملات القادمة': 'Available for upcoming campaigns',
  'الإنفاق على الإعلانات': 'Ad spend',
  'منذ بداية الشهر': 'Since the start of the month',
  'أحدث إعلاناتك': 'Your latest campaigns',
  'راقب أداء المحتوى المنشور مؤخراً': 'Track recently published content',
  'الأداء هذا الشهر': 'Performance this month',
  'أداء هذا الشهر': 'This month’s performance',
  'خطواتك التالية': 'Your next steps',
  'أكمل هذه الخطوات لتحصل على أفضل نتيجة.': 'Complete these steps for the best result.',
  'ملخص الإنفاق': 'Spend summary',
  'إكمالات الفيديو': 'Video completions',
  'معدل التحويل': 'Conversion rate',
  'عرض الكل': 'View all',
  'الكل': 'All',
  'نشطة': 'Active',
  'مسودات': 'Drafts',
  'نشط': 'Active',
  'مسودة': 'Draft',
  'مكتمل': 'Completed',
  'فيديوهات متاحة': 'Available videos',
  'إجمالي المكافآت': 'Total rewards',
  'رصيدك القابل للسحب': 'Withdrawable balance',
  'اربح من وقتك': 'Earn from your time',
  'شاهد ما تحب،': 'Watch what you love,',
  'واكسب مقابل وقتك.': 'and earn for your time.',
  'أكمل المدة المطلوبة، واحصل على رصيدك مباشرة. لا تعقيد، فقط محتوى يستحق وقتك.': 'Complete the required time and receive your balance directly. No complexity, just content worth your time.',
  'أرباح موثوقة': 'Trusted rewards',
  'مدد واضحة': 'Clear durations',
  'الفيديوهات المتاحة': 'Available videos',
  'كل مشاهدة مكتملة تضيف إلى رصيدك': 'Every completed view adds to your balance',
  'فيديو متاح الآن': 'video available now',
  'لا توجد فيديوهات جديدة الآن': 'No new videos right now',
  'ستظهر هنا الفيديوهات التي لم تشاهدها بعد.': 'Videos you have not watched yet will appear here.',
  'الفيديوهات الجديدة للمشاهدة حاليًا.': 'new videos available to watch.',
  'أنت في صفحة المشاهدة': 'You are on the watch page',
  'اختر فيديو لبدء جلسة مشاهدة موثقة': 'Choose a video to start a verified watch session',
  'آمنة': 'Secure',
  'شاهد واربح من المتصفح': 'Watch and earn in your browser',
  'مشغلات YouTube لا تظهر داخل Telegram. افتح صفحة المشاهدة في المتصفح لمشاهدة الفيديوهات مباشرةً دون قوائم التطبيق.': 'YouTube players are not shown inside Telegram. Open the watch page in your browser to watch videos directly.',
  'اذهب للمتصفح للمشاهدة والربح': 'Open browser to watch and earn',
  'لا توجد فيديوهات جديدة للمشاهدة حاليًا.': 'No new videos are available right now.',
  'ستفتح صفحة مشاهدة مستقلة تعرض الفيديو المختار فقط.': 'A dedicated watch page will open with only the selected video.',
  'سحب الأرباح': 'Withdraw earnings',
  'اختر Binance ID أو محفظة Web3 لاستلام أرباحك، ثم أرسل الطلب للمراجعة.': 'Choose a Binance ID or Web3 wallet for your earnings, then submit the request for review.',
  'الحد الأدنى للسحب 1 USDT. يتم خصم الرصيد عند إرسال الطلب للمراجعة.': 'The minimum withdrawal is 1 USDT. Your balance is deducted when the request is submitted.',
  'تحويل آمن': 'Secure transfer',
  'تحويلات Binance سريعة وواضحة': 'Fast, clear Binance transfers',
  'يتم حفظ الطلب في سجل السحب بحالة قيد المعالجة.': 'The request is saved in withdrawal history as processing.',
  'ستظهر العملية في سجل السحب بحالة قيد المعالجة، ولا يمكن إلغاؤها بعد بدء التحويل.': 'The transaction will appear in withdrawal history as processing and cannot be cancelled once transfer begins.',
  'سجل الإيداع': 'Deposit history',
  'سجل السحب': 'Withdrawal history',
  'تابع عمليات تمويل الإعلانات بسرعة ووضوح.': 'Track campaign funding quickly and clearly.',
  'كل طلبات سحب الأرباح في عرض سريع ومنظم.': 'All earnings withdrawal requests in one organized view.',
  'المبلغ · الطريقة · الوجهة · الحالة': 'Amount · method · destination · status',
  'طلبات السحب': 'Withdrawal requests',
  'ستظهر هنا كل فاتورة تمويل مع طريقة الدفع وحالة التحقق.': 'Every funding invoice appears here with its method and verification status.',
  'ستظهر هنا طلبات السحب مع وجهتها وحالة التحويل.': 'Withdrawal requests appear here with their destination and transfer status.',
  'نشر إعلان / إعلان جديد': 'Publish ad / New campaign',
  'انشر إعلانك': 'Publish your campaign',
  'تفاصيل الفيديو': 'Video details',
  'أخبر المشاهدين لماذا يستحق هذا الفيديو وقتهم.': 'Tell viewers why this video is worth their time.',
  'عنوان الفيديو': 'Video title',
  '12 حرفًا كحد أقصى': '12 characters maximum',
  'رابط الفيديو': 'Video link',
  'المدة الإلزامية للمشاهدة': 'Required watch duration',
  'اختر الوقت الذي سيكمله المشاهد قبل احتساب المكافأة.': 'Choose the time viewers must complete before the reward is counted.',
  'تكلفة الألف مشاهدة (CPM)': 'Cost per thousand views (CPM)',
  'كلما زادت المدة،': 'The longer the duration,',
  'زادت جودة التفاعل': 'the stronger the engagement',
  'نشر الإعلان': 'Publish campaign',
  'المعاينة المباشرة': 'Live preview',
  'هكذا سيظهر الفيديو للمشاهدين.': 'This is how the video will appear to viewers.',
  'مباشر': 'Live',
  'ستظهر المعاينة هنا': 'Preview will appear here',
  'عنوان الفيديو سيظهر هنا': 'Video title will appear here',
  'روابط مدعومة': 'Supported links',
  'يمكنك استخدام روابط YouTube أو أي رابط فيديو مباشر قابل للتشغيل.': 'You can use YouTube links or any playable direct video link.',
  'تم النشر بنجاح': 'Published successfully',
  'فيديوك جاهز للوصول إلى جمهور جديد': 'Your video is ready to reach a new audience',
  'أصبح الفيديو نشطاً الآن. سيظهر للمشاهدين الذين يبحثون عن محتوى جديد مع مكافآت عادلة.': 'Your video is active now and will appear to viewers looking for fresh content with fair rewards.',
  'العودة إلى لوحة التحكم': 'Back to dashboard',
  'إضافة إعلان آخر': 'Add another campaign',
  'المكافأة المتوقعة': 'Expected reward',
  'حالة المشاهدة': 'Watch status',
  'افتح الفيديو أولاً': 'Open the video first',
  'الفيديو مفتوح — الوقت يُحتسب': 'Video open — time is counting',
  'اكتملت المدة — جاهز للتحقق': 'Duration complete — ready to verify',
  'المدة غير مكتملة': 'Duration incomplete',
  'تحقق بعد إكمال مدة المشاهدة': 'Verify after completing the watch duration',
  'لم تكتمل المدة بعد. ارجع إلى الفيديو وأكمل الوقت المطلوب؛ لن تُصرف المكافأة قبل إكماله.': 'The duration is not complete. Return to the video and finish the required time; the reward is not released before completion.',
  'يُحتسب الوقت أثناء وجود التطبيق بالخلفية، وتُصرف المكافأة بعد العودة والتحقق.': 'Time counts while the app is in the background; the reward is released after you return and verify.',
  'أحسنت، تمت المشاهدة': 'Great, viewing completed',
  'أضيفت الأرباح إلى رصيدك بنجاح.': 'The reward was added to your balance.',
  'معاينة الفيديو': 'Video preview',
  'المدة المطلوبة': 'Required duration',
  'سيتم احتساب المكافأة بعد إكمال المشاهدة دون تخطي.': 'The reward is counted after completing the view without skipping.',
  'إجمالي العمليات': 'Total transactions',
  'الإيداعات المكتملة': 'Completed deposits',
  'قيد المراجعة': 'Under review',
  'تم تحويله': 'Transferred',
  'تم إرسال طلب السحب': 'Withdrawal request sent',
  'تم نشر الإعلان': 'Campaign published',
  'إعلان غير مكتمل': 'Campaign incomplete',
  'لا توجد إعلانات هنا بعد': 'No campaigns here yet',
  'ابدأ بإضافة إعلان جديد وامنح المشاهدين تجربة تستحق وقتهم.': 'Add a campaign and give viewers an experience worth their time.',
  'إضافة أول إعلان': 'Add first campaign',
  'عرض': 'Showing',
  'فيديوهات': 'videos',
  'فيديو': 'Video',
  'لكل إكمال': 'per completion',
  'المتاح:': 'Available:',
  'مثال: كيف تبدأ مشروعك من الصفر؟': 'Example: How do you start a business from scratch?',
  'مثال: 782946315': 'Example: 782946315',
  'أدخل Binance ID رقميًا فقط (3 إلى 20 رقمًا).': 'Enter a numeric Binance ID only (3 to 20 digits).',
  'أدخل عنوان Polygon صحيحاً مكوناً من 42 رمزاً.': 'Enter a valid 42-character Polygon address.',
  'نسخ وجهة الإيداع': 'Copy deposit destination',
  'نسخ Memo Tag': 'Copy memo tag',
  'نسخ ': 'Copy ',
  'الوجهة · Binance ID': 'Destination · Binance ID',
  'نوع Memo': 'Memo type',
  'TXID الشبكة': 'Network TXID',
  'بعد التأكيد': 'After confirmation',
  'مشاهدة الفيديو': 'Watch video',
  'صفحة فيديو مستقلة للمتصفح': 'Standalone browser video page',
  'تعذّر العثور على فيديو YouTube': 'Could not find the YouTube video',
  'ارجع إلى VidReward واختر فيديو YouTube نشطًا ثم افتحه في المتصفح.': 'Return to VidReward, choose an active YouTube video, and open it in the browser.',
  'المكافأة المعروضة:': 'Displayed reward:',
  'فتح في YouTube': 'Open in YouTube',
  'يمكنك مشاهدة هذا الفيديو هنا مباشرةً. بيانات Telegram المعروضة في الصفحة للتعريف فقط، ولا تُستخدم لتأكيد الهوية أو صرف الأرباح.': 'You can watch this video here directly. Telegram details are shown for identification only and are not used to verify identity or release rewards.',
  'محفظة Binance': 'Binance wallet',
  'رصيد بالدولار': 'Dollar balance',
  'نظام النشر': 'Publishing system',
  'المتجر': 'Store',
  'أكمل المشاهدة وأضف الأرباح إلى رصيدك.': 'Complete the viewing and add the rewards to your balance.',
  'خيارات الإعلان': 'Campaign options',
  'هذه لمحة سريعة عن أثر إعلاناتك اليوم.': 'Here is a quick look at your campaign impact today.',
  'ملخص أرباح المشاهدة': 'Viewing rewards summary',
  'بصراحة تجربة VidReward عجبتني 😄 بدأت أشاهد فيديوهات قصيرة في وقت فراغي، وكل مشاهدة مكتملة تضيف لي مكافأة على رصيدي 💸': 'Honestly, I have been enjoying VidReward 😄 I started watching short videos in my free time, and every completed view adds a reward to my balance 💸',
  'والأجمل أنني أربح 20% من أرباح أي شخص يدخل عن طريق رابط الإحالة الخاص بي. إذا تحب تجربها وتربح من وقتك، ادخل من هنا 👇': 'Even better, I earn 20% of the rewards of anyone who joins through my referral link. If you want to try it and earn from your time, join here 👇',
  'بانتظار مراجعة فريق الإدارة': 'Waiting for the admin team review',
  'تمت الموافقة': 'Approved',
  'تم اعتماد المهمة وإضافة المكافأة': 'Task approved and reward added',
  'تحتاج إلى تعديل': 'Needs changes',
  'راجع الإثبات وأرسله مرة أخرى': 'Review the proof and submit it again',
  'مساحة المشاركة': 'Sharing space',
  'انشر تجربتك، استخدم رابطك الشخصي، واحصل على مكافأتك اليومية بالإضافة إلى 20% من أرباح المستخدمين الذين دعوتهم.': 'Share your experience, use your personal link, and earn your daily reward plus 20% of the rewards earned by users you invited.',
  'المكافأة اليومية': 'Daily reward',
  'متاحة اليوم': 'Available today',
  'مهمتك اليوم': 'Your task today',
  'أكمل خطوات بسيطة لاستلام المكافأة': 'Complete a few simple steps to claim the reward',
  'إثباتات النشر اليوم': 'Today’s publishing proofs',
  'ارفع صورًا من أي منصة نشرت فيها، حتى 5 صور في طلب واحد.': 'Upload images from any platform where you published, up to 5 images in one request.',
  'دليل سريع': 'Quick guide',
  'كيف تحصل على المكافأة؟': 'How do you get the reward?',
  'انسخ المنشور والرابط، انشرهما في مكان مناسب، ثم أرفق صورًا واضحة من النشر ليتم التحقق من المهمة.': 'Copy the post and link, share them in a suitable place, then attach clear proof images so the task can be verified.',
  'انسخ': 'Copy',
  'المنشور والرابط': 'the post and link',
  'انشر': 'Share',
  'في مجتمع مناسب': 'in a suitable community',
  'أثبت': 'Prove it',
  'وأرسل للمراجعة': 'and submit for review',
  'برنامج الإحالة': 'Referral program',
  'اربح من كل مستخدم يدخل من رابطك': 'Earn from every user who joins through your link',
  'كل مستخدم جديد يسجل عبر رابط الإحالة الخاص بك يمنحك 20% من أرباحه وفق نظام VidReward. شارك الرابط مع أصدقائك ومجتمعاتك وتابع نتيجتك هنا.': 'Every new user who registers through your referral link gives you 20% of their rewards through VidReward. Share the link with friends and communities and track your results here.',
  'نسبة الإحالة': 'Referral rate',
  'المستخدمون المدعوون': 'Invited users',
  'ربح الإحالات': 'Referral earnings',
  'رابط الإحالة الخاص بك': 'Your referral link',
  'تم نسخ الرابط': 'Link copied',
  'نسخ الرابط': 'Copy link',
  'منشور ترويجي جاهز': 'Ready promotional post',
  'نص بسيط وطبيعي للمشاركة مع رابطك المباشر': 'A simple, natural post to share with your direct link',
  'تم النسخ': 'Copied',
  'نسخ المنشور': 'Copy post',
  'صور إثباتات': 'Proof images',
  'اجمع صور Telegram وFacebook وأي منصة أخرى في طلب واحد': 'Collect Telegram, Facebook, and any other platform images in one request',
  'أضف صور إثباتات النشر': 'Add publishing proof images',
  'يمكنك إضافة حتى 5 صور واضحة من نفس المهمة.': 'You can add up to 5 clear images from the same task.',
  'إضافة صورة': 'Add image',
  'صور الإثبات المضافة': 'Added proof images',
  'لم تتم إضافة صور بعد — ارفع لقطة شاشة يظهر فيها المنشور بوضوح.': 'No images added yet — upload a screenshot that clearly shows the post.',
  'إرسال للمراجعة': 'Submit for review',
  'حالة المهمة الحالية': 'Current task status',
  'سجل المهام': 'Task history',
  'آخر عمليات النشر التجريبية': 'Latest test publishing activity',
  'نشر تجريبي': 'Test publishing',
  'جلسة مشاهدة موثقة': 'Verified viewing session',
  'افتح الفيديو على YouTube ثم عد إلى هنا لإكمال التحقق.': 'Open the video on YouTube, then return here to complete verification.',
  'مشاهدة فيديو آخر': 'Watch another video',
  'تقدم المشاهدة': 'Viewing progress',
  'العودة': 'Back',
  'الرصيد الذي يمكنك استخدامه لتمويل إعلاناتك. ستظهر الإيداعات بعد التحقق التلقائي.': 'The balance available to fund your campaigns. Deposits appear after automatic verification.',
  'مساحة الربح / السحب': 'Earning space / Withdrawal',
  'الرصيد المتاح': 'Available balance',
  'أرسل الأرباح إلى Binance ID مباشرة دون استخدام عنوان محفظة.': 'Send earnings directly to a Binance ID without using a wallet address.',
  'استخدم عنوانًا صحيحًا على شبكة Polygon (USDT).': 'Use a valid address on the Polygon network (USDT).',
  'بيانات الاستلام': 'Receiving details',
  'المبلغ (USDT)': 'Amount (USDT)',
  'راجع البيانات قبل الإرسال': 'Review the details before submitting',
  'إرسال طلب السحب': 'Submit withdrawal request',
  'عمليات الإيداع': 'Deposit transactions',
  'لا توجد عمليات إيداع بعد': 'No deposit transactions yet',
  'مساحة الربح / سجل السحب': 'Earning space / Withdrawal history',
  'لا توجد طلبات سحب بعد': 'No withdrawal requests yet',
  'تم حفظ تقدم المشاهدة. ارجع وأكمل الوقت المطلوب لاستلام المكافأة.': 'Your watch progress was saved. Return and finish the required time to receive the reward.',
  'تمت استعادة تقدم المشاهدة دون مكافأة. أكمل المدة المطلوبة ثم تحقق.': 'Viewing progress was restored without a reward. Complete the required duration, then verify.',
  'أصبح الفيديو نشطًا ويمكن للمشاهدين اكتشافه الآن.': 'The video is active and viewers can discover it now.',
  'إدارة الإعلانات / سجل الإيداع': 'Ad management / Deposit history',
  'إيداع جديد': 'Make a deposit',
  'كل عمليات التمويل المسجلة': 'All recorded funding transactions',
  'كل طلبات السحب المسجلة': 'All recorded withdrawal requests',
  'المجموع المكتمل': 'Completed total',
  'بانتظار تحديث الحالة': 'Awaiting a status update',
  'ملخص السجل': 'History summary',
  'مكتملة': 'Completed',
  'أخرى': 'Other',
  'رتّب سجلك وابحث عن أي عملية بسهولة.': 'Filter your history and find any transaction quickly.',
  'سجل مالي': 'Financial records',
  'ابحث برقم العملية أو الوجهة': 'Search by transaction ID or destination',
  'فلترة حسب الحالة': 'Filter by status',
  'النتائج المعروضة': 'Results shown',
  'لا توجد نتائج مطابقة': 'No matching results',
  'جرّب البحث برقم مختلف أو اختر حالة أخرى.': 'Try a different ID or choose another status.',
  'عرض كل السجلات': 'Show all records',
  'ستظهر هنا فواتير التمويل مع طريقة الدفع وحالة التحقق.': 'Funding invoices will appear here with their payment method and verification status.',
  'ستظهر طلباتك هنا مع المبلغ والوجهة وحالة التحويل.': 'Your requests will appear here with the amount, destination, and transfer status.',
  'قد يستغرق تحديث حالة التحويل بضع دقائق بعد تأكيد الشبكة.': 'Transfer status can take a few minutes to update after network confirmation.',
  'صورة حملة': 'Campaign image',
  'ابدأ المهمة': 'Start task',
  'جارٍ التحقق من الاشتراك': 'Verifying membership',
  'نراجع عضويتك في القناة الآن.': 'We are checking your channel membership now.',
  'تعذر التحقق من الاشتراك': 'Could not verify membership',
  'تم فتح رابط القناة': 'Channel link opened',
  'عُد إلى التطبيق بعد الانضمام للتحقق من اشتراكك.': 'Return to the app after joining so we can verify your membership.',
  'تم إكمال مهمة القناة': 'Channel task completed',
  'تم التحقق من اشتراكك عبر Telegram وإكمال المهمة.': 'Your Telegram membership was verified and the task is complete.',
  'لم يكتمل التحقق': 'Verification incomplete',
  'العودة إلى مهام TikTok': 'Back to TikTok tasks',
  'حدث خطأ غير متوقع': 'An unexpected error occurred',
  'واجه هذا الجزء من التطبيق مشكلة. ما زالت بقية الأجزاء تعمل.': 'This part of the app ran into a problem. The rest of the app is still working.',
  'إعادة المحاولة': 'Try again',
};

// ترجمات إضافية للنصوص التي كانت ناقصة أو تظهر مختلطة (عربي/إنجليزي).
const extraExactTranslations: Record<string, string> = {
  'رسم توضيحي لأعمال الصيانة': 'Maintenance illustration',
  'تحديث مؤقت': 'Temporary update',
  'المنصة تحت الصيانة': 'The platform is under maintenance',
  'نعمل على تحسين الخدمة. بيانات حسابك محفوظة، وستعود المنصة للعمل فور انتهاء التحديث.': 'We are improving the service. Your account data is safe, and the platform will be back as soon as the update is finished.',
  'مرحبًا بعودتك': 'Welcome back',
  'كيف تريد استخدام VidReward؟': 'How do you want to use VidReward?',
  'اختر المسار المناسب لك.': 'Choose the path that suits you.',
  'ماذا تريد أن تفعل؟': 'What would you like to do?',
  'هل تريد إنشاء حملة أم متابعة الربح؟': 'Do you want to create a campaign or continue earning?',
  'للمشاهدين': 'For viewers',
  'أريد أن أربح': 'I want to earn',
  'أريد متابعة الربح': 'I want to keep earning',
  'شاهد فيديوهات الحملات أو أكمل المهام. اطّلع على الشروط والمكافأة قبل المشاركة.': 'Watch campaign videos or complete tasks. Review the terms and reward before taking part.',
  'ابدأ الربح': 'Start earning',
  'تابع الربح': 'Keep earning',
  'للمعلنين': 'For advertisers',
  'أريد نشر إعلان': 'I want to publish an ad',
  'أريد إنشاء حملة': 'I want to create a campaign',
  'أنشئ حملة فيديو أو مهمة اجتماعية، وحدد الميزانية والشروط قبل النشر.': 'Create a video campaign or a social task, and set the budget and terms before publishing.',
  'أنشئ حملة': 'Create a campaign',
  'تختلف الشروط والمكافآت حسب كل حملة.': 'Terms and rewards vary by campaign.',
  'موقوف': 'Paused',
  'بانتظار تحقق البوت': 'Awaiting bot verification',
  'يُحدَّد من إعدادات الخادم': 'Set from the server settings',
  'محظور': 'Banned',
  'المنصة': 'Platform',
  'الميزانية': 'Budget',
  'المدة': 'Duration',
  'المشاهدات المطلوبة': 'Requested views',
  'المشاهدات المنفذة': 'Delivered views',
  'المشتركون المستهدفون': 'Target subscribers',
  'المتابعون المستهدفون': 'Target followers',
  'انضموا': 'Joined',
  'أرسلوا إثباتًا': 'Submitted proof',
  'اكتملوا': 'Completed',
  'اعتُمدوا': 'Approved',
  'إيقاف مؤقت': 'Pause',
  'لا توجد صورة للحملة': 'No campaign image',
  'إلغاء': 'Cancel',
  'فتح رابط YouTube': 'Open YouTube link',
  'فتح قناة Telegram': 'Open Telegram channel',
  'فتح حساب TikTok': 'Open TikTok account',
  'استئناف': 'Resume',
  'معاينة فيديو الإعلان': 'Ad video preview',
  'تاريخ الإنشاء': 'Created on',
  'مكافأة المشاهد': 'Viewer reward',
  'أداء حملة القناة': 'Channel campaign performance',
  'أداء حملة المتابعين': 'Followers campaign performance',
  'تم الحفظ': 'Saved',
  'حفظ التغييرات': 'Save changes',
  'لا تتوفر معاينة لهذا الفيديو': 'No preview is available for this video',
  'إعدادات المشاهدة': 'Viewing settings',
  'الإعدادات التي اخترتها عند إنشاء الإعلان.': 'The settings you chose when creating the ad.',
  'المصروف حتى الآن': 'Spent so far',
  'الباقة التي اخترتها عند إنشاء الإعلان.': 'The package you chose when creating the ad.',
  'لن يظهر الإعلان للمستخدمين حتى يُضاف البوت مشرفًا على القناة ويتم التحقق منه.': 'The ad will not appear to users until the bot is added as a channel administrator and verified.',
  'حذف الإعلان؟': 'Delete this ad?',
  'سيُحذف الإعلان من قائمتك ولا يمكن التراجع عن ذلك.': 'The ad will be removed from your list. This cannot be undone.',
  'حذف الإعلان': 'Delete ad',
  'اليوم': 'Today',
  'أكمل وقت التصفح واحصل على مكافأتك.': 'Finish the browsing time to get your reward.',
  'تهانينا، لقد أكملت عملية التصفح': 'Congratulations, you completed the browsing task',
  'استلام المكافأة': 'Claim reward',
  'لا توجد أكواد بانر مفعّلة حاليًا.': 'There are no active banner codes right now.',
  'جارٍ تسجيل المكافأة…': 'Recording your reward…',
  'شاهد': 'Watch',
  'ابدأ التصفح': 'Start browsing',
  'يتجدد يومياً': 'Renews daily',
  'اكتملت اليوم': 'Completed today',
  'إعلانات Adsterra و Monetag': 'Adsterra and Monetag ads',
  'شاهد الإعلان واحصل على مكافأتك.': 'Watch the ad to get your reward.',
  'أكمل جلسة الإعلان لتحصل على مكافأة تُضاف إلى رصيدك بعد تسجيلها على الخادم.': 'Complete the ad session to earn a reward that is added to your balance once the server records it.',
  'تعذر تسجيل المكافأة. تحقق من اتصالك ثم حاول مجددًا.': 'Could not record the reward. Check your connection and try again.',
  'الحد اليومي': 'Daily limit',
  'اكتمل الإعلانان، لكن الحد اليومي استُخدم قبل تسجيل المكافأة.': 'Both ads were completed, but the daily limit was reached before the reward was recorded.',
  'تحميل Monetag': 'Loading Monetag',
  'لم يكتمل إعلان': 'Ad not completed',
  'لم يتم تحميل إعلان Monetag بعد. حاول مجددًا بعد قليل.': 'The Monetag ad has not loaded yet. Try again shortly.',
  'تعذر تشغيل الإعلان': 'Could not start the ad',
  'تأكد من فتح التطبيق داخل Telegram وحاول مجددًا.': 'Make sure you opened the app inside Telegram and try again.',
  'الإعلانات': 'Ads',
  'شاهد إعلانات مونيتاج': 'Watch Monetag ads',
  'غير مهيأ': 'Not configured',
  'تعذر نشر الحملة. حاول مرة أخرى.': 'Could not publish the campaign. Please try again.',
  'جارٍ النشر…': 'Publishing…',
  'جارٍ الإرسال…': 'Submitting…',
  'تفاصيل الحملة': 'Campaign details',
  'إجمالي ميزانية الحملة': 'Total campaign budget',
  'الإنفاق المحسوب حسب CPM': 'Spend calculated by CPM',
  'عدد الفيديوهات': 'Number of videos',
  'متوسط CPM': 'Average CPM',
  'عدد الحملات': 'Number of campaigns',
  'إجمالي الميزانية': 'Total budget',
  'الحملات النشطة': 'Active campaigns',
  'تصفية الإعلانات حسب المنصة': 'Filter ads by platform',
  'تفاصيل الإعلان': 'Ad details',
  'محسوب من المشاهدات وCPM': 'Calculated from views and CPM',
  'ميزانيات حملات هذه المنصة فقط': 'Budgets of this platform’s campaigns only',
  'تقدير التكلفة وفق CPM لكل فيديو': 'Estimated cost by CPM per video',
  'مجموع ميزانيات الحملات المعروضة': 'Total budget of the campaigns shown',
  'لا توجد بيانات إنفاق لهذه المنصة بعد.': 'No spending data for this platform yet.',
  'الأرقام التالية تخص هذه المنصة فقط.': 'The following figures are for this platform only.',
  'ملخص أداء حملاتك في مكان واحد.': 'A summary of your campaign performance in one place.',
  'هدف مشتركي Telegram': 'Telegram subscriber target',
  'هدف متابعي TikTok': 'TikTok follower target',
  'اختر ملف صورة صالحًا لإثبات المهمة.': 'Choose a valid image file as task proof.',
  'إثبات المتابعة': 'Follow proof',
  'إزالة صورة الإثبات': 'Remove proof image',
  'تابع الحساب، ثم التقط صورة تظهر اسم الحساب بوضوح لإثبات المهمة.': 'Follow the account, then take a screenshot that clearly shows the account name as proof.',
  'صورة الإثبات جاهزة': 'Proof image ready',
  'أرسل الإثبات للمراجعة': 'Submit proof for review',
  'تم التحقق من اشتراكك عبر Telegram وإكمال المهمة.': 'Your Telegram membership was verified and the task is complete.',
  'الإثبات قيد المراجعة': 'Proof under review',
  'قيد المراجعة': 'Under review',
  'وصل الإثبات، وسيُراجع قبل اعتماد المكافأة.': 'Your proof was received and will be reviewed before the reward is approved.',
  'تم اعتماد الإثبات': 'Proof approved',
  'تمت إضافة المكافأة إلى رصيدك.': 'The reward was added to your balance.',
  'تم رفض الإثبات': 'Proof rejected',
  'لم يُقبل الإثبات ولا يمكن إرسال إثبات آخر لهذه المهمة.': 'The proof was not accepted, and another proof cannot be submitted for this task.',
  'ابدأ': 'Start',
  'تعذر تحميل البيانات': 'Could not load data',
  'تعذر الاتصال بالخادم. أعد المحاولة بعد قليل.': 'Could not reach the server. Please try again shortly.',
  'تعذر فحص عضوية Telegram': 'Could not check Telegram membership',
  'لم يُعدّل الرصيد أو تُفتح المهام؛ سيُعاد التحقق عند فتح التطبيق مجددًا.': 'No balance was changed and no tasks were reopened; the check will run again the next time you open the app.',
  'أُعيد فتح مهام Telegram': 'Telegram tasks reopened',
  'تعذر فحص بعض القنوات': 'Could not check some channels',
  'لم يُخصم أي رصيد عن قناة لم يؤكد Telegram حالة عضويتها.': 'No balance was deducted for any channel whose membership Telegram could not confirm.',
  'عد إلى فيديو YouTube وأكمل المدة المطلوبة من البداية؛ تم تصفير عدّاد المشاهدة.': 'Return to the YouTube video and complete the required time from the start; the watch timer was reset.',
  'الإعلان غير مكتمل': 'Ad not completed',
  'تعذر بدء المهمة': 'Could not start the task',
  'لم يسجل الخادم بداية المشاهدة. أغلق الفيديو وافتحه مرة أخرى.': 'The server did not record the start of viewing. Close the video and open it again.',
  'لم يحفظ الخادم الإعلان. تحقق من الاتصال وحاول مرة أخرى.': 'The server did not save the ad. Check your connection and try again.',
  'تعذر نشر الإعلان': 'Could not publish the ad',
  'تم حذف الإعلان': 'Ad deleted',
  'تعذر حذف الإعلان': 'Could not delete the ad',
  'لم يحفظ الخادم الإعلان. تحقق من البيانات وحاول مرة أخرى.': 'The server did not save the ad. Check the details and try again.',
  'تعذر احتساب المهمة': 'Could not count the task',
  'لم يؤكد الخادم اكتمال المهمة. تأكد من إتمامها ثم حاول مرة أخرى.': 'The server did not confirm the task was completed. Make sure you finished it, then try again.',
  'تم إرسال صورة الإثبات للمراجعة اليدوية.': 'Your proof image was sent for manual review.',
  'تعذر إرسال الإثبات': 'Could not send the proof',
  'لم يستلم الخادم الإثبات. حاول مرة أخرى.': 'The server did not receive the proof. Please try again.',
  'تعذر إرسال طلب السحب': 'Could not submit the withdrawal request',
  'لم يقبل الخادم الطلب. تحقق من الرصيد والوجهة وحاول مرة أخرى.': 'The server did not accept the request. Check your balance and destination, then try again.',
  'تم استلام الدفع': 'Payment received',
  'تعذر احتساب المكافأة': 'Could not count the reward',
  'الإعلان غير موجود': 'Ad not found',
  'تم حذف هذا الإعلان مسبقًا.': 'This ad was already deleted.',
  'تعذر حفظ التعديل': 'Could not save the change',
  'لم يحفظ الخادم التعديل. حاول مرة أخرى.': 'The server did not save the change. Try again.',
  'تمت إزالة الإعلان من قائمتك.': 'The ad was removed from your list.',
  'لم يحذف الخادم الإعلان. حاول مرة أخرى.': 'The server did not delete the ad. Try again.',
  'لم يعد هذا الإعلان متاحًا (أُوقف أو حُذف). اختر فيديو آخر.': 'This ad is no longer available (paused or deleted). Pick another video.',
  'يوجد طلب نشر آخر قيد المعالجة. انتظر بضع ثوانٍ وتحقق من قائمة إعلاناتك قبل المحاولة مجددًا.': 'Another publish request is in progress. Wait a few seconds and check your ads list before trying again.',
  'تم نشر إعلان مطابق قبل لحظات ولم يُخصم رصيد إضافي. راجع قائمة إعلاناتك.': 'An identical ad was published moments ago and no extra balance was deducted. Check your ads list.',
  'لم يؤكد الخادم اكتمال المشاهدة. أكمل المدة كاملة ثم حاول مرة أخرى.': 'The server did not confirm the view was completed. Watch the full duration, then try again.',
  'رمز الحساب المحظور': 'Banned account code',
  'حالة الحساب': 'Account status',
  'تم حظر حسابك': 'Your account has been banned',
  'لا يمكنك استخدام المنصة حاليًا.': 'You cannot use the platform right now.',
  'تعذر تحميل الحد الأدنى للسحب من الخادم. أعد المحاولة لاحقًا.': 'Could not load the withdrawal minimum from the server. Please try again later.',
  'تعذر إرسال طلب السحب. تحقق من البيانات وحاول مجددًا.': 'Could not submit the withdrawal request. Check the details and try again.',
  'تعذر التحقق من طلب الحملة. حدّث الصفحة ثم أعد المحاولة.': 'Could not verify the campaign request. Refresh the page and try again.',
  'تعذر إكمال الطلب. أعد المحاولة باستخدام طلب جديد.': 'Could not complete the request. Try again with a new request.',
  'تم استخدام معرّف الطلب مع بيانات حملة مختلفة.': 'This request ID was used with different campaign details.',
  'رصيد المعلن غير كافٍ لنشر هذه الحملة. أضف رصيدًا ثم أعد المحاولة.': 'Your advertiser balance is not enough to publish this campaign. Add funds and try again.',
  'هذا الطلب قيد المعالجة بالفعل.': 'This request is already being processed.',
  'لم تكتمل المشاهدة بعد أو وصلت الحملة إلى عدد المشاهدات المطلوب.': 'The view is not complete yet, or the campaign reached its requested number of views.',
  'معتمد': 'Approved',
  'رابط القناة': 'Channel link',
  'رابط حساب TikTok': 'TikTok account link',
  'باقة المشتركين': 'Subscribers package',
  'باقة المتابعين': 'Followers package',
  'متابعون حقيقيون وتفاعل حقيقي؛ حساب فريد لكل مستخدم. تُراجع إثباتات المتابعة قبل احتساب المهمة، ويُمنع تكرار الحسابات أو التلاعب.': 'Real followers and real engagement; one unique account per user. Follow proofs are reviewed before a task is counted, and duplicate accounts or manipulation are not allowed.',
  'مشتركون حقيقيون ومتفاعلون، بحساب فريد لكل مستخدم. يجب أن تستمر العضوية 3 أيام؛ من يغادر قبلها تُلغى مكافأته ويُزال من عدد الإنجازات، دون رد رصيد للمعلن.': 'Real, engaged subscribers, with one unique account per user. Membership must last 3 days; anyone who leaves earlier loses their reward and is removed from the completion count, with no refund to the advertiser.',
  'ما هو عدد المشاهدات الذي تريده؟': 'How many views do you want?',
  'الحد الأدنى': 'Minimum',
  'مشاهدة.': 'views.',
  'مشاهدة': 'views',
  'مشاهدات حقيقية من مستخدمين فريدين، مستخدم واحد لكل جهاز. يُمنع تعدد الحسابات أو التلاعب، ويُحتسب التفاعل الحقيقي فقط.': 'Real views from unique users, one user per device. Multiple accounts and manipulation are not allowed, and only real engagement is counted.',
  'الهدف': 'Target',
  'إنفاق إعلانات': 'Ad spend',
  'حالة إعلانات': 'Ad status',
  'نشط من': 'active of',
  'إعلان': 'ads',
  'فيديو متاح': 'videos available',
  'متابع مستهدف ·': 'target followers ·',
  'العودة إلى إعلاناتي': 'Back to my campaigns',
  '/ تفاصيل الإعلان': '/ Ad details',
  'عنوان الإعلان': 'Ad title',
  'صورة إثبات Telegram': 'Telegram proof image',
  'حذف صورة إثبات Telegram': 'Delete Telegram proof image',
  'يتم خصم الرصيد عند إرسال الطلب للمراجعة.': 'The balance is deducted when the request is submitted for review.',
  'التحويل المباشر': 'Direct transfer',
  'اضغط لفتح رابط دفع Telegram وإكمال الدفع': 'Tap to open the Telegram payment link and complete the payment',
  'ربح': 'Earnings',
  'تمت': 'Done',
  'جارٍ الحذف…': 'Deleting…',
  'لم يؤكد الخادم اكتمال المدة بعد. انتظر قليلًا ثم اضغط تحقق مرة أخرى.': 'The server has not confirmed the full duration yet. Wait a moment and tap verify again.',
  'تعذر الاتصال بالخادم. اضغط تحقق مرة أخرى.': 'Could not reach the server. Tap verify again.',
  'البوت ليس مشرفًا في القناة. أضفه مشرفًا ثم أعد التحقق.': 'The bot is not an admin of the channel. Add it as an admin, then verify again.',
  'لم يتم الإرسال بعد': 'Not submitted yet',
  'أرسل إثبات نشر اليوم لاستلام المكافأة': 'Submit today\'s publishing proof to receive the reward',
  'تم إرسال إثبات اليوم': 'Today\'s proof was submitted',
  'آخر طلبات النشر التي أرسلتها': 'Your latest publishing requests',
  'لا توجد طلبات نشر بعد.': 'No publishing requests yet.',
  'تم إرسال صور الإثبات للمراجعة اليدوية.': 'The proof images were sent for manual review.',
  'افتح التطبيق من Telegram لإرسال الإثبات.': 'Open the app from Telegram to submit the proof.',
  'تعذر إرسال الإثبات. تحقق من الاتصال ثم حاول مرة أخرى.': 'Could not submit the proof. Check your connection and try again.',
  'أضف من صورة إلى 5 صور واضحة بحجم مناسب.': 'Add 1 to 5 clear images of a reasonable size.',
  'أرسلت إثبات نشر اليوم بالفعل. حاول غدًا أو بعد مراجعة الإدارة.': 'You already submitted today\'s publishing proof. Try again tomorrow or after admin review.',
  'ملف غير صالح': 'Invalid file',
  'اختر صورة (لقطة شاشة) لإثبات النشر.': 'Choose an image (screenshot) as the publishing proof.',
  'تعذر قراءة الصورة': 'Could not read the image',
  'جرّب صورة أخرى.': 'Try another image.',
  'نظام النشر': 'Publishing system',
};

const extraDynamicTranslations: Array<[RegExp, (match: RegExpExecArray) => string]> = [
  [/^انشر تجربتك، استخدم رابطك الشخصي، واحصل على مكافأتك اليومية بالإضافة إلى ([\d.]+)% من أرباح المستخدمين الذين دعوتهم\.$/, (match) => 'Share your experience, use your personal link, and earn your daily reward plus ' + match[1] + '% of the rewards earned by users you invited.'],
  [/^كل مستخدم جديد يسجل عبر رابط الإحالة الخاص بك يمنحك ([\d.]+)% من أرباحه وفق نظام VidReward\. شارك الرابط مع أصدقائك ومجتمعاتك وتابع نتيجتك هنا\.$/, (match) => 'Every new user who registers through your referral link gives you ' + match[1] + '% of their rewards through VidReward. Share the link with friends and communities and track your results here.'],
  [/^تصفح ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `Browse ${match[1]}`],
  [/^ابقَ في هذه الصفحة حتى انتهاء العداد للحصول على (.+)\.$/, (match) => `Stay on this page until the timer ends to get ${match[1]}.`],
  [/^أُضيفت (.+) إلى رصيدك\.$/, (match) => `${match[1]} was added to your balance.`],
  [/^وصلت إلى الحد اليومي \((.+)\)\.$/, (match) => `You reached the daily limit (${match[1]}).`],
  [/^شاهد إعلانات ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `Watch ${match[1]} ads`],
  [/^شاهد الإعلان لمدة (\d+) ثانية واربح (.+) لكل إعلان\.$/, (match) => `Watch the ad for ${match[1]} seconds and earn ${match[2]} per ad.`],
  [/^لا توجد شيفرات ([A-Za-z][A-Za-z0-9 ]*) مفعّلة حاليًا\.$/, (match) => `There are no active ${match[1]} codes right now.`],
  [/^(.+) \/ (.+) مشاهدة$/, (match) => `${match[1]} / ${match[2]} views`],
  [/^إعلانات ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `${match[1]} ads`],
  [/^عرض (.+) من (.+) إعلاناً$/, (match) => `Showing ${match[1]} of ${match[2]} ads`],
  [/^توزيع الإنفاق على ([\d,.٠-٩]+) إعلانات ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `Spend distribution across ${match[1]} ${match[2]} ads`],
  [/^نسبة إعلانات ([A-Za-z][A-Za-z0-9 ]*) النشطة$/, (match) => `Active ${match[1]} ads ratio`],
  [/^([\d,.٠-٩]+) إعلان غير نشط على ([A-Za-z][A-Za-z0-9 ]*)\.$/, (match) => `${match[1]} inactive ads on ${match[2]}.`],
  [/^لا توجد إعلانات على ([A-Za-z][A-Za-z0-9 ]*) بعد\.$/, (match) => `No ads on ${match[1]} yet.`],
  [/^(\d+) حملات?$/, (match) => `${match[1]} campaign${match[1] === '1' ? '' : 's'}`],
  [/^غادرت (\d+) قناة قبل إكمال 3 أيام، فتم خصم (.+) من رصيد المهام وإتاحتها للانضمام مجددًا\.$/, (match) => `You left ${match[1]} channel(s) before completing 3 days, so ${match[2]} was deducted from your task balance and the tasks were reopened for joining.`],
  [/^تم نشر إعلان ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `${match[1]} ad published`],
  [/^إعلان ([A-Za-z][A-Za-z0-9 ]*) بانتظار إعداد البوت$/, (match) => `${match[1]} ad awaiting bot setup`],
  [/^تمت إضافة إعلان ([A-Za-z][A-Za-z0-9 ]*) إلى قائمة إعلاناتك بنجاح\.$/, (match) => `Your ${match[1]} ad was added to your campaigns list.`],
  [/^أُضيف إعلان ([A-Za-z][A-Za-z0-9 ]*) إلى القائمة، ولن يظهر حتى يتم التحقق من صلاحيات البوت على القناة\.$/, (match) => `Your ${match[1]} ad was added to the list and will not appear until the bot’s permissions on the channel are verified.`],
  [/^تعذر نشر إعلان ([A-Za-z][A-Za-z0-9 ]*)$/, (match) => `Could not publish ${match[1]} ad`],
  [/^أضيفت (.+) إلى رصيدك بعد التحقق من المهمة\.$/, (match) => `${match[1]} was added to your balance after the task was verified.`],
  [/^سيتم تحديث رصيد المعلن بعد تأكيد الإيداع (.+) من الخادم\.$/, (match) => `The advertiser balance will update after the server confirms deposit ${match[1]}.`],
  [/^تم إرسال طلب السحب بقيمة (.+) USDT\.$/, (match) => `Withdrawal request for ${match[1]} USDT submitted.`],
  [/^الحد الأدنى للسحب بهذه الطريقة هو (.+) USDT\.$/, (match) => `The minimum withdrawal for this method is ${match[1]} USDT.`],
  [/^الحد الأدنى للسحب عبر (.+) هو (.+) USDT\.( يتم خصم الرصيد عند إرسال الطلب للمراجعة\.)?$/, (match) => `The minimum withdrawal through ${match[1]} is ${match[2]} USDT.${match[3] ? ' The balance is deducted when the request is submitted for review.' : ''}`],
  [/^جارٍ تحميل الحد الأدنى للسحب من الخادم…( يتم خصم الرصيد عند إرسال الطلب للمراجعة\.)?$/, (match) => `Loading the withdrawal minimum from the server…${match[1] ? ' The balance is deducted when the request is submitted for review.' : ''}`],
  [/^يجب اختيار إعداد CPM صالح وطلب (.+) مشاهدة على الأقل\.$/, (match) => `Choose a valid CPM option and request at least ${match[1]} views.`],
];

Object.assign(extraExactTranslations, {
  'رابط Telegram يجب أن يبدأ بـ https://t.me/': 'Telegram links must start with https://t.me/',
  'الرابط يجب أن يكون من tiktok.com': 'The link must be from tiktok.com',
  'الرابط يجب أن يكون من youtube.com أو youtu.be': 'The link must be from youtube.com or youtu.be',
  'لا يمكن تغيير الرابط بعد أول مشاركة في الإعلان.': 'The link cannot be changed after the first participation.',
  'صورة الإعلان غير صالحة. استخدم JPG أو PNG أو WEBP.': 'Invalid ad image. Use JPG, PNG or WEBP.',
  'حجم صورة الإعلان يجب ألا يتجاوز 200KB.': 'The ad image must not exceed 200KB.',
  'محتوى الملف ليس صورة صالحة.': 'The file is not a valid image.',
  'تعذر قراءة الصورة. اختر صورة أخرى.': 'Could not read the image. Choose another one.',
  'تعذر تحميل الصورة': 'Could not load the image',
});
Object.assign(exactTranslations, extraExactTranslations);
dynamicTranslations.push(...extraDynamicTranslations);

// تُرتَّب مرة واحدة: الأطول أولًا.
const sortedFragments = Object.entries(fragmentTranslations).sort(([left], [right]) => right.length - left.length);

export function translateText(value: string, language: Language): string {
  if (language === 'ar' || !value.trim()) return value;
  const trimmed = value.trim();
  if (exactTranslations[trimmed]) {
    return value.replace(trimmed, exactTranslations[trimmed]);
  }
  for (const [pattern, translate] of dynamicTranslations) {
    const match = pattern.exec(trimmed);
    if (match) return value.replace(trimmed, translate(match));
  }
  let translated = value
    .replaceAll('Telegram Stars', 'Stars')
    .replaceAll(' عبر Telegram', ' through Telegram')
    .replaceAll('نجمة', 'Stars')
    .replaceAll('نجوم', 'Stars');
  sortedFragments.forEach(([arabic, english]) => {
    translated = translated.replaceAll(arabic, english);
  });
  return translated;
}

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  dir: 'rtl' | 'ltr';
  isArabic: boolean;
  t: (value: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(
    () => getSavedLanguage() ?? getBrowserLanguage(),
  );
  const setLanguagePreference = useCallback((nextLanguage: Language) => {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    } catch {
      // Keep language switching available when browser storage is restricted.
    }
    setLanguage(nextLanguage);
  }, []);
  const value = useMemo<LanguageContextValue>(() => ({
    language,
    setLanguage: setLanguagePreference,
    dir: language === 'ar' ? 'rtl' : 'ltr',
    isArabic: language === 'ar',
    t: (text: string) => translateText(text, language),
  }), [language, setLanguagePreference]);

  useEffect(() => {
    const syncBrowserLanguage = () => {
      if (getSavedLanguage()) return;
      const nextLanguage = getBrowserLanguage();
      setLanguage((currentLanguage) => currentLanguage === nextLanguage ? currentLanguage : nextLanguage);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncBrowserLanguage();
    };

    window.addEventListener('languagechange', syncBrowserLanguage);
    window.addEventListener('focus', syncBrowserLanguage);
    window.addEventListener('pageshow', syncBrowserLanguage);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('languagechange', syncBrowserLanguage);
      window.removeEventListener('focus', syncBrowserLanguage);
      window.removeEventListener('pageshow', syncBrowserLanguage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const originalText = new WeakMap<Text, string>();
    const lastRenderedText = new WeakMap<Text, string>();
    const originalAttributes = new WeakMap<HTMLElement, Map<string, string>>();
    const lastRenderedAttributes = new WeakMap<HTMLElement, Map<string, string>>();

    const applyLanguage = () => {
      document.documentElement.lang = language;
      document.documentElement.dir = value.dir;
      document.documentElement.style.direction = value.dir;
      document.documentElement.dataset.language = language;
      document.documentElement.classList.toggle('language-en', language === 'en');
      document.querySelectorAll<HTMLElement>('[dir]').forEach((element) => {
        const originalDir = element.dataset.vidrewardOriginalDir ?? element.getAttribute('dir');
        if (originalDir) element.dataset.vidrewardOriginalDir = originalDir;
        if (originalDir === 'rtl') element.dir = value.dir;
      });
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      let node: Node | null = walker.nextNode();
      while (node) {
        if (node.parentElement && !['SCRIPT', 'STYLE', 'CODE'].includes(node.parentElement.tagName)
          && !node.parentElement.closest('[data-no-translate]')) {
          nodes.push(node as Text);
        }
        node = walker.nextNode();
      }
      nodes.forEach((textNode) => {
        const current = textNode.nodeValue ?? '';
        const lastRendered = lastRenderedText.get(textNode);
        const source = lastRendered === undefined || current !== lastRendered
          ? current
          : originalText.get(textNode) ?? current;
        originalText.set(textNode, source);
        const translated = localize(source, language);
        lastRenderedText.set(textNode, translated);
        if (translated !== current) textNode.nodeValue = translated;
      });
      document.querySelectorAll<HTMLElement>('[aria-label],[title],[placeholder],[alt]').forEach((element) => {
        if (element.closest('[data-no-translate]')) return;
        const sourceAttributes = originalAttributes.get(element) ?? new Map<string, string>();
        const renderedAttributes = lastRenderedAttributes.get(element) ?? new Map<string, string>();
        ['aria-label', 'title', 'placeholder', 'alt'].forEach((attribute) => {
          const current = element.getAttribute(attribute);
          if (!current) return;
          const lastRendered = renderedAttributes.get(attribute);
          const source = lastRendered === undefined || current !== lastRendered
            ? current
            : sourceAttributes.get(attribute) ?? current;
          sourceAttributes.set(attribute, source);
          const translated = localize(source, language);
          renderedAttributes.set(attribute, translated);
          if (translated !== current) element.setAttribute(attribute, translated);
        });
        originalAttributes.set(element, sourceAttributes);
        lastRenderedAttributes.set(element, renderedAttributes);
      });
    };
    applyLanguage();
    // نصوص الإدارة البديلة: تُحمّل ثم تُطبّق على كل نصوص التطبيق.
    let active = true;
    apiGet<{ replace: TextRule[] }>('texts').then((data) => {
      if (!active) return;
      textRules = data.replace;
      applyLanguage();
    }).catch(() => undefined);
    // تُجمع التحديثات المتتالية في تمريرة واحدة لكل إطار.
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        applyLanguage();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'placeholder', 'alt'] });
    return () => {
      active = false;
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [language, value.dir]);

  return createElement(LanguageContext.Provider, { value }, children);
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
}