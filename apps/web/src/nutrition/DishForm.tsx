import {
  amountInBasis,
  basisUnit,
  ingredientTotals,
  MACROS,
  macrosFor,
  MAX_INGREDIENTS,
  MEALS,
  type FoodCandidate,
  type Ingredient,
  type Meal,
  type Row,
  type Unit,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, failureCode, Field, useApp, useTask } from '../ui.tsx';
import { FoodPicker, isSaved, MacroLine, saveCandidate, useFoodName, type Food } from './FoodPicker.tsx';

export type Dish =
  | { kind: 'savedMeals'; row?: Row<'savedMeals'> }
  | { kind: 'recipes'; row?: Row<'recipes'> };
export type SavedDish = Row<'savedMeals'> | Row<'recipes'>;

const unitsOf = (food: Food | FoodCandidate): Unit[] =>
  food.servingSize ? [basisUnit(food), 'serving'] : [basisUnit(food)];

function IngredientAmount({
  food,
  start,
  onSave,
}: {
  food: Food | FoodCandidate;
  start?: Ingredient;
  onSave: (ingredient: Ingredient, food: Food) => void;
}) {
  const { t, number } = useApp();
  const nameOf = useFoodName();
  const { busy, error, run } = useTask();
  const [amount, setAmount] = useState(asText(start?.amount));
  const [unit, setUnit] = useState<Unit>(start?.unit ?? basisUnit(food));
  const [showErrors, setShowErrors] = useState(false);
  const checked = readNumbers(t, { amount }, { amount: { min: 0.1, max: 100_000 } });
  const quantity = checked.values.amount;
  const measured = quantity === null ? null : amountInBasis(food, quantity, unit);

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (quantity === null) return;
    void run(async () => {
      const saved = isSaved(food) ? food : await saveCandidate(food);
      onSave({ food: saved.id, amount: quantity, unit }, saved);
    });
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <h3>
        <bdi>{nameOf(food)}</bdi>
      </h3>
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
          options={unitsOf(food).map((value) => ({
            value,
            label:
              value === 'serving'
                ? `${t.serving} (${number(food.servingSize ?? 0, 1)} ${t[basisUnit(food)]})`
                : t[value],
          }))}
        />
      </div>
      <MacroLine values={macrosFor(food, measured ?? 0)} />
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : t.save}
      </button>
    </form>
  );
}

/** Builds or changes a saved meal or a recipe. */
export function DishForm({
  dish,
  initial = [],
  initialName = '',
  onSaved,
  onClose,
}: {
  dish: Dish;
  initial?: Ingredient[];
  initialName?: string;
  onSaved: (row: SavedDish) => void;
  onClose: () => void;
}) {
  const { t, number, onSessionEnded } = useApp();
  const nameOf = useFoodName();
  const { busy, error, run } = useTask();
  const recipe = dish.kind === 'recipes' ? dish.row : undefined;
  const [name, setName] = useState(dish.row?.name ?? initialName);
  const [meal, setMeal] = useState((dish.kind === 'savedMeals' && dish.row?.meal) || '');
  const [ingredients, setIngredients] = useState(initial);
  const [foods, setFoods] = useState<Record<string, Food | null>>({});
  const [numbers, setNumbers] = useState({
    cookedWeight: asText(recipe?.cookedWeight),
    servings: asText(recipe?.servings),
  });
  const [instructions, setInstructions] = useState(recipe?.instructions ?? '');
  const [showErrors, setShowErrors] = useState(false);
  /** Choosing a food, then its amount. An index means changing an ingredient already in the list. */
  const [step, setStep] = useState<'pick' | { food: Food | FoodCandidate; index?: number }>();

  useEffect(() => {
    const ids = [...new Set(initial.map((item) => item.food))];
    Promise.all(
      ids.map((id) =>
        api<Food>(`/data/foods/${id}`).then(
          (food) => [id, food] as const,
          (failure) => {
            if (failureCode(failure) === 'unauthorized') onSessionEnded();
            return [id, null] as const;
          },
        ),
      ),
    ).then((loaded) => setFoods((shown) => ({ ...Object.fromEntries(loaded), ...shown })));
  }, []);

  const rules = {
    cookedWeight: { min: 1, max: 100_000 },
    servings: { min: 1, max: 1000, optional: true },
  };
  const checked = readNumbers(t, numbers, rules);
  const totals = ingredientTotals(ingredients, (id) => foods[id] ?? undefined);
  const nameError = name.trim() ? undefined : t.errorRequired;
  const isRecipe = dish.kind === 'recipes';

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (nameError || !totals || ingredients.length === 0 || (isRecipe && !checked.valid)) return;
    const { cookedWeight, servings } = checked.values;
    void run(async () => {
      const row = await api<SavedDish>('/nutrition/dish', 'POST', {
        kind: dish.kind,
        ...(dish.row && { id: dish.row.id }),
        name: name.trim(),
        ingredients,
        ...(isRecipe
          ? { cookedWeight, servings, instructions: instructions.trim() || null }
          : { meal: meal || null }),
      });
      onSaved(row);
    });
  }

  if (step === 'pick') {
    return (
      <Dialog title={t.addIngredient} onClose={() => setStep(undefined)}>
        <FoodPicker onPick={(food) => setStep({ food })} />
      </Dialog>
    );
  }
  if (step) {
    const { food, index } = step;
    return (
      <Dialog title={t.ingredientAmount} onClose={() => setStep(undefined)}>
        <IngredientAmount
          food={food}
          start={index === undefined ? undefined : ingredients[index]}
          onSave={(ingredient, saved) => {
            setFoods({ ...foods, [saved.id]: saved });
            setIngredients(
              index === undefined
                ? [...ingredients, ingredient]
                : ingredients.map((item, i) => (i === index ? ingredient : item)),
            );
            setStep(undefined);
          }}
        />
      </Dialog>
    );
  }

  const title = isRecipe ? (dish.row ? t.editRecipe : t.newRecipe) : dish.row ? t.editMeal : t.newMeal;
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label={t.foodName} value={name} onChange={setName} error={showErrors ? nameError : undefined} />
        {!isRecipe && (
          <Choice
            label={t.usualMeal}
            value={meal}
            onChange={setMeal}
            options={[
              { value: '', label: t.anyMeal },
              ...MEALS.map((value) => ({ value: value as string, label: t[value as Meal] })),
            ]}
          />
        )}
        <h3>{t.ingredients}</h3>
        {showErrors && ingredients.length === 0 && <p className="error">{t.noIngredients}</p>}
        <ul className="list">
          {ingredients.map((item, index) => {
            const food = foods[item.food];
            const measured = food ? amountInBasis(food, item.amount, item.unit) : null;
            return (
              <li key={index} className="ingredient">
                <button
                  type="button"
                  className="item"
                  disabled={!food}
                  onClick={() => food && setStep({ food, index })}
                >
                  <span className="item-main">
                    <bdi>{food ? nameOf(food) : food === null ? t.foodGone : t.loading}</bdi>
                    <span className="muted">
                      {number(item.amount, 1)} {t[item.unit]}
                    </span>
                  </span>
                  {food && measured !== null && (
                    <span className="figure">
                      {number(macrosFor(food, measured).calories)} <span className="muted">{t.kcal}</span>
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`${t.remove_}: ${food ? nameOf(food) : ''}`}
                  onClick={() => setIngredients(ingredients.filter((_, i) => i !== index))}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        {ingredients.length < MAX_INGREDIENTS && (
          <button type="button" onClick={() => setStep('pick')}>
            {t.addIngredient}
          </button>
        )}
        {isRecipe && (
          <>
            <div className="grid-2">
              <Field
                label={t.cookedWeight}
                suffix={t.g}
                numeric
                value={numbers.cookedWeight}
                onChange={(cookedWeight) => setNumbers({ ...numbers, cookedWeight })}
                error={showErrors ? checked.errors.cookedWeight : undefined}
              />
              <Field
                label={t.servingsMade}
                numeric
                optional
                value={numbers.servings}
                onChange={(servings) => setNumbers({ ...numbers, servings })}
                error={showErrors ? checked.errors.servings : undefined}
              />
            </div>
            <p className="muted small">{t.cookedWeightHint}</p>
            <Field label={t.instructionsLabel} optional multiline value={instructions} onChange={setInstructions} />
          </>
        )}
        {totals && ingredients.length > 0 && (
          <dl className="preview" aria-live="polite">
            {MACROS.map((macro) => (
              <div key={macro}>
                <dt>{t[macro]}</dt>
                <dd>
                  {number(totals[macro], macro === 'calories' ? 0 : 1)}{' '}
                  <span className="muted">{macro === 'calories' ? t.kcal : t.g}</span>
                </dd>
              </div>
            ))}
            {isRecipe && checked.values.cookedWeight !== null && (
              <div className="preview-wide">
                <dt>{t['per 100 g']}</dt>
                <dd>
                  {number((totals.calories / checked.values.cookedWeight) * 100)}{' '}
                  <span className="muted">{t.kcal}</span>
                </dd>
              </div>
            )}
          </dl>
        )}
        <p className="muted small">{t.totalsNote}</p>
        <ErrorMessage code={error} />
        <button type="submit" className="primary" disabled={busy || (ingredients.length > 0 && !totals)}>
          {busy ? t.saving : t.save}
        </button>
      </form>
    </Dialog>
  );
}
