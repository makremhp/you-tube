import { useEffect, useState } from 'react';
import { useFrameState } from '@/lib/avatarFrame';
import {
  CirclePlay,
  Megaphone,
  UserRound,
} from 'lucide-react';
import './landing-intro.css';

export type LandingLanguage = 'ar' | 'en';
export type LandingDestination = 'earn' | 'advertise';

type LandingIntroProps = {
  language: LandingLanguage;
  onLanguageChange: (language: LandingLanguage) => void;
  onStart: (destination: LandingDestination) => void;
  isReturning: boolean;
  avatarUrl: string | null;
  avatarName: string | null;
};

const copy = {
  en: {
    switchLanguage: 'العربية',
    returningEyebrow: 'Welcome back',
    title: 'What would you like to do?',
    subtitle: 'Choose the path that fits you.',
    returningTitle: 'What would you like to do?',
    returningSubtitle: 'Create a campaign or continue earning?',
    viewerLabel: 'For viewers',
    viewerTitle: 'I want to earn',
    returningViewerTitle: 'Keep earning',
    viewerBody:
      'Watch campaign videos or complete tasks. Check each campaign’s requirements and reward before you take part.',
    viewerButton: 'Start earning',
    returningViewerButton: 'Continue earning',
    advertiserLabel: 'For advertisers',
    advertiserTitle: 'I want to publish an ad',
    returningAdvertiserTitle: 'Create a campaign',
    advertiserBody:
      'Create a video or social campaign, set its budget and requirements, and publish when it’s ready.',
    advertiserButton: 'Publish an ad',
    returningAdvertiserButton: 'Create campaign',
    note: 'Campaign requirements and rewards vary.',
  },
  ar: {
    switchLanguage: 'English',
    returningEyebrow: 'مرحبًا بعودتك',
    title: 'كيف تريد استخدام VidReward؟',
    subtitle: 'اختر المسار المناسب لك.',
    returningTitle: 'ماذا تريد أن تفعل؟',
    returningSubtitle: 'هل تريد إنشاء حملة أم متابعة الربح؟',
    viewerLabel: 'للمشاهدين',
    viewerTitle: 'أريد أن أربح',
    returningViewerTitle: 'أريد متابعة الربح',
    viewerBody:
      'شاهد فيديوهات الحملات أو أكمل المهام. اطّلع على الشروط والمكافأة قبل المشاركة.',
    viewerButton: 'ابدأ الربح',
    returningViewerButton: 'تابع الربح',
    advertiserLabel: 'للمعلنين',
    advertiserTitle: 'أريد نشر إعلان',
    returningAdvertiserTitle: 'أريد إنشاء حملة',
    advertiserBody:
      'أنشئ حملة فيديو أو مهمة اجتماعية، وحدد الميزانية والشروط قبل النشر.',
    advertiserButton: 'انشر إعلانك',
    returningAdvertiserButton: 'أنشئ حملة',
    note: 'تختلف الشروط والمكافآت حسب كل حملة.',
  },
} as const;

export function LandingIntro({
  language,
  onLanguageChange,
  onStart,
  isReturning,
  avatarUrl,
  avatarName,
}: LandingIntroProps) {
  const isArabic = language === 'ar';
  const t = copy[language];
  // الصورة والإطار يظهران معًا؛ وبعد 2.5 ثانية تظهر الصورة على أي حال.
  const { frame, known } = useFrameState();
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);
  const avatarReady = timedOut || !window.Telegram?.WebApp?.initData
    || (known && (!avatarUrl || photoLoaded) && (!frame || frameLoaded));

  return (
    <main
      className={`vr-landing ${isArabic ? 'vr-ar' : 'vr-en'}`}
      dir={isArabic ? 'rtl' : 'ltr'}
      lang={language}
    >
      <svg className="vr-sky" viewBox="0 0 390 300" preserveAspectRatio="none" aria-hidden="true">
        <path fill="#cfdcc2" d="M0 0H390V262C320 300 262 232 185 250S60 300 0 258Z" />
        <path fill="#dfe8d4" d="M0 0H390V226C330 196 285 262 196 232S72 190 0 232Z" />
        <path fill="#eef2e5" d="M0 0H390V150C322 194 250 112 168 146S55 190 0 140Z" />
      </svg>

      <header className="vr-header">
        <a className="vr-brand" href="#top" aria-label="VidReward">
          <span className="relative inline-flex shrink-0" style={{ opacity: avatarReady ? 1 : 0 }}>
          <span
            className="vr-profile-avatar"
            aria-label={avatarName ? `${avatarName} · Telegram` : 'Telegram profile'}
            title={avatarName ?? 'Telegram profile'}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={avatarName ? `${avatarName} Telegram profile photo` : 'Telegram profile photo'}
                referrerPolicy="no-referrer"
                onLoad={() => setPhotoLoaded(true)}
                onError={() => setPhotoLoaded(true)}
              />
            ) : (
              <UserRound size={21} strokeWidth={1.8} aria-hidden="true" />
            )}
          </span>
          {frame && <img src={frame} alt="" onLoad={() => setFrameLoaded(true)} onError={() => setFrameLoaded(true)} className="pointer-events-none absolute -inset-[21.4%] h-[142.8%] w-[142.8%] max-w-none" />}
          </span>
          <span className="vr-brand-name">VidReward</span>
        </a>
        <button
          className="vr-language"
          type="button"
          onClick={() => onLanguageChange(isArabic ? 'en' : 'ar')}
          data-testid="button-language"
        >
          {t.switchLanguage}
        </button>
      </header>

      <section className="vr-hero" id="top">
        <h1>{isReturning ? t.returningTitle : t.title}</h1>
        <p>{isReturning ? t.returningSubtitle : t.subtitle}</p>
      </section>

      <section className="vr-cards" aria-label={t.title}>
          <article className="vr-card vr-viewer">
            <svg className="vr-paper" viewBox="0 0 354 250" preserveAspectRatio="none" aria-hidden="true">
              <path fill="#1f7a4d" d="M0 30Q0 10 22 12C100 30 150 -6 230 8S320 22 354 6V226Q354 250 330 250H24Q0 250 0 226Z" />
              <path fill="#57b47f" d="M0 30Q0 10 22 12C40 15 55 15 70 14C45 30 30 55 0 70Z" />
            </svg>
            <div className="vr-content">
              <span className="vr-icon" aria-hidden="true"><CirclePlay size={22} strokeWidth={2} /></span>
              <h2>{isReturning ? t.returningViewerTitle : t.viewerTitle}</h2>
              <p>{t.viewerBody}</p>
              <button type="button" className="vr-go" onClick={() => onStart('earn')} data-testid="button-start-earning">
                {isReturning ? t.returningViewerButton : t.viewerButton}
              </button>
            </div>
          </article>
          <article className="vr-card vr-advertiser">
            <svg className="vr-paper" viewBox="0 0 354 250" preserveAspectRatio="none" aria-hidden="true">
              <path fill="#f5a623" d="M0 22Q0 0 22 4C95 24 180 26 250 10S335 -4 354 20V220C330 262 280 226 220 240S90 262 0 232Z" />
              <path fill="#d9820b" d="M354 160C330 205 290 215 250 233C295 236 335 252 354 220Z" />
            </svg>
            <div className="vr-content">
              <span className="vr-icon" aria-hidden="true"><Megaphone size={22} strokeWidth={2} /></span>
              <h2>{isReturning ? t.returningAdvertiserTitle : t.advertiserTitle}</h2>
              <p>{t.advertiserBody}</p>
              <button type="button" className="vr-go" onClick={() => onStart('advertise')} data-testid="button-start-advertising">
                {isReturning ? t.returningAdvertiserButton : t.advertiserButton}
              </button>
            </div>
          </article>
      </section>

      <p className="vr-note">{t.note}</p>
    </main>
  );
}

export default LandingIntro;