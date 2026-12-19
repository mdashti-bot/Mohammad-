import { parsePlan, resources, type Library, type PlanItem, type Program } from '@fitness/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';
import { Exercises, type ChangeLibrary } from './Exercises.tsx';
import { useNames, withRow } from './shared.tsx';

const weekdays = resources.programs.fields.weekday.options;

function PlanRow({
  item,
  name,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  item: PlanItem;
  name: string;
  first: boolean;
  last: boolean;
  onChange: (item: PlanItem) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const { t } = useApp();
  const [sets, setSets] = useState(asText(item.sets));
  const checked = readNumbers(t, { sets }, { sets: { min: 1, max: 20 } });
  return (
    <li className="card inner">
      <h3>
        <bdi>{name}</bdi>
      </h3>
      <div className="grid-2">
        <Field
          label={t.sets}
          numeric
          value={sets}
          error={checked.errors.sets}
          onChange={(value) => {
            setSets(value);
            const { values } = readNumbers(t, { sets: value }, { sets: { min: 1, max: 20 } });
            if (values.sets !== null) onChange({ ...item, sets: Math.round(values.sets) });
          }}
        />
        <Field
          label={t.repRange}
          value={item.reps}
          onChange={(reps) => onChange({ ...item, reps: reps.slice(0, 20) })}
        />
      </div>
      <div className="row start">
        <button type="button" aria-label={`${t.moveUp}: ${name}`} disabled={first} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" aria-label={`${t.moveDown}: ${name}`} disabled={last} onClick={() => onMove(1)}>
          ↓
        </button>
        <button type="button" aria-label={`${t.remove}: ${name}`} onClick={onRemove}>
          {t.remove}
        </button>
      </div>
    </li>
  );
}

export function ProgramDay({
  program,
  library,
  changeLibrary,
  onClose,
}: {
  program?: Program;
  library: Library;
  changeLibrary: ChangeLibrary;
  onClose: () => void;
}) {
  const { t } = useApp();
  const nameOf = useNames();
  const { busy, error, run } = useTask();
  const [name, setName] = useState(program?.name ?? '');
  const [weekday, setWeekday] = useState(program?.weekday ?? '');
  const [plan, setPlan] = useState(() => parsePlan(program?.plan ?? null));
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const replaceAt = (index: number, item: PlanItem) =>
    setPlan(plan.map((other, i) => (i === index ? item : other)));
  const move = (index: number, by: number) => {
    const next = [...plan];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setPlan(next);
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const values = {
      name: name.trim(),
      weekday: weekday || null,
      plan: JSON.stringify(plan),
      exercises: plan.map((item) => item.exercise),
      active: true,
    };
    const order = Math.max(0, ...library.programs.map((p) => p.order ?? 0)) + 1;
    void run(async () => {
      const saved = program
        ? await api<Program>(`/data/programs/${program.id}`, 'PATCH', values)
        : await api<Program>('/data/programs', 'POST', { ...values, order });
      changeLibrary((l) => ({ ...l, programs: withRow(l.programs, saved) }));
      onClose();
    });
  }

  if (adding) {
    return (
      <Exercises
        title={t.addExercise}
        library={library}
        changeLibrary={changeLibrary}
        exclude={plan.map((item) => item.exercise)}
        onChoose={(exercise) => {
          setPlan([...plan, { exercise: exercise.id, sets: 3, reps: '8-12' }]);
          setAdding(false);
        }}
        onClose={() => setAdding(false)}
      />
    );
  }
  return (
    <Dialog title={program ? t.editDay : t.newDay} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="grid-2">
          <Field label={t.dayName} value={name} onChange={setName} />
          <Choice
            label={t.weekday}
            value={weekday}
            options={[
              { value: '', label: t.noWeekday },
              ...weekdays.map((value) => ({ value, label: t[value as 'Sunday'] })),
            ]}
            onChange={setWeekday}
          />
        </div>
        <ul className="list">
          {plan.map((item, index) => (
            <PlanRow
              key={item.exercise}
              item={item}
              name={nameOf(library.exercises.find((e) => e.id === item.exercise)) || item.exercise}
              first={index === 0}
              last={index === plan.length - 1}
              onChange={(changed) => replaceAt(index, changed)}
              onMove={(by) => move(index, by)}
              onRemove={() => setPlan(plan.filter((_, i) => i !== index))}
            />
          ))}
        </ul>
        <button type="button" onClick={() => setAdding(true)}>
          {t.addExercise}
        </button>
        <ErrorMessage code={error} />
        <button type="submit" className="primary" disabled={busy || !name.trim()}>
          {busy ? t.saving : t.save}
        </button>
        {program && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => {
              if (!confirming) return setConfirming(true);
              void run(async () => {
                await api(`/data/programs/${program.id}`, 'DELETE');
                changeLibrary((l) => ({ ...l, programs: l.programs.filter((p) => p.id !== program.id) }));
                onClose();
              });
            }}
          >
            {confirming ? t.confirmDelete : t.deleteDay}
          </button>
        )}
      </form>
    </Dialog>
  );
}
