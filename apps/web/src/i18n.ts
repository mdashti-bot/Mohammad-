import type { FailureCode } from './api.ts';
import { homeAr, homeEn } from './home/messages.ts';
import { mealsAr, mealsEn } from './nutrition/messages.ts';
import { progressAr, progressEn } from './progress/messages.ts';
import { workoutAr, workoutEn } from './workouts/messages.ts';

const en = {
  ...workoutEn,
  ...progressEn,
  ...mealsEn,
  ...homeEn,
  title: 'Fitness System',
  signInIntro: 'Sign in to see your data.',
  passphrase: 'Passphrase',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  signOut: 'Sign out',
  retry: 'Try again',
  loading: 'Loading…',
  save: 'Save',
  saving: 'Saving…',
  close: 'Close',
  back: 'Back',
  optional: 'optional',
  switchLanguage: 'العربية',

  nutrition: 'Nutrition',
  settings: 'Settings',
  today: 'Today',
  previousDay: 'Previous day',
  nextDay: 'Next day',
  chooseDate: 'Choose a date',

  calories: 'Calories',
  protein: 'Protein',
  carbs: 'Carbohydrates',
  fat: 'Fat',
  water: 'Water',
  kcal: 'kcal',
  g: 'g',
  ml: 'ml',
  serving: 'servings',
  caloriesLeft: 'kcal left',
  caloriesOver: 'kcal over target',
  caloriesEaten: 'kcal eaten',
  ofTarget: 'of',
  left: 'left',
  over: 'over',
  noTargets: 'Set your daily targets to see what you have left.',
  setTargets: 'Set targets',

  Breakfast: 'Breakfast',
  Lunch: 'Lunch',
  Dinner: 'Dinner',
  Snack: 'Snacks',
  add: 'Add',
  addTo: 'Add to',
  nothingLogged: 'Nothing logged',
  editEntry: 'Edit entry',
  deleteEntry: 'Delete entry',
  confirmDelete: 'Tap again to delete',

  addFood: 'Add food',
  searchFood: 'Search food',
  searchUsda: 'Search USDA',
  usdaGeneric: 'Basic foods',
  usdaBranded: 'Branded products',
  usdaHint: 'USDA names are in English, for example “rice cooked” or “chicken breast raw”.',
  yourFoods: 'Your foods',
  favorites: 'Favourites',
  recent: 'Recent',
  usdaResults: 'USDA results',
  noResults: 'No matches.',
  emptyFoods: 'Foods you save or log will appear here.',
  newFood: 'New food from a label',
  editFood: 'Edit food',
  favorite: 'Favourite',
  amount: 'Amount',
  unit: 'Unit',
  meal: 'Meal',

  foodName: 'Name',
  foodArabicName: 'Arabic name',
  brand: 'Brand',
  basis: 'Values on the label are',
  'per 100 g': 'per 100 g',
  'per 100 ml': 'per 100 ml',
  preparation: 'Raw or cooked',
  Raw: 'Raw',
  Cooked: 'Cooked',
  'Not applicable': 'Not applicable',
  servingSize: 'Serving size',
  missingValues: 'USDA has no value for some fields. Please fill them in.',
  editFoodNote: 'Changes apply to new entries. Food you already logged keeps its values.',

  targets: 'Daily targets',
  targetsNote: 'New targets apply from today. Earlier days keep the targets they had.',
  macrosAddUp: 'These macros add up to',
  saved: 'Saved',
  database: 'Notion connection',
  databaseCheck: 'Check',
  databaseReady: 'Ready',
  databaseProblems: 'Needs attention',

  errorNumber: 'Enter a number from {min} to {max}.',
  errorRequired: 'This is needed.',
  errorWrongPassphrase: 'That passphrase is not right.',
  errorTooMany: 'Too many attempts. Wait 15 minutes, then try again.',
  errorOffline: 'The server can’t be reached. Check your connection and try again.',
  errorNotConfigured: 'The server is not set up yet.',
  errorNotion: 'Notion can’t be reached right now. Try again shortly.',
  errorUsda: 'The USDA search can’t be reached right now. You can still add a food from its label.',
  errorUsdaSetup: 'The USDA search needs a free key before it works. You can still add a food from its label.',
  errorWhoop: 'WHOOP can’t be reached right now. Try again shortly.',
  errorWhoopConnect: 'WHOOP needs to be connected again.',
  errorInvalid: 'Some values are not valid. Check them and try again.',
  errorUnauthorized: 'Your session has ended. Please sign in again.',
  errorOther: 'Something went wrong. Try again.',
};

export type Messages = typeof en;
export type Language = 'en' | 'ar';

const ar: Messages = {
  ...workoutAr,
  ...progressAr,
  ...mealsAr,
  ...homeAr,
  title: 'نظام اللياقة',
  signInIntro: 'سجّل الدخول لعرض بياناتك.',
  passphrase: 'عبارة المرور',
  signIn: 'تسجيل الدخول',
  signingIn: 'جارٍ تسجيل الدخول…',
  signOut: 'تسجيل الخروج',
  retry: 'إعادة المحاولة',
  loading: 'جارٍ التحميل…',
  save: 'حفظ',
  saving: 'جارٍ الحفظ…',
  close: 'إغلاق',
  back: 'رجوع',
  optional: 'اختياري',
  switchLanguage: 'English',

  nutrition: 'التغذية',
  settings: 'الإعدادات',
  today: 'اليوم',
  previousDay: 'اليوم السابق',
  nextDay: 'اليوم التالي',
  chooseDate: 'اختر تاريخًا',

  calories: 'السعرات',
  protein: 'البروتين',
  carbs: 'الكربوهيدرات',
  fat: 'الدهون',
  water: 'الماء',
  kcal: 'سعرة',
  g: 'غ',
  ml: 'مل',
  serving: 'حصة',
  caloriesLeft: 'سعرة متبقية',
  caloriesOver: 'سعرة فوق الهدف',
  caloriesEaten: 'سعرة مستهلكة',
  ofTarget: 'من',
  left: 'متبقٍ',
  over: 'زيادة',
  noTargets: 'حدّد أهدافك اليومية لمعرفة ما تبقّى لك.',
  setTargets: 'تحديد الأهداف',

  Breakfast: 'الفطور',
  Lunch: 'الغداء',
  Dinner: 'العشاء',
  Snack: 'وجبات خفيفة',
  add: 'إضافة',
  addTo: 'إضافة إلى',
  nothingLogged: 'لا يوجد شيء مسجّل',
  editEntry: 'تعديل الإدخال',
  deleteEntry: 'حذف الإدخال',
  confirmDelete: 'اضغط مرة أخرى للحذف',

  addFood: 'إضافة طعام',
  searchFood: 'البحث عن طعام',
  searchUsda: 'البحث في USDA',
  usdaGeneric: 'أطعمة أساسية',
  usdaBranded: 'منتجات تجارية',
  usdaHint: 'الأسماء في USDA بالإنجليزية، مثل rice cooked أو chicken breast raw.',
  yourFoods: 'أطعمتك',
  favorites: 'المفضلة',
  recent: 'الأخيرة',
  usdaResults: 'نتائج USDA',
  noResults: 'لا توجد نتائج.',
  emptyFoods: 'ستظهر هنا الأطعمة التي تحفظها أو تسجّلها.',
  newFood: 'طعام جديد من الملصق',
  editFood: 'تعديل الطعام',
  favorite: 'مفضّل',
  amount: 'الكمية',
  unit: 'الوحدة',
  meal: 'الوجبة',

  foodName: 'الاسم',
  foodArabicName: 'الاسم بالعربية',
  brand: 'العلامة التجارية',
  basis: 'القيم على الملصق',
  'per 100 g': 'لكل 100 غ',
  'per 100 ml': 'لكل 100 مل',
  preparation: 'نيء أو مطبوخ',
  Raw: 'نيء',
  Cooked: 'مطبوخ',
  'Not applicable': 'لا ينطبق',
  servingSize: 'حجم الحصة',
  missingValues: 'لا تتوفر بعض القيم في USDA. يُرجى إدخالها.',
  editFoodNote: 'تنطبق التغييرات على الإدخالات الجديدة. ما سجّلته سابقًا يحتفظ بقيمه.',

  targets: 'الأهداف اليومية',
  targetsNote: 'تُطبَّق الأهداف الجديدة من اليوم. الأيام السابقة تحتفظ بأهدافها.',
  macrosAddUp: 'مجموع سعرات هذه العناصر',
  saved: 'تم الحفظ',
  database: 'الاتصال بنوشن',
  databaseCheck: 'فحص',
  databaseReady: 'جاهز',
  databaseProblems: 'يحتاج إلى مراجعة',

  errorNumber: 'أدخل رقمًا من {min} إلى {max}.',
  errorRequired: 'هذا الحقل مطلوب.',
  errorWrongPassphrase: 'عبارة المرور غير صحيحة.',
  errorTooMany: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.',
  errorOffline: 'تعذّر الوصول إلى الخادم. تحقق من الاتصال ثم حاول مرة أخرى.',
  errorNotConfigured: 'لم يكتمل إعداد الخادم بعد.',
  errorNotion: 'تعذّر الوصول إلى نوشن الآن. حاول مرة أخرى بعد قليل.',
  errorUsda: 'تعذّر الوصول إلى بحث USDA الآن. ما زال بإمكانك إضافة طعام من الملصق.',
  errorUsdaSetup: 'يحتاج بحث USDA إلى مفتاح مجاني ليعمل. ما زال بإمكانك إضافة طعام من الملصق.',
  errorWhoop: 'تعذّر الوصول إلى WHOOP الآن. حاول مرة أخرى بعد قليل.',
  errorWhoopConnect: 'يجب ربط WHOOP من جديد.',
  errorInvalid: 'بعض القيم غير صحيحة. راجعها ثم حاول مرة أخرى.',
  errorUnauthorized: 'انتهت الجلسة. سجّل الدخول مرة أخرى.',
  errorOther: 'حدث خطأ ما. حاول مرة أخرى.',
};

export const messages: Record<Language, Messages> = { en, ar };

const errors: Partial<Record<FailureCode, keyof Messages>> = {
  wrong_passphrase: 'errorWrongPassphrase',
  too_many_attempts: 'errorTooMany',
  offline: 'errorOffline',
  not_configured: 'errorNotConfigured',
  notion_unavailable: 'errorNotion',
  usda_unavailable: 'errorUsda',
  usda_not_configured: 'errorUsdaSetup',
  invalid_barcode: 'errorBarcode',
  barcode_unavailable: 'errorBarcodeService',
  whoop_unavailable: 'errorWhoop',
  whoop_not_connected: 'errorWhoopConnect',
  whoop_not_configured: 'whoopLater',
  invalid_input: 'errorInvalid',
  unauthorized: 'errorUnauthorized',
};
export const errorText = (t: Messages, code: FailureCode): string => t[errors[code] ?? 'errorOther'];

export const directionOf = (language: Language) => (language === 'ar' ? 'rtl' : 'ltr');

/** English is the default; anything unrecognised falls back to it. */
export const parseLanguage = (value: string | null): Language => (value === 'ar' ? 'ar' : 'en');

// Arabic text keeps 0-9 digits, so numbers look the same as on food labels and in input fields.
const locale = (language: Language) => (language === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB');

export const formatNumber = (language: Language, value: number, decimals = 0): string =>
  new Intl.NumberFormat(locale(language), { maximumFractionDigits: decimals }).format(value);

export const formatDate = (language: Language, date: string): string =>
  new Intl.DateTimeFormat(locale(language), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

/** A date for a chart axis: day and month, or month and year over long ranges. */
export const formatShortDate = (language: Language, date: string, long = false): string =>
  new Intl.DateTimeFormat(locale(language), {
    month: 'short',
    ...(long ? { year: '2-digit' } : { day: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

/** Reads a typed number, including Arabic digits and a decimal comma. Returns null if it is not one. */
export function parseNumber(value: string): number | null {
  const plain = value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[,٫]/, '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}
