import { parseIngredients, type Page, type Row } from '@fitness/shared';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { ErrorMessage, useApp, useTask } from '../ui.tsx';
import { withRow } from '../workouts/shared.tsx';
import { DishForm, type Dish, type SavedDish } from './DishForm.tsx';

export interface DishLists {
  savedMeals: Row<'savedMeals'>[];
  recipes: Row<'recipes'>[];
}

export async function loadDishes(): Promise<DishLists> {
  const list = <T,>(kind: string) => api<Page<T>>(`/data/${kind}?archived=false&limit=100`);
  const [savedMeals, recipes] = await Promise.all([
    list<Row<'savedMeals'>>('savedMeals'),
    list<Row<'recipes'>>('recipes'),
  ]);
  return { savedMeals: savedMeals.items, recipes: recipes.items };
}

function DishCard({
  dish,
  detail,
  onEdit,
  onArchived,
}: {
  dish: Dish & { row: SavedDish };
  detail: string;
  onEdit: () => void;
  onArchived: () => void;
}) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [confirming, setConfirming] = useState(false);
  const { row } = dish;
  return (
    <li className="card inner">
      <div className="row">
        <h3>
          <bdi>{row.name}</bdi>
        </h3>
        <span className="figure">
          {number(row.calories ?? 0)} <span className="muted">{t.kcal}</span>
        </span>
      </div>
      <p className="muted small">{detail}</p>
      <ErrorMessage code={error} />
      <div className="row start">
        <button type="button" aria-label={`${t.edit}: ${row.name}`} onClick={onEdit}>
          {t.edit}
        </button>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => {
            if (!confirming) return setConfirming(true);
            void run(async () => {
              await api(`/data/${dish.kind}/${row.id}`, 'PATCH', { archived: true });
              onArchived();
            });
          }}
        >
          {confirming ? t.confirmDelete : t.archive}
        </button>
      </div>
    </li>
  );
}

export function Dishes() {
  const { t, number } = useApp();
  const { error, run } = useTask();
  const [lists, setLists] = useState<DishLists>();
  const [editing, setEditing] = useState<Dish>();
  const load = () => void run(async () => setLists(await loadDishes()));
  useEffect(load, []);

  if (!lists) {
    return error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>;
  }
  const section = (kind: 'savedMeals' | 'recipes', title: string, add: string) => (
    <section className="card">
      <div className="row">
        <h2>{title}</h2>
        <button type="button" onClick={() => setEditing({ kind })}>
          {add}
        </button>
      </div>
      <ul className="list">
        {lists[kind].map((row) => {
          const dish = { kind, row } as Dish & { row: SavedDish };
          const parts = `${t.ingredients}: ${number(parseIngredients(row.ingredients).length)}`;
          const detail =
            'cookedWeight' in row
              ? `${parts} · ${number(row.cookedWeight ?? 0)} ${t.g} ${t.cooked}`
              : [parts, row.meal && t[row.meal as 'Lunch']].filter(Boolean).join(' · ');
          return (
            <DishCard
              key={row.id}
              dish={dish}
              detail={detail}
              onEdit={() => setEditing(dish)}
              onArchived={() =>
                setLists({ ...lists, [kind]: (lists[kind] as SavedDish[]).filter((r) => r.id !== row.id) })
              }
            />
          );
        })}
      </ul>
    </section>
  );
  return (
    <>
      {lists.savedMeals.length + lists.recipes.length === 0 && <p className="muted">{t.noDishes}</p>}
      <div className="columns">
        {section('savedMeals', t.savedMeals, t.newMeal)}
        {section('recipes', t.recipes, t.newRecipe)}
      </div>
      {editing && (
        <DishForm
          dish={editing}
          initial={parseIngredients(editing.row?.ingredients ?? null)}
          onClose={() => setEditing(undefined)}
          onSaved={(row) => {
            setLists({ ...lists, [editing.kind]: withRow(lists[editing.kind] as SavedDish[], row) });
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
