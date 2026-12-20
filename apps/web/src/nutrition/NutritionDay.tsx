import {
  addDays,
  MEALS,
  rescale,
  sumMacros,
  todayInKuwait,
  type DaySummary,
  type Ingredient,
  type Macros,
  type MaybeMacros,
  type Meal,
  type Row,
  type Unit,
} from '@fitness/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type FailureCode } from '../api.ts';
import { formatDate } from '../i18n.ts';
import { ErrorMessage, failureCode, Meter, useApp, useTask } from '../ui.tsx';
import { AddFood, EditEntry } from './AddFood.tsx';
import { DishForm } from './DishForm.tsx';
import { MacroLine } from './FoodPicker.tsx';

type Entry = Row<'foodLog'>;

function DatePicker({ date, onChange }: { date: string; onChange: (date: string) => void }) {
  const { t, language } = useApp();
  const today = todayInKuwait();
  return (
    <div className="date-bar">
      <button type="button" aria-label={t.previousDay} onClick={() => onChange(addDays(date, -1))}>
        <span className="arrow" aria-hidden="true">
          ‹
        </span>
      </button>
      <div className="date-choice">
        <strong>{date === today ? t.today : formatDate(language, date)}</strong>
        <input
          type="date"
          aria-label={t.chooseDate}
          max={today}
          value={date}
          onChange={(event) => event.target.value && onChange(event.target.value)}
        />
      </div>
      <button
        type="button"
        aria-label={t.nextDay}
        disabled={date >= today}
        onClick={() => onChange(addDays(date, 1))}
      >
        <span className="arrow" aria-hidden="true">
          ›
        </span>
      </button>
    </div>
  );
}

export function Summary({
  eaten,
  target: goal,
  onSetTargets,
}: {
  eaten: Macros;
  target: MaybeMacros | null;
  onSetTargets: () => void;
}) {
  const { t, number } = useApp();
  const target = goal?.calories ?? 0;
  if (!goal) {
    return (
      <section className="card">
        <p className="hero">
          {number(eaten.calories)} <span>{t.caloriesEaten}</span>
        </p>
        <MacroLine values={eaten} />
        <div className="row">
          <p className="muted">{t.noTargets}</p>
          <button type="button" onClick={onSetTargets}>
            {t.setTargets}
          </button>
        </div>
      </section>
    );
  }
  const remaining = target - eaten.calories;
  return (
    <section className="card">
      <p className="hero">
        {number(Math.abs(remaining))} <span>{remaining >= 0 ? t.caloriesLeft : t.caloriesOver}</span>
      </p>
      <Meter label={t.calories} value={eaten.calories} target={target} kind="calories" />
      <p className="muted">
        {number(eaten.calories)} {t.ofTarget} {number(target)} {t.kcal}
      </p>
      <ul className="meters">
        {(['protein', 'carbs', 'fat'] as const).map((macro) => {
          const goalValue = goal[macro] ?? 0;
          const rest = goalValue - eaten[macro];
          return (
            <li key={macro}>
              <span>{t[macro]}</span>
              <span className="figure">
                {number(eaten[macro], 1)} {t.ofTarget} {number(goalValue)} {t.g}
              </span>
              <Meter label={t[macro]} value={eaten[macro]} target={goalValue} kind={macro} />
              <span className="muted small">
                {number(Math.abs(rest), 1)} {t.g} {rest >= 0 ? t.left : t.over}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Water({
  date,
  waterMl: drunk,
  target: goal,
  onChange,
}: {
  date: string;
  waterMl: number;
  target: number | null;
  onChange: (waterMl: number) => void;
}) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const target = goal ?? 0;
  const change = (amount: number) =>
    void run(async () => {
      const waterMl = Math.max(0, drunk + amount);
      onChange((await api<{ waterMl: number }>('/nutrition/water', 'POST', { date, waterMl })).waterMl);
    });
  return (
    <section className="card">
      <div className="row">
        <h2>{t.water}</h2>
        <p className="figure">
          {number(drunk)}
          {target > 0 && ` ${t.ofTarget} ${number(target)}`} {t.ml}
        </p>
      </div>
      {target > 0 && <Meter label={t.water} value={drunk} target={target} kind="water" />}
      <div className="buttons">
        {[-250, 250, 500].map((amount) => (
          <button
            key={amount}
            type="button"
            disabled={busy || (amount < 0 && drunk === 0)}
            onClick={() => change(amount)}
          >
            <bdi dir="ltr">
              {amount > 0 ? '+' : '−'}
              {Math.abs(amount)}
            </bdi>{' '}
            {t.ml}
          </button>
        ))}
      </div>
      <ErrorMessage code={error} />
    </section>
  );
}

function MealSection({
  meal,
  entries,
  onAdd,
  onEdit,
  onSaveMeal,
}: {
  meal: Meal;
  entries: Entry[];
  onAdd: () => void;
  onEdit: (entry: Entry) => void;
  onSaveMeal: () => void;
}) {
  const { t, number } = useApp();
  return (
    <section className="card">
      <div className="row">
        <h2>{t[meal]}</h2>
        {entries.length > 0 && (
          <p className="figure">
            {number(sumMacros(entries).calories)} <span className="muted">{t.kcal}</span>
          </p>
        )}
        <button type="button" aria-label={`${t.addTo} ${t[meal]}`} onClick={onAdd}>
          {t.add}
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="muted">{t.nothingLogged}</p>
      ) : (
        <ul className="list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="item" onClick={() => onEdit(entry)}>
                <span className="item-main">
                  <bdi>{entry.name}</bdi>
                  <span className="muted">
                    {number(entry.amount ?? 0, 1)} {entry.unit && t[entry.unit as Unit]}
                  </span>
                  <MacroLine values={sumMacros([entry])} />
                </span>
                <span className="figure">
                  {number(entry.calories ?? 0)} <span className="muted">{t.kcal}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {ingredientsOf(entries).length > 1 && (
        <div className="row start">
          <button type="button" onClick={onSaveMeal}>
            {t.saveAsMeal}
          </button>
        </div>
      )}
    </section>
  );
}

/** Entries that are single foods. Saved meals and recipes cannot be part of another meal. */
const ingredientsOf = (entries: Entry[]): Ingredient[] =>
  entries.flatMap(({ food, amount, unit }) =>
    food[0] && amount ? [{ food: food[0], amount, unit: (unit as Unit | null) ?? 'g' }] : [],
  );

const mealOf = (entry: Entry): Meal => (entry.meal as Meal | null) ?? 'Snack';

export function NutritionDay({ onSetTargets }: { onSetTargets: () => void }) {
  const { t, onSessionEnded } = useApp();
  const [date, setDate] = useState(todayInKuwait);
  const [day, setDay] = useState<DaySummary>();
  const [error, setError] = useState<FailureCode>();
  const [adding, setAdding] = useState<Meal>();
  const [editing, setEditing] = useState<Entry>();
  const [savingMeal, setSavingMeal] = useState<Meal>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setDay(undefined);
    setError(undefined);
    api<DaySummary>(`/nutrition/day?date=${date}`).then(
      (summary) => current && setDay(summary),
      (failure) => {
        if (!current) return;
        const code = failureCode(failure);
        if (code === 'unauthorized') onSessionEnded();
        else setError(code);
      },
    );
    return () => {
      current = false;
    };
  }, [date, attempt, onSessionEnded]);

  /** Changes the day on screen from the saved result, since Notion's lists can lag for a moment. */
  const update = useCallback(
    (forDate: string, change: (day: DaySummary) => DaySummary) =>
      setDay((shown) => (shown?.date === forDate ? change(shown) : shown)),
    [],
  );
  const withEntries = (change: (entries: Entry[]) => Entry[]) =>
    update(date, (shown) => ({ ...shown, entries: change(shown.entries) }));

  return (
    <>
      <DatePicker date={date} onChange={setDate} />
      <ErrorMessage code={error} onRetry={() => setAttempt(attempt + 1)} />
      {!day && !error && <p role="status">{t.loading}</p>}
      {day && (
        <div className="columns">
          <div className="stack">
            <Summary eaten={sumMacros(day.entries)} target={day.goal} onSetTargets={onSetTargets} />
            <Water
              date={day.date}
              waterMl={day.waterMl}
              target={day.goal?.waterMl ?? null}
              onChange={(waterMl) => update(day.date, (shown) => ({ ...shown, waterMl }))}
            />
          </div>
          <div className="stack">
            {MEALS.map((meal) => (
              <MealSection
                key={meal}
                meal={meal}
                entries={day.entries.filter((entry) => mealOf(entry) === meal)}
                onAdd={() => setAdding(meal)}
                onEdit={setEditing}
                onSaveMeal={() => setSavingMeal(meal)}
              />
            ))}
          </div>
        </div>
      )}
      {adding && (
        <AddFood
          date={date}
          meal={adding}
          onClose={() => setAdding(undefined)}
          onLogged={(entry) => {
            withEntries((entries) => [...entries.filter((e) => e.id !== entry.id), entry]);
            setAdding(undefined);
          }}
        />
      )}
      {day && savingMeal && (
        <DishForm
          dish={{ kind: 'savedMeals' }}
          initial={ingredientsOf(day.entries.filter((entry) => mealOf(entry) === savingMeal))}
          onClose={() => setSavingMeal(undefined)}
          onSaved={() => setSavingMeal(undefined)}
        />
      )}
      {editing && (
        <EditEntry
          entry={editing}
          onClose={() => setEditing(undefined)}
          onSave={async (amount, meal) => {
            const values = editing.amount ? rescale(editing, editing.amount, amount) : {};
            const saved = await api<Entry>(`/data/foodLog/${editing.id}`, 'PATCH', {
              amount,
              meal,
              ...values,
            });
            withEntries((entries) => entries.map((e) => (e.id === saved.id ? saved : e)));
            setEditing(undefined);
          }}
          onDelete={async () => {
            await api(`/data/foodLog/${editing.id}`, 'DELETE');
            withEntries((entries) => entries.filter((e) => e.id !== editing.id));
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
