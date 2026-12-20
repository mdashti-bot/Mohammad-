import { basisUnit, type FoodCandidate, type Row } from '@fitness/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';

type Food = Row<'foods'>;
type Basis = 'per 100 g' | 'per 100 ml';
type Preparation = 'Raw' | 'Cooked' | 'Not applicable';

const rules = {
  calories: { min: 0, max: 1000 },
  protein: { min: 0, max: 100 },
  carbs: { min: 0, max: 100 },
  fat: { min: 0, max: 100 },
  servingSize: { min: 0.1, max: 5000, optional: true },
};
type NumberKey = keyof typeof rules;

/** Adds a food from its label, completes one from USDA, or corrects a saved one. */
export function FoodForm({
  food,
  candidate,
  initialName = '',
  barcode,
  onSaved,
}: {
  food?: Food;
  candidate?: FoodCandidate;
  initialName?: string;
  /** Saved with the food, so that scanning finds it next time. */
  barcode?: string;
  onSaved: (food: Food) => void;
}) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const start = food ?? candidate;
  const [name, setName] = useState(start?.name ?? initialName);
  const [arabicName, setArabicName] = useState(start?.arabicName ?? '');
  const [brand, setBrand] = useState(start?.brand ?? '');
  const [basis, setBasis] = useState<Basis>((start?.basis as Basis | null | undefined) ?? 'per 100 g');
  const [preparation, setPreparation] = useState<Preparation>(
    (food?.preparation as Preparation | null | undefined) ?? 'Not applicable',
  );
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    calories: asText(start?.calories),
    protein: asText(start?.protein),
    carbs: asText(start?.carbs),
    fat: asText(start?.fat),
    servingSize: asText(start?.servingSize),
  });
  const [showErrors, setShowErrors] = useState(false);
  const checked = readNumbers(t, numbers, rules);
  const nameError = name.trim() ? undefined : t.errorRequired;

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!checked.valid || nameError) return;
    const values = {
      name: name.trim(),
      arabicName: arabicName.trim() || null,
      brand: brand.trim() || null,
      basis,
      preparation,
      ...checked.values,
    };
    void run(async () => {
      const saved = food
        ? await api<Food>(`/data/foods/${food.id}`, 'PATCH', values)
        : await api<Food>('/data/foods', 'POST', {
            ...values,
            source: candidate?.source ?? 'Product label',
            sourceId: candidate?.sourceId ?? null,
            barcode: candidate?.barcode ?? barcode ?? null,
          });
      onSaved(saved);
    });
  }

  const numberField = (key: NumberKey, label: string, suffix: string) => (
    <Field
      label={label}
      suffix={suffix}
      numeric
      optional={key === 'servingSize'}
      value={numbers[key]}
      onChange={(value) => setNumbers({ ...numbers, [key]: value })}
      error={showErrors ? checked.errors[key] : undefined}
    />
  );

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {candidate && <p className="muted">{barcode ? t.checkLabel : t.missingValues}</p>}
      {barcode && !candidate && <p className="muted">{t.notFoundBarcode}</p>}
      {food && <p className="muted">{t.editFoodNote}</p>}
      <Field label={t.foodName} value={name} onChange={setName} error={showErrors ? nameError : undefined} />
      <Field label={t.foodArabicName} value={arabicName} onChange={setArabicName} optional />
      <Field label={t.brand} value={brand} onChange={setBrand} optional />
      <div className="grid-2">
        <Choice
          label={t.basis}
          value={basis}
          onChange={setBasis}
          options={(['per 100 g', 'per 100 ml'] as const).map((value) => ({ value, label: t[value] }))}
        />
        <Choice
          label={t.preparation}
          value={preparation}
          onChange={setPreparation}
          options={(['Not applicable', 'Raw', 'Cooked'] as const).map((value) => ({
            value,
            label: t[value],
          }))}
        />
        {numberField('calories', t.calories, t.kcal)}
        {numberField('protein', t.protein, t.g)}
        {numberField('carbs', t.carbs, t.g)}
        {numberField('fat', t.fat, t.g)}
      </div>
      {numberField('servingSize', t.servingSize, t[basisUnit({ basis })])}
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : t.save}
      </button>
    </form>
  );
}
