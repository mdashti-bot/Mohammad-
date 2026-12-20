import {
  addDays,
  comparePeriods,
  exerciseHistories,
  setsPerMuscle,
  todayInKuwait,
  totalsFor,
  weeklyVolume,
  type FinishedWorkout,
  type Library,
  type Period,
  type Totals,
} from '@fitness/shared';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Choice, ErrorMessage, useApp, useTask } from '../ui.tsx';
import { optionText, useNames, useSetText } from '../workouts/shared.tsx';
import { Bars, RankedBars, TimeChart } from './charts.tsx';

/** Short periods still show enough weeks to see a pattern. */
const MIN_WEEKS = 8;

async function loadWorkouts(onPreparing: () => void): Promise<FinishedWorkout[]> {
  const workouts = await api<FinishedWorkout[]>('/progress');
  const missing = workouts.filter((workout) => workout.summary === null);
  if (missing.length > 0) onPreparing();
  const rebuilt = new Map<string, FinishedWorkout>();
  for (const { id } of missing) {
    rebuilt.set(id, await api<FinishedWorkout>('/progress/rebuild', 'POST', { session: id }));
  }
  return workouts.map((workout) => rebuilt.get(workout.id) ?? workout);
}

function Tile({
  label,
  now,
  before,
  unit,
}: {
  label: string;
  now: number;
  before: number | null;
  unit?: string;
}) {
  const { t, number } = useApp();
  const change = before === null ? null : now - before;
  return (
    <div className="tile">
      <dt>{label}</dt>
      <dd>
        <strong>
          {number(now)} {unit}
        </strong>
        {change !== null && (
          <span className="muted small">
            <bdi dir="ltr">
              {change > 0 ? '+' : change < 0 ? '−' : '±'}
              {number(Math.abs(change))}
            </bdi>{' '}
            ({number(before!)} {t.before})
          </span>
        )}
      </dd>
    </div>
  );
}

export function Training({ period }: { period: Period }) {
  const { t, number, date, shortDate } = useApp();
  const nameOf = useNames();
  const setText = useSetText();
  const { error, run } = useTask();
  const [data, setData] = useState<{ workouts: FinishedWorkout[]; library: Library }>();
  const [preparing, setPreparing] = useState(false);
  const [selected, setSelected] = useState<string>();
  const load = () =>
    void run(async () => {
      const [workouts, library] = await Promise.all([
        loadWorkouts(() => setPreparing(true)),
        api<Library>('/workouts/library'),
      ]);
      setData({ workouts, library });
    });
  useEffect(load, []);

  if (!data) {
    if (error) return <ErrorMessage code={error} onRetry={load} />;
    return <p role="status">{preparing ? t.recalculating : t.loading}</p>;
  }
  const { workouts, library } = data;
  if (workouts.length === 0) return <p className="muted">{t.noTraining}</p>;

  const today = todayInKuwait();
  const { current, previous } = comparePeriods(period, today);
  const now = totalsFor(workouts, current);
  const before = totalsFor(workouts, previous);
  // With nothing recorded before, "+12" would only say that logging began.
  const past = (key: keyof Totals) => (before.workouts > 0 ? before[key] : null);

  const earliest = addDays(today, -7 * (MIN_WEEKS - 1));
  const chartRange = { from: current.from < earliest ? current.from : earliest, to: today };
  const weeks = weeklyVolume(workouts, chartRange);
  const weekDate = (week: string) => t.weekOf.replace('{date}', shortDate(week));
  const muscles = setsPerMuscle(
    workouts,
    current,
    (id) => library.exercises.find((exercise) => exercise.id === id)?.muscleGroup,
  );

  const histories = exerciseHistories(workouts).map((history) => {
    const exercise = nameOf(library.exercises.find((e) => e.id === history.exercise)) || t.Other;
    const equipment = nameOf(library.equipment.find((e) => e.id === history.equipment));
    return { ...history, title: equipment ? `${exercise} · ${equipment}` : exercise };
  });
  const history = histories.find(({ key }) => key === selected) ?? histories[0];
  // Bodyweight exercises have no load to estimate from, so their reps are shown instead.
  const weighted = (history?.best1rm.value ?? 0) > 0;
  // One point a day, the best of it, even after two workouts on the same day.
  const bestOfDay = new Map<string, number>();
  for (const entry of history?.entries ?? []) {
    if (entry.date < chartRange.from) continue;
    const value = weighted ? entry.best1rm : entry.topReps;
    bestOfDay.set(entry.date, Math.max(value, bestOfDay.get(entry.date) ?? 0));
  }
  const strength = [...bestOfDay].map(([day, value]) => ({ date: day, value }));

  return (
    <div className="stack">
      <section className="card">
        <h2>{t.totals}</h2>
        {before.workouts > 0 && (
          <p className="muted small">
            {period === 'week' ? t.comparedWeek : period === 'month' ? t.comparedMonth : t.comparedLonger}
          </p>
        )}
        <dl className="tiles">
          <Tile label={t.workoutsDone} now={now.workouts} before={past('workouts')} />
          <Tile label={t.setsDone} now={now.sets} before={past('sets')} />
          <Tile label={t.repsDone} now={now.reps} before={past('reps')} />
          <Tile label={t.volume} now={now.volume} before={past('volume')} unit={t.kg} />
        </dl>
      </section>
      <div className="columns">
        <div className="stack">
          <section className="card">
            <h2>{t.weeklyVolumeTitle}</h2>
            <p className="muted small">{t.volumeNote}</p>
            <Bars
              label={t.weeklyVolumeTitle}
              unit={t.kg}
              noteLabel={t.workoutsDone}
              items={weeks.map((week) => ({
                key: week.week,
                axis: shortDate(week.week, weeks.length > 45),
                title: weekDate(week.week),
                value: week.volume,
                note: number(week.workouts),
              }))}
            />
          </section>
          <section className="card">
            <h2>{t.musclesTitle}</h2>
            {muscles.length > 0 ? (
              <RankedBars
                rows={muscles.map(({ muscle, sets }) => ({ label: optionText(t, muscle), value: sets }))}
              />
            ) : (
              <p className="muted">{t.nothingInPeriod}</p>
            )}
          </section>
        </div>
        {history && (
          <section className="card">
            <h2>{t.strengthTitle}</h2>
            <Choice
              label={t.exerciseLabel}
              value={history.key}
              options={histories.map(({ key, title }) => ({ value: key, label: title }))}
              onChange={setSelected}
            />
            <h3>{weighted ? t.estimated1rm : t.topRepsTitle}</h3>
            {strength.length > 0 ? (
              <TimeChart
                key={history.key}
                label={`${history.title}: ${weighted ? t.estimated1rm : t.topRepsTitle}`}
                lineLabel={weighted ? t.estimated1rm : t.topRepsTitle}
                line={strength}
                range={chartRange}
                unit={weighted ? t.kg : t.reps}
                whole={!weighted}
              />
            ) : (
              <p className="muted">{t.nothingInPeriod}</p>
            )}
            {weighted && <p className="muted small">{t.estimateNote}</p>}
            <h3>{t.records}</h3>
            <dl className="facts">
              {weighted ? (
                <>
                  <div>
                    <dt>{t.heaviest}</dt>
                    <dd>
                      <bdi>{setText({ weightKg: history.heaviest.weight, reps: history.heaviest.reps })}</bdi>
                      <span className="muted"> · {date(history.heaviest.date)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{t.bestEstimate}</dt>
                    <dd>
                      {number(history.best1rm.value, 1)} {t.kg}
                      <span className="muted"> · {date(history.best1rm.date)}</span>
                    </dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt>{t.topRepsTitle}</dt>
                  <dd>
                    {number(history.mostReps.reps)}
                    <span className="muted"> · {date(history.mostReps.date)}</span>
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}
      </div>
    </div>
  );
}
