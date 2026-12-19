import { expect, it } from 'vitest';
import { directionOf, formatDate, formatNumber, messages, parseLanguage, parseNumber } from './i18n';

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

it('reads numbers typed on English and Arabic keyboards', () => {
  expect(parseNumber(' 30 ')).toBe(30);
  expect(parseNumber('12.5')).toBe(12.5);
  expect(parseNumber('12,5')).toBe(12.5);
  expect(parseNumber('٣٠')).toBe(30);
  expect(parseNumber('١٢٫٥')).toBe(12.5);
  expect(parseNumber('.5')).toBe(0.5);
});

it('rejects anything that is not a plain number', () => {
  for (const text of ['', ' ', '-5', '1e3', '1.2.3', '1,000.5', '30g', '.']) {
    expect(parseNumber(text)).toBeNull();
  }
});

it('shows the same digits in both languages', () => {
  expect(formatNumber('en', 1697.1)).toBe('1,697');
  expect(formatNumber('ar', 42.94, 1)).toMatch(/^42[.,٫]9$/);
  expect(formatDate('en', '2026-02-15')).toContain('15');
  expect(formatDate('ar', '2026-02-15')).toContain('15');
});
