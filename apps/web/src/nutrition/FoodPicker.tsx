import {
  MACROS,
  type FoodCandidate,
  type Macros,
  type Page,
  type Row,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type FailureCode } from '../api.ts';
import { Choice, ErrorMessage, failureCode, Field, useApp, useTask } from '../ui.tsx';
import { FoodForm } from './FoodForm.tsx';
import { Scanner } from './Scanner.tsx';

export type Food = Row<'foods'>;
type Entry = Row<'foodLog'>;

export const isSaved = (food: Food | FoodCandidate): food is Food => 'id' in food;

export function useFoodName() {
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
  onScan,
  children,
}: {
  onPick: (food: Food | FoodCandidate) => void;
  onNew: (name: string) => void;
  onScan: () => void;
  /** Other things that match the search, shown above the foods. */
  children?: (term: string) => ReactNode;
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
      <button type="button" onClick={onScan}>
        {t.scan}
      </button>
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
      {children?.(searching ? term.toLowerCase() : '')}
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

/** Saves a food from a public database the first time it is used, and reuses that copy afterwards. */
export async function saveCandidate(candidate: FoodCandidate): Promise<Food> {
  const existing = await api<Page<Food>>(`/data/foods?source=${encodeURIComponent(candidate.source)}&sourceId=${candidate.sourceId}&limit=1`);
  if (existing.items[0]) return existing.items[0];
  return api<Food>('/data/foods', 'POST', candidate);
}

const hasAllValues = (food: FoodCandidate) => MACROS.every((macro) => food[macro] !== null);

type Step =
  | { name: 'search' }
  | { name: 'scan' }
  | { name: 'form'; candidate?: FoodCandidate; initialName?: string; barcode?: string };

/** Finds a food by name or barcode, or adds one from its label. */
export function FoodPicker({
  onPick,
  children,
}: {
  onPick: (food: Food | FoodCandidate) => void;
  children?: (term: string) => ReactNode;
}) {
  const { t } = useApp();
  const [step, setStep] = useState<Step>({ name: 'search' });
  if (step.name === 'search') {
    return (
      <Search
        onPick={(food) =>
          isSaved(food) || hasAllValues(food) ? onPick(food) : setStep({ name: 'form', candidate: food })
        }
        onNew={(initialName) => setStep({ name: 'form', initialName })}
        onScan={() => setStep({ name: 'scan' })}
        children={children}
      />
    );
  }
  return (
    <div className="stack">
      <div>
        <button type="button" onClick={() => setStep({ name: 'search' })}>
          {t.back}
        </button>
      </div>
      {step.name === 'scan' ? (
        <Scanner
          onFound={({ food, candidate, barcode }) =>
            food ? onPick(food) : setStep({ name: 'form', candidate: candidate ?? undefined, barcode })
          }
        />
      ) : (
        <FoodForm
          candidate={step.candidate}
          initialName={step.initialName}
          barcode={step.barcode}
          onSaved={onPick}
        />
      )}
    </div>
  );
}
