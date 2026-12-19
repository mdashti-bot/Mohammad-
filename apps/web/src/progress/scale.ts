/** Round axis values that cover a range, for example 78, 80, 82. */
export function niceTicks(min: number, max: number, count = 4, smallestStep = 0): number[] {
  if (max <= min) {
    const pad = Math.max(1, Math.abs(min) * 0.05);
    return niceTicks(min - pad, max + pad, count, smallestStep);
  }
  const rough = Math.max((max - min) / count, smallestStep);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  const ticks: number[] = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i++) {
    ticks.push(Number((i * step).toFixed(10)));
  }
  return ticks;
}

export const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Up to `count` dates spread evenly over a range, including both ends. */
export function spreadDates(from: string, to: string, count: number): string[] {
  const start = dayNumber(from);
  const days = dayNumber(to) - start;
  const steps = Math.max(1, Math.min(count - 1, days));
  return Array.from({ length: steps + 1 }, (_, i) =>
    new Date((start + Math.round((days * i) / steps)) * 86_400_000).toISOString().slice(0, 10),
  );
}
