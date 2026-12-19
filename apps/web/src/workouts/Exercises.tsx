import {
  exerciseOptions,
  MUSCLE_GROUPS,
  resources,
  type EquipmentItem,
  type Exercise,
  type Library,
  type MuscleGroup,
} from '@fitness/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';
import { EquipmentIcon, equipmentOf, optionText, useNames, withRow } from './shared.tsx';

export type ChangeLibrary = (change: (library: Library) => Library) => void;

const { movementPattern, difficulty, secondaryMuscles } = resources.exercises.fields;
const equipmentTypes = resources.equipment.fields.type.options;

function ExerciseCard({
  exercise,
  library,
  onChoose,
  onChange,
  onEdit,
}: {
  exercise: Exercise;
  library: Library;
  onChoose?: () => void;
  onChange: (exercise: Exercise) => void;
  onEdit: () => void;
}) {
  const { t, language } = useApp();
  const nameOf = useNames();
  const { busy, error, run } = useTask();
  const equipment = equipmentOf(library, exercise);
  const instructions = (language === 'ar' && exercise.arabicInstructions) || exercise.instructions;
  return (
    <li className="card inner">
      <div className="exercise-head">
        <EquipmentIcon type={equipment?.type} />
        <div>
          <h3>
            <bdi>{nameOf(exercise)}</bdi>
          </h3>
          <p className="muted small">{nameOf(equipment)}</p>
        </div>
      </div>
      <dl className="facts">
        {[
          [t.primaryMuscle, exercise.primaryMuscle || optionText(t, exercise.muscleGroup)],
          [t.secondaryMuscles, exercise.secondaryMuscles.map((m) => optionText(t, m)).join('، ')],
          [t.movement, optionText(t, exercise.movementPattern)],
          [t.difficulty, optionText(t, exercise.difficulty)],
        ]
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{language === 'en' ? value?.replaceAll('، ', ', ') : value}</dd>
            </div>
          ))}
      </dl>
      {instructions && (
        <details>
          <summary>{t.howTo}</summary>
          <p dir="auto">{instructions}</p>
        </details>
      )}
      <ErrorMessage code={error} />
      <div className="row start">
        {onChoose && (
          <button type="button" className="primary" onClick={onChoose}>
            {t.choose}
          </button>
        )}
        <button
          type="button"
          aria-pressed={exercise.preferred}
          disabled={busy}
          onClick={() =>
            void run(async () =>
              onChange(
                await api<Exercise>(`/data/exercises/${exercise.id}`, 'PATCH', {
                  preferred: !exercise.preferred,
                }),
              ),
            )
          }
        >
          <span aria-hidden="true">{exercise.preferred ? '★' : '☆'}</span> {t.preferred}
        </button>
        <button type="button" onClick={onEdit}>
          {t.edit}
        </button>
        {exercise.video && (
          <a href={exercise.video} target="_blank" rel="noreferrer">
            {t.video}
          </a>
        )}
      </div>
    </li>
  );
}

function ExerciseForm({
  exercise,
  muscle,
  library,
  onSaved,
}: {
  exercise?: Exercise;
  muscle: MuscleGroup;
  library: Library;
  onSaved: (exercise: Exercise) => void;
}) {
  const { t } = useApp();
  const nameOf = useNames();
  const { busy, error, run } = useTask();
  const [text, setText] = useState({
    name: exercise?.name ?? '',
    arabicName: exercise?.arabicName ?? '',
    primaryMuscle: exercise?.primaryMuscle ?? '',
    instructions: exercise?.instructions ?? '',
    arabicInstructions: exercise?.arabicInstructions ?? '',
    video: exercise?.video ?? '',
  });
  const [group, setGroup] = useState<string>(exercise?.muscleGroup ?? muscle);
  const [secondary, setSecondary] = useState<string[]>(exercise?.secondaryMuscles ?? []);
  const [equipment, setEquipment] = useState(exercise?.equipment[0] ?? library.equipment[0]?.id ?? '');
  const [pattern, setPattern] = useState<string>(exercise?.movementPattern ?? 'Isolation');
  const [level, setLevel] = useState<string>(exercise?.difficulty ?? 'Beginner');
  const [rest, setRest] = useState(asText(exercise?.defaultRest ?? 90));
  const [showErrors, setShowErrors] = useState(false);
  const checked = readNumbers(t, { rest }, { rest: { min: 0, max: 3600 } });
  const videoError = text.video && !/^https:\/\/\S+$/.test(text.video) ? t.videoLink : undefined;

  function save(archived: boolean) {
    const values = {
      ...Object.fromEntries(Object.entries(text).map(([key, value]) => [key, value.trim() || null])),
      muscleGroup: group,
      secondaryMuscles: secondary,
      equipment: equipment ? [equipment] : [],
      movementPattern: pattern,
      difficulty: level,
      defaultRest: checked.values.rest,
      archived,
    };
    void run(async () =>
      onSaved(
        exercise
          ? await api<Exercise>(`/data/exercises/${exercise.id}`, 'PATCH', values)
          : await api<Exercise>('/data/exercises', 'POST', { ...values, custom: true }),
      ),
    );
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (checked.valid && !videoError && text.name.trim()) save(false);
  }
  const textField = (key: keyof typeof text, label: string, optional = true, message?: string) => (
    <Field
      label={label}
      optional={optional}
      value={text[key]}
      multiline={key === 'instructions' || key === 'arabicInstructions'}
      onChange={(value) => setText({ ...text, [key]: value })}
      error={showErrors ? message : undefined}
    />
  );
  const options = (values: readonly string[]) =>
    values.map((value) => ({ value, label: optionText(t, value) }));

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {textField('name', t.foodName, false, text.name.trim() ? undefined : t.errorRequired)}
      {textField('arabicName', t.foodArabicName)}
      <div className="grid-2">
        <Choice label={t.chooseMuscle} value={group} options={options(MUSCLE_GROUPS)} onChange={setGroup} />
        <Choice
          label={t.equipment}
          value={equipment}
          options={library.equipment.map((item) => ({ value: item.id, label: nameOf(item) }))}
          onChange={setEquipment}
        />
        <Choice label={t.movement} value={pattern} options={options(movementPattern.options)} onChange={setPattern} />
        <Choice label={t.difficulty} value={level} options={options(difficulty.options)} onChange={setLevel} />
      </div>
      {textField('primaryMuscle', t.primaryMuscle)}
      <fieldset>
        <legend>{t.secondaryMuscles}</legend>
        {secondaryMuscles.options.map((value) => (
          <label key={value} className="check">
            <input
              type="checkbox"
              checked={secondary.includes(value)}
              onChange={(event) =>
                setSecondary(event.target.checked ? [...secondary, value] : secondary.filter((v) => v !== value))
              }
            />
            {optionText(t, value)}
          </label>
        ))}
      </fieldset>
      <Field
        label={t.restSeconds}
        suffix={t.seconds}
        numeric
        value={rest}
        onChange={setRest}
        error={showErrors ? checked.errors.rest : undefined}
      />
      {textField('instructions', t.instructions)}
      {textField('arabicInstructions', t.arabicInstructions)}
      {textField('video', t.videoLink, true, videoError)}
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : t.save}
      </button>
      {exercise && (
        <button type="button" className="danger" disabled={busy || !checked.valid} onClick={() => save(true)}>
          {t.archive}
        </button>
      )}
    </form>
  );
}

/** Browses exercises by muscle group, and picks one when `onChoose` is given. */
export function Exercises({
  library,
  changeLibrary,
  initialMuscle = 'Chest',
  exclude = [],
  title,
  onChoose,
  onClose,
}: {
  library: Library;
  changeLibrary: ChangeLibrary;
  initialMuscle?: MuscleGroup;
  exclude?: readonly string[];
  title?: string;
  onChoose?: (exercise: Exercise) => void;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [muscle, setMuscle] = useState<MuscleGroup>(initialMuscle);
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<Exercise | 'new'>();
  // The order is kept while choosing, so marking a favourite does not make the list jump.
  const [order, setOrder] = useState<string[]>(() => idsFor(initialMuscle, false));

  function idsFor(group: MuscleGroup, everything: boolean): string[] {
    const list = everything
      ? library.exercises.filter((e) => e.muscleGroup === group && !e.archived && !exclude.includes(e.id))
      : exerciseOptions(library, group, 5, exclude);
    return list.map((exercise) => exercise.id);
  }
  const show = (group: MuscleGroup, everything: boolean) => {
    setMuscle(group);
    setAll(everything);
    setOrder(idsFor(group, everything));
  };
  const changed = (exercise: Exercise) =>
    changeLibrary((l) => ({
      ...l,
      exercises: exercise.archived
        ? l.exercises.filter((e) => e.id !== exercise.id)
        : withRow(l.exercises, exercise),
    }));

  if (editing) {
    return (
      <Dialog title={editing === 'new' ? t.newExercise : t.editExercise} onClose={() => setEditing(undefined)}>
        <ExerciseForm
          exercise={editing === 'new' ? undefined : editing}
          muscle={muscle}
          library={library}
          onSaved={(exercise) => {
            changed(exercise);
            if (editing === 'new') {
              setMuscle(exercise.muscleGroup as MuscleGroup);
              setOrder([exercise.id]);
            }
            setEditing(undefined);
          }}
        />
      </Dialog>
    );
  }
  const shown = order.flatMap((id) => library.exercises.find((exercise) => exercise.id === id) ?? []);
  return (
    <Dialog title={title ?? t.exercises} onClose={onClose}>
      <div className="stack">
        <Choice
          label={t.chooseMuscle}
          value={muscle}
          options={MUSCLE_GROUPS.map((value) => ({ value, label: t[value] }))}
          onChange={(value) => show(value, all)}
        />
        {shown.length === 0 && <p className="muted">{t.noOptions}</p>}
        <ul className="list">
          {shown.map((exercise) => (
            <ExerciseCard
              key={exercise.id}
              exercise={exercise}
              library={library}
              onChoose={onChoose && (() => onChoose(exercise))}
              onChange={changed}
              onEdit={() => setEditing(exercise)}
            />
          ))}
        </ul>
        <div className="row start">
          <button type="button" onClick={() => show(muscle, !all)}>
            {all ? t.showFive : t.showAll}
          </button>
          <button type="button" onClick={() => setEditing('new')}>
            {t.newExercise}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function EquipmentList({
  library,
  changeLibrary,
  onClose,
}: {
  library: Library;
  changeLibrary: ChangeLibrary;
  onClose: () => void;
}) {
  const { t } = useApp();
  const nameOf = useNames();
  const { busy, error, run } = useTask();
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('Machine');
  const changed = (item: EquipmentItem) =>
    changeLibrary((l) => ({ ...l, equipment: withRow(l.equipment, item) }));
  const toggle = (item: EquipmentItem, values: Partial<EquipmentItem>) =>
    void run(async () => changed(await api<EquipmentItem>(`/data/equipment/${item.id}`, 'PATCH', values)));

  function add(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    void run(async () => {
      changed(
        await api<EquipmentItem>('/data/equipment', 'POST', { name: name.trim(), type, available: true }),
      );
      setName('');
    });
  }
  return (
    <Dialog title={t.equipment} onClose={onClose}>
      <div className="stack">
        <p className="muted">{t.equipmentNote}</p>
        <ErrorMessage code={error} />
        <ul className="list">
          {library.equipment.map((item) => (
            <li key={item.id} className="equipment-row">
              <EquipmentIcon type={item.type} />
              <bdi>{nameOf(item)}</bdi>
              <button
                type="button"
                aria-label={`${t.favorite}: ${nameOf(item)}`}
                aria-pressed={item.favorite}
                disabled={busy}
                onClick={() => toggle(item, { favorite: !item.favorite })}
              >
                <span aria-hidden="true">{item.favorite ? '★' : '☆'}</span>
              </button>
              <label className="check">
                <input
                  type="checkbox"
                  checked={item.available}
                  disabled={busy}
                  onChange={() => toggle(item, { available: !item.available })}
                />
                {t.available}
              </label>
            </li>
          ))}
        </ul>
        <form className="stack" onSubmit={add}>
          <h3>{t.newEquipment}</h3>
          <div className="grid-2">
            <Field label={t.foodName} value={name} onChange={setName} />
            <Choice
              label={t.type}
              value={type}
              options={equipmentTypes.map((value) => ({ value, label: optionText(t, value) }))}
              onChange={setType}
            />
          </div>
          <button type="submit" disabled={busy || !name.trim()}>
            {t.add}
          </button>
        </form>
      </div>
    </Dialog>
  );
}
