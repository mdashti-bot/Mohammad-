import {
  comparePeriods,
  MACROS,
  summarizeNutrition,
  todayInKuwait,
  type Macro,
  type NutritionDay,
  type NutritionSummary,
} from '@fitness/shared';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Bars } from '../progress/charts.tsx';
import { ErrorMessage, Meter, useApp, useTask } from '../ui.tsx';

function Averages({ now, before, beforeLabel }: { now: NutritionSummary; before: NutritionSummary; beforeLabel: string }) {
  const { t, number } = useApp();
  if (!now.average) return null;
  const unit = (macro: Macro) => (macro === 'calories' ? t.kcal : t.g);
  return (
    <ul className="meters">
      {MACROS.map((macro) => {
        const value = now.average![macro];
        const target = now.averageTarget?.[macro];
        return (
          <li key={macro}>
            <span>{t[macro]}</span>
            <span className="figure">
              {number(value)}
              {target ? ` ${t.ofTarget} ${number(target)}` : ''} {unit(macro)}
            </span>
            {target ? <Meter label={t[macro]} value={value} target={target} kind={macro} /> : null}
            {before.average && (
              <span className="muted small">
                {beforeLabel}: {number(before.average[macro])} {unit(macro)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Report() {
  const { t, number, date, shortDate } = useApp();
  const { error, run } = useTask();
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [data, setData] = useState<{ period: string; days: NutritionDay[] }>();
  const today = todayInKuwait();
  const { current, previous } = comparePeriods(period, today);
  const load = () =>
    void run(async () => {
      const days = await api<NutritionDay[]>(`/nutrition/report?from=${previous.from}&to=${current.to}`);
      setData({ period, days });
    });
  useEffect(load, [period]);

  const tabs = (
    <div className="tabs" role="group" aria-label={t.reportTab}>
      {(['week', 'month'] as const).map((value) => (
        <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}>
          {value === 'week' ? t.reportWeek : t.reportMonth}
        </button>
      ))}
    </div>
  );
  if (data?.period !== period) {
    return (
      <>
        {tabs}
        {error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>}
      </>
    );
  }
  const within = (from: string, to: string) => data.days.filter((day) => day.date >= from && day.date <= to);
  const shown = within(current.from, current.to);
  // Half a day would pull the averages down, so today counts only when there is nothing else yet.
  const finished = shown.filter((day) => day.date < today);
  const partial = finished.some((day) => day.entries > 0);
  const now = summarizeNutrition(partial ? finished : shown);
  const before = summarizeNutrition(
    within(previous.from, previous.to).filter((day) => !partial || day.date < previous.to),
  );
  const ofDays = (count: number, total: number) =>
    t.ofDays.replace('{count}', number(count)).replace('{total}', number(total));
  const facts: [string, string][] = [
    [t.daysLogged, ofDays(now.loggedDays, now.days)],
    ...(now.targetDays > 0
      ? ([
          [t.proteinReached, ofDays(now.proteinDays, now.targetDays)],
          [t.caloriesClose, ofDays(now.calorieDays, now.targetDays)],
        ] as [string, string][])
      : []),
    ...(now.averageWater !== null
      ? ([[t.averageWater, `${number(now.averageWater)} ${t.ml}`]] as [string, string][])
      : []),
  ];
  return (
    <>
      {tabs}
      {now.loggedDays === 0 ? (
        <p className="muted">{t.nothingToReport}</p>
      ) : (
        <div className="columns">
          <section className="card">
            <h2>{t.dailyAverage}</h2>
            <p className="muted small">{t.averageNote}</p>
            <Averages now={now} before={before} beforeLabel={period === 'week' ? t.beforeWeek : t.beforeMonth} />
          </section>
          <div className="stack">
            <section className="card">
              <dl className="tiles">
                {facts.map(([label, value]) => (
                  <div key={label} className="tile">
                    <dt>{label}</dt>
                    <dd>
                      <strong className="tile-text">{value}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="card">
              <h2>{t.caloriesByDay}</h2>
              <Bars
                label={t.caloriesByDay}
                unit={t.kcal}
                valueLabel={t.eaten}
                targetLabel={t.targetLine}
                items={shown.map((day) => ({
                  key: day.date,
                  axis: shortDate(day.date),
                  title: date(day.date),
                  value: day.calories,
                  target: day.target?.calories ?? null,
                }))}
              />
            </section>
          </div>
        </div>
      )}
    </>
  );
}
