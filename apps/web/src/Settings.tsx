import {
  caloriesFromMacros,
  todayInKuwait,
  type DaySummary,
  type Row,
  type SetupCheck,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api.ts';
import { asText, readNumbers } from './form.ts';
import { ErrorMessage, Field, useApp, useTask } from './ui.tsx';

const rules = {
  calories: { min: 500, max: 10_000 },
  protein: { min: 0, max: 1000 },
  carbs: { min: 0, max: 2000 },
  fat: { min: 0, max: 1000 },
  waterMl: { min: 0, max: 20_000, optional: true },
};
type Key = keyof typeof rules;

function TargetsForm({ goal }: { goal: Row<'goals'> | null }) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [inputs, setInputs] = useState<Record<Key, string>>({
    calories: asText(goal?.calories),
    protein: asText(goal?.protein),
    carbs: asText(goal?.carbs),
    fat: asText(goal?.fat),
    waterMl: asText(goal?.waterMl),
  });
  const [showErrors, setShowErrors] = useState(false);
  const [saved, setSaved] = useState(false);
  const { values, errors, valid } = readNumbers(t, inputs, rules);

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    setSaved(false);
    if (!valid) return;
    void run(async () => {
      await api('/nutrition/goal', 'POST', { effectiveFrom: todayInKuwait(), ...values });
      setSaved(true);
    });
  }

  const field = (key: Key, label: string, suffix: string) => (
    <Field
      label={label}
      suffix={suffix}
      numeric
      optional={key === 'waterMl'}
      value={inputs[key]}
      onChange={(value) => {
        setSaved(false);
        setInputs({ ...inputs, [key]: value });
      }}
      error={showErrors ? errors[key] : undefined}
    />
  );
  const { protein, carbs, fat } = values;
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid-2">
        {field('calories', t.calories, t.kcal)}
        {field('protein', t.protein, t.g)}
        {field('carbs', t.carbs, t.g)}
        {field('fat', t.fat, t.g)}
      </div>
      {protein !== null && carbs !== null && fat !== null && (
        <p className="muted">
          {t.macrosAddUp} {number(caloriesFromMacros({ protein, carbs, fat }))} {t.kcal}
        </p>
      )}
      {field('waterMl', t.water, t.ml)}
      <ErrorMessage code={error} />
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </button>
        <p className="good" role="status">
          {saved && t.saved}
        </p>
      </div>
    </form>
  );
}

function WeeklyGoal() {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [goal, setGoal] = useState<number>();
  const [saved, setSaved] = useState(false);
  const load = () => void run(async () => setGoal((await api<{ goal: number }>('/goals/weekly')).goal));
  useEffect(load, []);
  return (
    <section className="card">
      <h2>{t.weeklyGoal}</h2>
      <p className="muted">{t.weeklyGoalNote}</p>
      <div className="buttons" role="group" aria-label={`${t.weeklyGoal} (${t.daysAWeek})`}>
        {[1, 2, 3, 4, 5, 6, 7].map((days) => (
          <button
            key={days}
            type="button"
            className="narrow-button"
            aria-pressed={goal === days}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setSaved(false);
                await api('/goals/weekly', 'POST', { weeklyWorkoutGoal: days });
                setGoal(days);
                setSaved(true);
              })
            }
          >
            {number(days)}
          </button>
        ))}
      </div>
      <ErrorMessage code={error} onRetry={goal === undefined ? load : undefined} />
      <p className="good" role="status">
        {saved && t.saved}
      </p>
    </section>
  );
}

export function Settings({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useApp();
  const targets = useTask();
  const connection = useTask();
  const [day, setDay] = useState<DaySummary>();
  const [check, setCheck] = useState<SetupCheck>();

  const load = () =>
    void targets.run(async () => setDay(await api<DaySummary>(`/nutrition/day?date=${todayInKuwait()}`)));
  useEffect(load, []);

  return (
    <>
      <section className="card">
        <h2>{t.targets}</h2>
        <p className="muted">{t.targetsNote}</p>
        <ErrorMessage code={targets.error} onRetry={load} />
        {day ? <TargetsForm goal={day.goal} /> : !targets.error && <p role="status">{t.loading}</p>}
      </section>
      <WeeklyGoal />
      <section className="card">
        <div className="row">
          <h2>{t.database}</h2>
          <p role="status" className={check?.ready ? 'good' : undefined}>
            {check && (check.ready ? t.databaseReady : t.databaseProblems)}
          </p>
          <button
            type="button"
            disabled={connection.busy}
            onClick={() => void connection.run(async () => setCheck(await api<SetupCheck>('/setup/check')))}
          >
            {connection.busy ? t.loading : t.databaseCheck}
          </button>
        </div>
        <ErrorMessage code={connection.error} />
        {check && !check.ready && (
          <ul dir="ltr">
            {check.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
      </section>
      <div>
        <button type="button" onClick={onSignOut}>
          {t.signOut}
        </button>
      </div>
    </>
  );
}
