const en = {
  title: 'Fitness System',
  subtitle: 'The foundation is in place. Features arrive one approved phase at a time.',
  connection: 'Backend connection',
  checking: 'Checking…',
  online: 'Connected',
  offline: 'Not reachable',
  unconfigured: 'Not configured',
  switchLanguage: 'العربية',
};

export type Messages = typeof en;
export type Language = 'en' | 'ar';

const ar: Messages = {
  title: 'نظام اللياقة',
  subtitle: 'الأساس جاهز. تُضاف الميزات مرحلة بعد مرحلة بعد الموافقة على كل منها.',
  connection: 'الاتصال بالخادم',
  checking: 'جارٍ التحقق…',
  online: 'متصل',
  offline: 'تعذّر الوصول',
  unconfigured: 'غير مُعدّ',
  switchLanguage: 'English',
};

export const messages: Record<Language, Messages> = { en, ar };

export const directionOf = (language: Language) => (language === 'ar' ? 'rtl' : 'ltr');

/** English is the default; anything unrecognised falls back to it. */
export const parseLanguage = (value: string | null): Language => (value === 'ar' ? 'ar' : 'en');
