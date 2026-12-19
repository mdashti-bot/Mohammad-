import type { FailureCode } from './api.ts';

const en = {
  title: 'Fitness System',
  signInIntro: 'Sign in to see your data.',
  passphrase: 'Passphrase',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  signOut: 'Sign out',
  retry: 'Try again',
  loading: 'Loading…',
  signedIn: 'You are signed in. Your fitness screens will appear here as each phase is added.',
  database: 'Notion connection',
  databaseReady: 'Ready',
  databaseProblems: 'Needs attention',
  switchLanguage: 'العربية',
  errorWrongPassphrase: 'That passphrase is not right.',
  errorTooMany: 'Too many attempts. Wait 15 minutes, then try again.',
  errorOffline: 'The server can’t be reached. Check your connection and try again.',
  errorNotConfigured: 'The server is not set up yet.',
  errorNotion: 'Notion can’t be reached right now. Try again shortly.',
  errorUnauthorized: 'Your session has ended. Please sign in again.',
  errorOther: 'Something went wrong. Try again.',
};

export type Messages = typeof en;
export type Language = 'en' | 'ar';

const ar: Messages = {
  title: 'نظام اللياقة',
  signInIntro: 'سجّل الدخول لعرض بياناتك.',
  passphrase: 'عبارة المرور',
  signIn: 'تسجيل الدخول',
  signingIn: 'جارٍ تسجيل الدخول…',
  signOut: 'تسجيل الخروج',
  retry: 'إعادة المحاولة',
  loading: 'جارٍ التحميل…',
  signedIn: 'تم تسجيل الدخول. ستظهر شاشات اللياقة هنا مع إضافة كل مرحلة.',
  database: 'الاتصال بنوشن',
  databaseReady: 'جاهز',
  databaseProblems: 'يحتاج إلى مراجعة',
  switchLanguage: 'English',
  errorWrongPassphrase: 'عبارة المرور غير صحيحة.',
  errorTooMany: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.',
  errorOffline: 'تعذّر الوصول إلى الخادم. تحقق من الاتصال ثم حاول مرة أخرى.',
  errorNotConfigured: 'لم يكتمل إعداد الخادم بعد.',
  errorNotion: 'تعذّر الوصول إلى نوشن الآن. حاول مرة أخرى بعد قليل.',
  errorUnauthorized: 'انتهت الجلسة. سجّل الدخول مرة أخرى.',
  errorOther: 'حدث خطأ ما. حاول مرة أخرى.',
};

export const messages: Record<Language, Messages> = { en, ar };

export function errorText(t: Messages, code: FailureCode): string {
  switch (code) {
    case 'wrong_passphrase':
      return t.errorWrongPassphrase;
    case 'too_many_attempts':
      return t.errorTooMany;
    case 'offline':
      return t.errorOffline;
    case 'not_configured':
      return t.errorNotConfigured;
    case 'notion_unavailable':
      return t.errorNotion;
    case 'unauthorized':
      return t.errorUnauthorized;
    default:
      return t.errorOther;
  }
}

export const directionOf = (language: Language) => (language === 'ar' ? 'rtl' : 'ltr');

/** English is the default; anything unrecognised falls back to it. */
export const parseLanguage = (value: string | null): Language => (value === 'ar' ? 'ar' : 'en');
