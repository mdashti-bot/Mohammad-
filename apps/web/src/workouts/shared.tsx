import type { EquipmentItem, Exercise, LastTime, Library } from '@fitness/shared';
import type { ReactNode } from 'react';
import type { Messages } from '../i18n.ts';
import { useApp } from '../ui.tsx';

/** Translates an option stored in Notion. Options added there by hand are shown as they are. */
export const optionText = (t: Messages, value: string | null): string =>
  value === null ? '' : (t[value as keyof Messages] ?? value);

export function useNames() {
  const { language } = useApp();
  return (item: { name: string | null; arabicName?: string | null } | undefined) =>
    (language === 'ar' && item?.arabicName) || item?.name || '';
}

export const equipmentOf = (library: Library, exercise: Exercise | undefined): EquipmentItem | undefined =>
  library.equipment.find((item) => item.id === exercise?.equipment[0]);

/** Simple drawings made for this app, one for each kind of equipment. */
const drawings: Record<string, ReactNode> = {
  Machine: (
    <>
      <path d="M10 42V8h10v34M6 42h36" />
      <path d="M13 14h4M13 19h4M13 24h4M13 29h4" />
      <path d="M20 12h14v12M28 24h12M30 34h10M34 34v8" />
    </>
  ),
  'Smith Machine': (
    <>
      <path d="M9 42V6M39 42V6M5 42h8M35 42h8M9 6h30" />
      <path d="M4 22h40M14 17v10M34 17v10" />
    </>
  ),
  Barbell: <path d="M3 24h42M10 14v20M15 10v28M33 10v28M38 14v20" />,
  Dumbbell: <path d="M16 24h16M16 15v18M11 18v12M32 15v18M37 18v12" />,
  Cable: (
    <>
      <path d="M8 42V6h26M4 42h16" />
      <circle cx="34" cy="10" r="4" />
      <path d="M34 14v16M27 30h14l-3 6h-8z" />
    </>
  ),
  Bodyweight: (
    <>
      <circle cx="24" cy="9" r="4" />
      <path d="M24 13v15M12 18h24M24 28l-8 14M24 28l8 14" />
    </>
  ),
};

export function EquipmentIcon({ type }: { type: string | null | undefined }) {
  return (
    <svg className="equipment-icon" viewBox="0 0 48 48" aria-hidden="true">
      {drawings[type ?? ''] ?? drawings.Machine}
    </svg>
  );
}

export function useSetText() {
  const { t, number } = useApp();
  return (set: { weightKg: number | null; reps: number | null }) =>
    `${set.weightKg ? `${number(set.weightKg, 2)} ${t.kg}` : t.Bodyweight} × ${number(set.reps ?? 0)}`;
}

export function LastTimeLine({ last }: { last: LastTime | null | undefined }) {
  const { t, date } = useApp();
  const setText = useSetText();
  if (last === undefined) return null;
  if (last === null) return <p className="muted small">{t.firstTime}</p>;
  return (
    <p className="muted small">
      {t.lastTime} ({date(last.date)}):{' '}
      {last.sets.map((set, index) => (
        <span key={index}>
          {index > 0 && ' · '}
          <bdi>{setText(set)}</bdi>
          {set.setType === 'Warm-up' && ` (${t['Warm-up']})`}
        </span>
      ))}
    </p>
  );
}

/** Swaps one changed row into a list, or adds it. */
export const withRow = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];
