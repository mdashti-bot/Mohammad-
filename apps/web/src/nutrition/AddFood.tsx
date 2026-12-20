import {
  amountInBasis,
  basisUnit,
  MACROS,
  macrosFor,
  mealPortion,
  MEALS,
  recipePortion,
  type FoodCandidate,
  type Meal,
  type Row,
  type Unit,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';
import { loadDishes, type DishLists } from './Dishes.tsx';
import { FoodForm } from './FoodForm.tsx';
import { FoodPicker, isSaved, saveCandidate, useFoodName, type Food } from './FoodPicker.tsx';

type Entry = Row<'foodLog'>;
type Dish = Row<'savedMeals'> | Row<'recipes'>;
type Step =
  | { name: 'pick' }
  | { name: 'amount'; food: Food | FoodCandidate }
  | { name: 'dish'; dish: Dish }
  | { name: 'form'; food: Food };

const isRecipe = (dish: Dish): dish is Row<'recipes'> => 'cookedWeight' in dish;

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

function DishAmount({
  dish,
  date,
  initialMeal,
  onLogged,
}: {
  dish: Dish;
  date: string;
  initialMeal: Meal;
  onLogged: (entry: Entry) => void;
}) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const recipe = isRecipe(dish);
  const [amount, setAmount] = useState(recipe ? '' : '1');
  const [unit, setUnit] = useState<Unit>(recipe ? 'g' : 'serving');
  const [meal, setMeal] = useState(initialMeal);
  const [showErrors, setShowErrors] = useState(false);
  const [entryId] = useState(() => crypto.randomUUID());
  const checked = readNumbers(t, { amount }, { amount: { min: 0.05, max: 10_000 } });
  const quantity = checked.values.amount ?? 0;
  const preview = recipe ? recipePortion(dish, quantity, unit) : mealPortion(dish, quantity);

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!checked.valid) return;
    void run(async () => {
      const source = recipe ? { recipe: [dish.id] } : { savedMeal: [dish.id] };
      onLogged(
        await api<Entry>('/nutrition/log', 'POST', { entryId, date, meal, ...source, amount: quantity, unit }),
      );
    });
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <h3>
        <bdi>{dish.name}</bdi>
      </h3>
      <div className="grid-2">
        <Field
          label={t.amount}
          suffix={recipe ? undefined : t.wholeMeal}
          numeric
          autoFocus={recipe}
          value={amount}
          onChange={setAmount}
          error={showErrors ? checked.errors.amount : undefined}
        />
        {recipe ? (
          <Choice
            label={t.unit}
            value={unit}
            onChange={setUnit}
            options={[
              { value: 'g', label: `${t.g} (${t.cooked})` },
              ...(dish.servings ? [{ value: 'serving' as const, label: t.serving }] : []),
            ]}
          />
        ) : (
          <Choice
            label={t.meal}
            value={meal}
            onChange={setMeal}
            options={MEALS.map((value) => ({ value, label: t[value] }))}
          />
        )}
      </div>
      {recipe ? (
        <Choice
          label={t.meal}
          value={meal}
          onChange={setMeal}
          options={MEALS.map((value) => ({ value, label: t[value] }))}
        />
      ) : (
        <p className="muted small">{t.mealServingHint}</p>
      )}
      {preview && (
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
      )}
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : `${t.addTo} ${t[meal]}`}
      </button>
    </form>
  );
}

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
  const { t, number } = useApp();
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [dishes, setDishes] = useState<DishLists>();
  // Foods can still be added without these, so a failure here is not worth an error.
  useEffect(() => void loadDishes().then(setDishes, () => {}), []);

  const dishList = (term: string) => {
    const found = [...(dishes?.savedMeals ?? []), ...(dishes?.recipes ?? [])].filter((dish) =>
      dish.name?.toLowerCase().includes(term),
    );
    if (found.length === 0) return null;
    // The meal being filled in comes first, then everything else.
    const usual = (dish: Dish) => (!isRecipe(dish) && dish.meal === meal ? 0 : 1);
    return (
      <section>
        <h3>{t.dishesTab}</h3>
        <ul className="list">
          {found
            .sort((a, b) => usual(a) - usual(b))
            .slice(0, term ? 20 : 6)
            .map((dish) => (
              <li key={dish.id}>
                <button type="button" className="item" onClick={() => setStep({ name: 'dish', dish })}>
                  <bdi>{dish.name}</bdi>
                  <span className="figure">
                    {number((isRecipe(dish) ? recipePortion(dish, 100, 'g')?.calories : dish.calories) ?? 0)}{' '}
                    <span className="muted">
                      {t.kcal}
                      {isRecipe(dish) && ` ${t['per 100 g']}`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
        </ul>
      </section>
    );
  };
  return (
    <Dialog title={step.name === 'form' ? t.editFood : t.addFood} onClose={onClose}>
      {step.name !== 'pick' && (
        <button type="button" className="back" onClick={() => setStep({ name: 'pick' })}>
          {t.back}
        </button>
      )}
      {step.name === 'pick' && (
        <FoodPicker onPick={(food) => setStep({ name: 'amount', food })}>{dishList}</FoodPicker>
      )}
      {step.name === 'form' && (
        <FoodForm food={step.food} onSaved={(food) => setStep({ name: 'amount', food })} />
      )}
      {step.name === 'dish' && (
        <DishAmount dish={step.dish} date={date} initialMeal={meal} onLogged={onLogged} />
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
