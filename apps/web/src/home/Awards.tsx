import { todayInKuwait, type AwardCheck, type Page, type Row } from '@fitness/shared';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { ErrorMessage, useApp, useTask } from '../ui.tsx';
import { optionText, useNames } from '../workouts/shared.tsx';
import { awardsChecked } from './checked.ts';

export type Achievement = Row<'achievements'>;

const symbols: Record<string, string> = {
  'Personal record': '🏆',
  'Workout streak': '🔥',
  'Nutrition consistency': '🥗',
  'Protein target': '💪',
  'Weekly workout goal': '✅',
  'Monthly achievement': '📅',
};

export function AwardList({ awards }: { awards: Achievement[] }) {
  const { t, date } = useApp();
  const nameOf = useNames();
  return (
    <ul className="list">
      {awards.map((award) => (
        <li key={award.id} className="award">
          <span className="award-symbol" aria-hidden="true">
            {symbols[award.type ?? ''] ?? '🏅'}
          </span>
          <span className="item-main">
            <bdi>{nameOf(award)}</bdi>
            <span className="muted">
              {[optionText(t, award.type), award.dateEarned && date(award.dateEarned)].filter(Boolean).join(' · ')}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const byNewest = (a: Achievement, b: Achievement) => (b.dateEarned ?? '').localeCompare(a.dateEarned ?? '');

export function Awards() {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [awards, setAwards] = useState<Achievement[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [streaks, setStreaks] = useState<AwardCheck['streaks']>();

  const load = () =>
    void run(async () => {
      const page = await api<Page<Achievement>>('/data/achievements?limit=30');
      setAwards(page.items);
      setCursor(page.nextCursor);
      let remaining = 1;
      while (remaining > 0) {
        const check = await api<AwardCheck>('/awards/check', 'POST');
        setStreaks(check.streaks);
        setAwards((shown = []) => {
          const known = new Set(shown.map((award) => award.id));
          return [...shown, ...check.created.filter((award) => !known.has(award.id))].sort(byNewest);
        });
        // Nothing saved means nothing more will be, so this cannot go round for ever.
        remaining = check.created.length > 0 ? check.remaining : 0;
      }
      awardsChecked.set(todayInKuwait());
    });
  useEffect(load, []);

  const more = () =>
    void run(async () => {
      const page = await api<Page<Achievement>>(
        `/data/achievements?limit=30&cursor=${encodeURIComponent(cursor ?? '')}`,
      );
      setCursor(page.nextCursor);
      setAwards((shown = []) => {
        const known = new Set(shown.map((award) => award.id));
        return [...shown, ...page.items.filter((award) => !known.has(award.id))].sort(byNewest);
      });
    });

  return (
    <div className="columns">
      <section className="card">
        <h2>{t.currentStreaks}</h2>
        {streaks ? (
          <dl className="tiles">
            {(
              [
                [t.weeksAtGoal, streaks.weeks],
                [t.daysLogging, streaks.logged],
                [t.daysProtein, streaks.protein],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="tile">
                <dt>{label}</dt>
                <dd>
                  <strong>{number(value)}</strong>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          !error && <p role="status">{t.checkingAwards}</p>
        )}
      </section>
      <section className="card">
        <h2>{t.awards}</h2>
        <ErrorMessage code={error} onRetry={load} />
        {awards && awards.length > 0 && <AwardList awards={awards} />}
        {awards?.length === 0 && !busy && !error && <p className="muted">{t.noAwards}</p>}
        {busy && <p role="status">{t.checkingAwards}</p>}
        {cursor && !busy && (
          <button type="button" onClick={more}>
            {t.showMore}
          </button>
        )}
      </section>
    </div>
  );
}
