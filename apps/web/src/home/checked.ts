const KEY = 'fitness.awardsChecked';

/**
 * The day awards were last looked for on this device. Looking reads a lot from Notion, so the home
 * screen does it once a day, and again after a workout.
 */
export const awardsChecked = {
  get: (): string | null => localStorage.getItem(KEY),
  set: (date: string): void => localStorage.setItem(KEY, date),
  forget: (): void => localStorage.removeItem(KEY),
};
