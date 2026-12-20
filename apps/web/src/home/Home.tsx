import { addDays, summarizeNutrition, weekStart, type AwardCheck, type Dashboard } from '@fitness/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api.ts';
import { Summary, Water } from '../nutrition/NutritionDay.tsx';
import type { ProgressTab } from '../progress/Progress.tsx';
import { ErrorMessage, useApp, useTask } from '../ui.tsx';
import { draftStore } from '../workouts/draft.ts';
import { AwardList, type Achievement } from './Awards.tsx';
import { awardsChecked } from './checked.ts';

export type OpenScreen = (
  screen: 'home' | 'nutrition' | 'workouts' | 'progress' | 'settings',
  progressTab?: ProgressTab,
) => void;

function WorkoutCard({ data, open }: { data: Dashboard['workout']; open: OpenScreen }) {
  const { t } = useApp();
  // This device may know about a workout before Notion does.
  const draft = useSyncExternalStore(draftStore.subscribe, draftStore.get);
  const active = draft?.session.name ?? data.active;
  const name = active ?? data.done ?? data.planned;
  return (
    <section className="card">
      <div className="row">
        <h2>{t.todaysWorkout}</h2>
        {active ? (
          <span className="small">{t.workoutActive}</span>
        ) : (
          data.done && <span className="good small">{t.workoutDone}</span>
        )}
      </div>
      {name ? (
        <p className="headline">
          <bdi>{name}</bdi>
        </p>
      ) : (
        <p className="muted">{t.restToday}</p>
      )}
      <button
        type="button"
        className={active || (data.planned && !data.done) ? 'primary' : undefined}
        onClick={() => open('workouts')}
      >
        {active ? t.continueNow : t.openWorkouts}
      </button>
    </section>
  );
}

function WeekCard({
  today,
  week,
  nutrition,
}: {
  today: string;
  week: Dashboard['week'];
  nutrition: Dashboard['nutrition'];
}) {
  const { t, number, language, date } = useApp();
  const monday = weekStart(today);
  // Today is not over, so it would pull the average down.
  const food = summarizeNutrition(nutrition.filter((day) => day.date < today));
  const initial = new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'en-GB', {
    weekday: 'narrow',
    timeZone: 'UTC',
  });
  const fill = (text: string, values: Record<string, number>) =>
    Object.entries(values).reduce((all, [key, value]) => all.replace(`{${key}}`, number(value)), text);
  return (
    <section className="card">
      <div className="row">
        <h2>{t.thisWeek}</h2>
        <p className="figure">{fill(t.workoutsOf, { count: week.workoutDates.length, goal: week.goal })}</p>
      </div>
      <ol className="week">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => {
          const done = week.workoutDates.includes(day);
          return (
            <li
              key={day}
              data-done={done || undefined}
              aria-current={day === today ? 'date' : undefined}
              aria-label={`${date(day)}: ${done ? t.workoutOn : t.noWorkoutOn}`}
            >
              <span aria-hidden="true">{initial.format(new Date(`${day}T00:00:00Z`))}</span>
              <span className="day-mark" aria-hidden="true">
                {done && '✓'}
              </span>
            </li>
          );
        })}
      </ol>
      {week.streak > 0 && <p className="muted small">{fill(t.weekStreak, { count: week.streak })}</p>}
      {food.average && (
        <>
          <dl className="facts">
            <div>
              <dt>{t.averageCalories}</dt>
              <dd>
                {number(food.average.calories)} {t.kcal}
              </dd>
            </div>
            {food.targetDays > 0 && (
              <div>
                <dt>{t.proteinReached}</dt>
                <dd>{fill(t.daysOf, { count: food.proteinDays, total: food.targetDays })}</dd>
              </div>
            )}
          </dl>
          <p className="muted small">{t.untilYesterday}</p>
        </>
      )}
    </section>
  );
}

function WeightCard({ weight, open }: { weight: Dashboard['weight']; open: OpenScreen }) {
  const { t, number } = useApp();
  return (
    <section className="card">
      <h2>{t.bodyWeight}</h2>
      {weight ? (
        <>
          <p className="headline">
            {number(weight.average, 1)} <span className="muted small">{t.kg}</span>
          </p>
          <p className="muted small">
            {t.weeklyAverage}
            {weight.change !== null && (
              <>
                {' · '}
                <bdi dir="ltr">
                  {weight.change > 0 ? '+' : weight.change < 0 ? '−' : '±'}
                  {number(Math.abs(weight.change), 1)}
                </bdi>{' '}
                {t.kg} {t.sinceLastWeek}
              </>
            )}
          </p>
        </>
      ) : (
        <p className="muted">{t.noWeightYet}</p>
      )}
      <button type="button" onClick={() => open('progress', 'body')}>
        {t.openBody}
      </button>
    </section>
  );
}

function RecoveryCard({ day, today, open }: { day: Dashboard['recovery']; today: string; open: OpenScreen }) {
  const { t, number, date } = useApp();
  const facts: [string, string][] = [];
  const add = (label: string, value: number | null | undefined, unit = '', decimals = 0) => {
    if (value !== null && value !== undefined) facts.push([label, `${number(value, decimals)}${unit}`]);
  };
  add(t.recoveryScore, day?.whoop.recovery, t.percent);
  add(t.sleepHours, day?.sleepHours, ` ${t.hours}`, 1);
  add(t.strain, day?.whoop.strain, '', 1);
  add(t.energy, day?.energy, ' / 5');
  add(t.soreness, day?.soreness, ' / 5');
  add(t.fatigue, day?.fatigue, ' / 5');
  return (
    <section className="card">
      <div className="row">
        <h2>{t.recoveryToday}</h2>
        {day && day.date !== today && (
          <span className="muted small">{t.recoveryFrom.replace('{date}', date(day.date))}</span>
        )}
      </div>
      {facts.length > 0 ? (
        <dl className="facts">
          {facts.slice(0, 4).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted">{t.noCheckInToday}</p>
      )}
      <button type="button" onClick={() => open('progress', 'recovery')}>
        {t.openRecovery}
      </button>
    </section>
  );
}

export function Home({ open }: { open: OpenScreen }) {
  const { t } = useApp();
  const { error, run } = useTask();
  const [data, setData] = useState<Dashboard>();
  const [fresh, setFresh] = useState<Achievement[]>([]);
  const load = () => void run(async () => setData(await api<Dashboard>('/dashboard')));
  useEffect(load, []);

  // Once a day, and after each workout, look for new awards behind the scenes.
  const today = data?.date;
  useEffect(() => {
    if (!today || awardsChecked.get() === today) return;
    let current = true;
    api<AwardCheck>('/awards/check', 'POST').then(
      (check) => {
        awardsChecked.set(today);
        const recent = check.created.filter((award) => (award.dateEarned ?? '') >= addDays(today, -1));
        if (current) setFresh(recent);
      },
      // The awards page tries again and explains any problem.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [today]);

  if (!data) {
    return error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>;
  }
  const eaten = data.nutrition.at(-1)!;
  const awards = [...fresh, ...data.awards.filter((a) => !fresh.some((b) => b.id === a.id))].slice(0, 3);
  return (
    <>
      {fresh.length > 0 && (
        <section className="card celebrate" role="status">
          <h2>{t.newAward}</h2>
          <AwardList awards={fresh.slice(0, 3)} />
        </section>
      )}
      <div className="columns">
        <div className="stack">
          <Summary eaten={eaten} target={eaten.target} onSetTargets={() => open('settings')} />
          <Water
            date={data.date}
            waterMl={eaten.waterMl}
            target={data.waterTarget}
            onChange={(waterMl) =>
              setData({ ...data, nutrition: [...data.nutrition.slice(0, -1), { ...eaten, waterMl }] })
            }
          />
        </div>
        <div className="stack">
          <WorkoutCard data={data.workout} open={open} />
          <WeekCard today={data.date} week={data.week} nutrition={data.nutrition} />
          <div className="pair">
            <WeightCard weight={data.weight} open={open} />
            <RecoveryCard day={data.recovery} today={data.date} open={open} />
          </div>
          {awards.length > 0 && fresh.length === 0 && (
            <section className="card">
              <div className="row">
                <h2>{t.latestAwards}</h2>
                <button type="button" onClick={() => open('progress', 'awards')}>
                  {t.allAwards}
                </button>
              </div>
              <AwardList awards={awards} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
