import { parseNumber, type Messages } from './i18n.ts';

export interface NumberRule {
  min: number;
  max: number;
  optional?: boolean;
}

export interface CheckedNumbers<K extends string> {
  values: Record<K, number | null>;
  errors: Partial<Record<K, string>>;
  valid: boolean;
}

/** Reads a set of typed numbers, with a message for each one that is missing or out of range. */
export function readNumbers<K extends string>(
  t: Messages,
  inputs: Record<K, string>,
  rules: Record<K, NumberRule>,
): CheckedNumbers<K> {
  const values = {} as Record<K, number | null>;
  const errors: Partial<Record<K, string>> = {};
  for (const key of Object.keys(rules) as K[]) {
    const { min, max, optional } = rules[key];
    const text = inputs[key];
    values[key] = null;
    if (text.trim() === '') {
      if (!optional) errors[key] = t.errorRequired;
      continue;
    }
    const value = parseNumber(text);
    if (value === null || value < min || value > max) {
      errors[key] = t.errorNumber.replace('{min}', String(min)).replace('{max}', String(max));
    } else values[key] = value;
  }
  return { values, errors, valid: Object.keys(errors).length === 0 };
}

export const asText = (value: number | null | undefined): string => (value == null ? '' : String(value));
