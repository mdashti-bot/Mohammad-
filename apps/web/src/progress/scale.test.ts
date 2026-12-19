import { expect, it } from 'vitest';
import { niceTicks, spreadDates } from './scale.ts';

it('picks round axis values that cover the data', () => {
  expect(niceTicks(78.4, 82.1)).toEqual([78, 79, 80, 81, 82, 83]);
  expect(niceTicks(0, 2320)).toEqual([0, 1000, 2000, 3000]);
  expect(niceTicks(0.1, 0.3)).toEqual([0.1, 0.15, 0.2, 0.25, 0.3]);
});

it('can keep to whole numbers', () => {
  expect(niceTicks(6, 8, 4, 1)).toEqual([6, 7, 8]);
});

it('gives a single value some room', () => {
  const ticks = niceTicks(80, 80);
  expect(ticks[0]).toBeLessThan(80);
  expect(ticks.at(-1)).toBeGreaterThan(80);
  expect(niceTicks(0, 0).length).toBeGreaterThan(1);
});

it('spreads dates over a range without repeating any', () => {
  expect(spreadDates('2026-12-01', '2026-12-31', 4)).toEqual([
    '2026-12-01',
    '2026-12-11',
    '2026-12-21',
    '2026-12-31',
  ]);
  expect(spreadDates('2026-12-01', '2026-12-02', 4)).toEqual(['2026-12-01', '2026-12-02']);
});
