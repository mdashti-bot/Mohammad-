import {
  amountInBasis,
  basisUnit,
  MACROS,
  macrosFor,
  MEALS,
  type FoodCandidate,
  type Macros,
  type Meal,
  type Page,
  type Row,
  type Unit,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type FailureCode } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, failureCode, Field, useApp, useTask } from '../ui.tsx';
import { FoodForm } from './FoodForm.tsx';

type Food = Row<'foods'>;
type Entry = Row<'foodLog'>;
type Step =
  | { name: 'search' }
  | { name: 'amount'; food: Food | FoodCandidate }
  | { name: 'form'; food?: Food; candidate?: FoodCandidate; initialName?: string };

const isSaved = (food: Food | FoodCandidate): food is Food => 'id' in food;

function useFoodName() {
  const { language } = useApp();
  return (food: Food | FoodCandidate) =>
    (language === 'ar' && 'arabicName' in food && food.arabicName) || food.name || '';
}

export function MacroLine({ values }: { values: Macros }) {
  const { t, number } = useApp();
  return (
    <span className="macro-line">
      <span>
        {t.protein} {number(values.protein, 1)}
      </span>
      <span>
        {t.carbs} {number(values.carbs, 1)}
      </span>
      <span>
        {t.fat} {number(values.fat, 1)}
      </span>
    </span>
  );
}

function FoodList({
  title,
  foods,
  onPick,
}: {
  title: string;
  foods: (Food | FoodCandidate)[];
  onPick: (food: Food | FoodCandidate) => void;
}) {
  const { t, number } = useApp();
  const nameOf = useFoodName();
  return (
    <section>
      <h3>{title}</h3>
      {foods.length === 0 && <p className="muted">{t.noResults}</p>}
      <ul className="list">
        {foods.map((food) => (
          <li key={isSaved(food) ? food.id : food.sourceId}>
            <button type="button" className="item" onClick={() => onPick(food)}>
              <span className="item-main">
                <bdi>{nameOf(food)}</bdi>
                <span className="muted">
                  {[
                    food.brand,
                    'preparation' in food &&
                      (food.preparation === 'Raw' || food.preparation === 'Cooked') &&
                      t[food.preparation],
                    food.basis && t[food.basis as 'per 100 g'],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="figure">
                {number(food.calories ?? 0)} <span className="muted">{t.kcal}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Favourites, then foods from recent log entries, newest first and each only once. */
async function loadSuggestions(): Promise<{ favorites: Food[]; recent: Food[] }> {
  const [favorites, log] = await Promise.all([
    api<Page<Food>>('/data/foods?favorite=true&archived=false&limit=30'),
    api<Page<Entry>>('/data/foodLog?limit=50'),
  ]);
  const known = new Set(favorites.items.map((food) => food.id));
  const ids = [...new Set(log.items.flatMap((entry) => entry.food))].filter((id) => !known.has(id));
  const recent = await Promise.all(
    ids.slice(0, 8).map((id) => api<Food>(`/data/foods/${id}`).catch(() => null)),
  );
  return {
    favorites: favorites.items,
    recent: recent.filter((food) => food !== null && !food.archived) as Food[],
  };
}

function Search({
  onPick,
  onNew,
}: {
  onPick: (food: Food | FoodCandidate) => void;
  onNew: (name: string) => void;
}) {
  const { t, onSessionEnded } = useApp();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<{ favorites: Food[]; recent: Food[] }>();
  const [mine, setMine] = useState<{ query: string; foods: Food[] }>();
  const [usda, setUsda] = useState<{ query: string; foods: FoodCandidate[] }>();
  const [branded, setBranded] = useState(false);
  const [error, setError] = useState<FailureCode>();
  const usdaTask = useTask();
  const term = query.trim();

  const failed = (failure: unknown) => {
    const code = failureCode(failure);
    if (code === 'unauthorized') onSessionEnded();
    else setError(code);
  };

  useEffect(() => {
    loadSuggestions().then(setSuggestions, failed);
  }, []);

  useEffect(() => {
    if (term.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      api<Page<Food>>(`/data/foods?archived=false&limit=30&q=${encodeURIComponent(term)}`).then(
        (page) => {
          if (current) {
            setError(undefined);
            setMine({ query: term, foods: page.items });
          }
        },
        (failure) => current && failed(failure),
      );
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term]);

  function searchUsda(event: FormEvent) {
    event.preventDefault();
    if (term.length < 2) return;
    void usdaTask.run(async () => {
      const foods = await api<FoodCandidate[]>(
        `/nutrition/search?q=${encodeURIComponent(term)}&branded=${branded}`,
      );
      setUsda({ query: term, foods });
    });
  }

  const searching = term.length >= 2;
  return (
    <div className="stack">
      <form className="stack" onSubmit={searchUsda} role="search">
        <Field label={t.searchFood} value={query} onChange={setQuery} autoFocus />
        {searching && (
          <>
            <div className="row">
              <Choice
                label={t.searchUsda}
                value={branded ? 'branded' : 'generic'}
                onChange={(value) => setBranded(value === 'branded')}
                options={[
                  { value: 'generic', label: t.usdaGeneric },
                  { value: 'branded', label: t.usdaBranded },
                ]}
              />
              <button type="submit" disabled={usdaTask.busy}>
                {usdaTask.busy ? t.loading : t.searchUsda}
              </button>
            </div>
            <p className="muted small">{t.usdaHint}</p>
          </>
        )}
      </form>
      <ErrorMessage code={usdaTask.error ?? error} />
      {searching ? (
        <>
          {mine ? (
            <FoodList title={t.yourFoods} foods={mine.foods} onPick={onPick} />
          ) : (
            !error && <p role="status">{t.loading}</p>
          )}
          {usda?.query === term && (
            <FoodList title={t.usdaResults} foods={usda.foods} onPick={onPick} />
          )}
        </>
      ) : suggestions ? (
        <>
          {suggestions.favorites.length > 0 && (
            <FoodList title={t.favorites} foods={suggestions.favorites} onPick={onPick} />
          )}
          {suggestions.recent.length > 0 && (
            <FoodList title={t.recent} foods={suggestions.recent} onPick={onPick} />
          )}
          {suggestions.favorites.length + suggestions.recent.length === 0 && (
            <p className="muted">{t.emptyFoods}</p>
          )}
        </>
      ) : (
        !error && <p role="status">{t.loading}</p>
      )}
      <button type="button" onClick={() => onNew(term)}>
        {t.newFood}
      </button>
    </div>
  );
}

/** Saves a USDA food the first time it is used, and reuses that copy afterwards. */
async function saveCandidate(candidate: FoodCandidate): Promise<Food> {
  const existing = await api<Page<Food>>(`/data/foods?source=USDA&sourceId=${candidate.sourceId}&limit=1`);
  if (existing.items[0]) return existing.items[0];
  return api<Food>('/data/foods', 'POST', { ...candidate, source: 'USDA' });
}

function Amount({
  food,
  date,
  initialMeal,
  onEdit,
  onChanged,
  onLogged,
}: {
  food: Food | FoodCandidate;
  date: string;
  initialMeal: Meal;
  onEdit: (food: Food) => void;
  onChanged: (food: Food) => void;
  onLogged: (entry: Entry) => void;
}) {
  const { t, number } = useApp();
  const nameOf = useFoodName();
  const { busy, error, run } = useTask();
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<Unit>(basisUnit(food));
  const [meal, setMeal] = useState(initialMeal);
  const [showErrors, setShowErrors] = useState(false);
  // Kept across retries, so trying again after a lost connection cannot log the food twice.
  const [entryId] = useState(() => crypto.randomUUID());
  const checked = readNumbers(t, { amount }, { amount: { min: 0.1, max: 10_000 } });
  const quantity = checked.values.amount;
  const measured = quantity === null ? null : amountInBasis(food, quantity, unit);
  const preview = macrosFor(food, measured ?? 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!checked.valid) return;
    void run(async () => {
      const saved = isSaved(food) ? food : await saveCandidate(food);
      const body = { entryId, date, meal, food: [saved.id], amount: quantity, unit };
      onLogged(await api<Entry>('/nutrition/log', 'POST', body));
    });
  }

  const units: Unit[] = food.servingSize ? [basisUnit(food), 'serving'] : [basisUnit(food)];
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div>
        <h3>
          <bdi>{nameOf(food)}</bdi>
        </h3>
        <p className="muted">
          {number(food.calories ?? 0)} {t.kcal} {food.basis && t[food.basis as 'per 100 g']}
        </p>
      </div>
      <div className="grid-2">
        <Field
          label={t.amount}
          numeric
          autoFocus
          value={amount}
          onChange={setAmount}
          error={showErrors ? checked.errors.amount : undefined}
        />
        <Choice
          label={t.unit}
          value={unit}
          onChange={setUnit}
          options={units.map((value) => ({
            value,
            label:
              value === 'serving'
                ? `${t.serving} (${number(food.servingSize ?? 0, 1)} ${t[basisUnit(food)]})`
                : t[value],
          }))}
        />
      </div>
      <Choice
        label={t.meal}
        value={meal}
        onChange={setMeal}
        options={MEALS.map((value) => ({ value, label: t[value] }))}
      />
      <dl className="preview" aria-live="polite">
        {MACROS.map((macro) => (
          <div key={macro}>
            <dt>{t[macro]}</dt>
            <dd>
              {number(preview[macro], 1)} <span className="muted">{macro === 'calories' ? t.kcal : t.g}</span>
            </dd>
          </div>
        ))}
      </dl>
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : `${t.addTo} ${t[meal]}`}
      </button>
      {isSaved(food) && (
        <div className="row">
          <button
            type="button"
            aria-pressed={food.favorite}
            disabled={busy}
            onClick={() =>
              void run(async () =>
                onChanged(await api<Food>(`/data/foods/${food.id}`, 'PATCH', { favorite: !food.favorite })),
              )
            }
          >
            <span aria-hidden="true">{food.favorite ? '★' : '☆'}</span> {t.favorite}
          </button>
          <button type="button" onClick={() => onEdit(food)}>
            {t.editFood}
          </button>
        </div>
      )}
    </form>
  );
}

const hasAllValues = (food: FoodCandidate) => MACROS.every((macro) => food[macro] !== null);

export function AddFood({
  date,
  meal,
  onClose,
  onLogged,
}: {
  date: string;
  meal: Meal;
  onClose: () => void;
  onLogged: (entry: Entry) => void;
}) {
  const { t } = useApp();
  const [step, setStep] = useState<Step>({ name: 'search' });

  const title = step.name === 'form' ? (step.food ? t.editFood : t.newFood) : t.addFood;
  return (
    <Dialog title={title} onClose={onClose}>
      {step.name !== 'search' && (
        <button type="button" className="back" onClick={() => setStep({ name: 'search' })}>
          {t.back}
        </button>
      )}
      {step.name === 'search' && (
        <Search
          onPick={(food) =>
            setStep(
              isSaved(food) || hasAllValues(food)
                ? { name: 'amount', food }
                : { name: 'form', candidate: food },
            )
          }
          onNew={(initialName) => setStep({ name: 'form', initialName })}
        />
      )}
      {step.name === 'form' && (
        <FoodForm
          food={step.food}
          candidate={step.candidate}
          initialName={step.initialName}
          onSaved={(food) => setStep({ name: 'amount', food })}
        />
      )}
      {step.name === 'amount' && (
        <Amount
          food={step.food}
          date={date}
          initialMeal={meal}
          onEdit={(food) => setStep({ name: 'form', food })}
          onChanged={(food) => setStep({ name: 'amount', food })}
          onLogged={onLogged}
        />
      )}
    </Dialog>
  );
}

/** Changes or deletes something already logged. */
export function EditEntry({
  entry,
  onClose,
  onSave,
  onDelete,
}: {
  entry: Entry;
  onClose: () => void;
  onSave: (amount: number, meal: Meal) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const [amount, setAmount] = useState(asText(entry.amount));
  const [meal, setMeal] = useState((entry.meal as Meal | null) ?? 'Snack');
  const [confirming, setConfirming] = useState(false);
  const checked = readNumbers(t, { amount }, { amount: { min: 0.1, max: 10_000 } });

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = checked.values.amount;
    if (value !== null) void run(() => onSave(value, meal));
  }
  return (
    <Dialog title={t.editEntry} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <h3>
          <bdi>{entry.name}</bdi>
        </h3>
        <Field
          label={t.amount}
          suffix={entry.unit ? t[entry.unit as Unit] : undefined}
          numeric
          value={amount}
          onChange={setAmount}
          error={checked.errors.amount}
        />
        <Choice
          label={t.meal}
          value={meal}
          onChange={setMeal}
          options={MEALS.map((value) => ({ value, label: t[value] }))}
        />
        <ErrorMessage code={error} />
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </button>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => (confirming ? void run(onDelete) : setConfirming(true))}
        >
          {confirming ? t.confirmDelete : t.deleteEntry}
        </button>
      </form>
    </Dialog>
  );
}
