import { expect, it } from 'vitest';
import { directionOf, messages, parseLanguage } from './i18n';

it('defaults to English', () => {
  expect(parseLanguage(null)).toBe('en');
  expect(parseLanguage('fr')).toBe('en');
  expect(parseLanguage('ar')).toBe('ar');
});

it('lays Arabic out right to left', () => {
  expect(directionOf('ar')).toBe('rtl');
  expect(directionOf('en')).toBe('ltr');
});

it('has no empty translations', () => {
  for (const set of Object.values(messages)) {
    for (const text of Object.values(set)) expect(text.trim()).not.toBe('');
  }
});
