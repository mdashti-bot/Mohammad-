import {
  SET_TYPES,
  summarize,
  type Exercise,
  type LastTime,
  type Library,
  type MuscleGroup,
  type PlanItem,
  type SetType,
} from '@fitness/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import { Choice, Dialog, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';
import {
  addSet,
  changeSet,
  deleteSet,
  draftStore,
  pendingCount,
  syncWorkout,
  visibleSets,
  type Draft,
  type DraftSet,
  type SetValues,
} from './draft.ts';
import { Exercises, type ChangeLibrary } from './Exercises.tsx';
import { prepareSound, RestTimer } from './RestTimer.tsx';
import { EquipmentIcon, equipmentOf, LastTimeLine, useNames, useSetText } from './shared.tsx';

const rules = {
  weight: { min: 0, max: 1000 },
  reps: { min: 1, max: 1000 },
  rpe: { min: 1, max: 10, optional: true },
};

function SetForm({
  start,
  restSeconds,
  submitText,
  onSubmit,
}: {
  start: { weightKg: number | null; reps: number | null; rpe?: number | null; setType?: string | null; notes?: string | null };
  restSeconds: number | null;
  submitText: string;
  onSubmit: (values: SetValues) => void;
}) {
  const { t } = useApp();
  const [inputs, setInputs] = useState({
    weight: asText(start.weightKg),
    reps: asText(start.reps),
    rpe: asText(start.rpe),
  });
  const [setType, setSetType] = useState<SetType>((start.setType as SetType | null | undefined) ?? 'Working');
  const [notes, setNotes] = useState(start.notes ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const { values, errors, valid } = readNumbers(t, inputs, rules);

  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!valid) return;
    onSubmit({
      setType,
      weightKg: values.weight!,
      reps: Math.round(values.reps!),
      rpe: values.rpe,
      restSeconds,
      notes: notes.trim() || null,
    });
  }
  const field = (key: keyof typeof inputs, label: string, suffix?: string) => (
    <Field
      label={label}
      suffix={suffix}
      numeric
      value={inputs[key]}
      onChange={(value) => setInputs({ ...inputs, [key]: value })}
      error={showErrors ? errors[key] : undefined}
    />
  );
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="set-fields">
        {field('weight', t.weight, t.kg)}
        {field('reps', t.reps)}
        <button type="submit" className="primary">
          {submitText}
        </button>
      </div>
      <details>
        <summary>{t.more}</summary>
        <div className="stack">
          <div className="grid-2">
            {field('rpe', t.rpe)}
            <Choice
              label={t.setType}
              value={setType}
              options={SET_TYPES.map((value) => ({ value, label: t[value] }))}
              onChange={setSetType}
            />
          </div>
          <p className="muted small">{t.rpeHint}</p>
          <Field label={t.note} value={notes} onChange={setNotes} />
        </div>
      </details>
    </form>
  );
}

function ExerciseBlock({
  item,
  exercise,
  draft,
  library,
  onReplace,
}: {
  item: PlanItem;
  exercise: Exercise | undefined;
  draft: Draft;
  library: Library;
  onReplace: () => void;
}) {
  const { t, number } = useApp();
  const nameOf = useNames();
  const setText = useSetText();
  const [editing, setEditing] = useState<DraftSet>();
  const equipment = equipmentOf(library, exercise);
  const sets = visibleSets(draft, item.exercise);
  const last: LastTime | null | undefined = draft.last[item.exercise];
  // The next set starts from the same set last time, or from the one just done.
  const suggestion = last?.sets[sets.length] ?? sets.at(-1) ?? last?.sets.at(-1);

  function log(values: SetValues) {
    prepareSound();
    draftStore.update((d) => ({
      ...addSet(d, { id: item.exercise, name: exercise?.name ?? '', equipment: equipment?.id ?? null }, values),
      restUntil: values.restSeconds ? Date.now() + values.restSeconds * 1000 : null,
    }));
    void syncWorkout();
  }
  return (
    <section className="card">
      <div className="exercise-head">
        <EquipmentIcon type={equipment?.type} />
        <div>
          <h2>
            <bdi>{nameOf(exercise)}</bdi>
          </h2>
          <p className="muted small">
            {nameOf(equipment)}
            {item.reps && ` · ${t.target}: `}
            {item.reps && (
              <bdi dir="ltr">
                {number(item.sets)} × {item.reps}
              </bdi>
            )}
          </p>
        </div>
      </div>
      <LastTimeLine last={last} />
      {sets.length > 0 && (
        <ol className="list">
          {sets.map((set, index) => (
            <li key={set.entryId}>
              <button type="button" className="item" onClick={() => setEditing(set)}>
                <span>
                  {t.set} {number(index + 1)}
                  {set.setType !== 'Working' && <span className="muted"> · {t[set.setType]}</span>}
                  {set.pending && <span className="muted small"> · {t.waiting}</span>}
                </span>
                <span className="figure">
                  <bdi>{setText(set)}</bdi>
                  {set.rpe !== null && (
                    <span className="muted">
                      {' '}
                      {t.rpe} {number(set.rpe, 1)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <SetForm
        // A new set, or last time's weights arriving, starts the form again with fresh values.
        key={`${sets.length}-${last === undefined}`}
        start={{ weightKg: suggestion?.weightKg ?? null, reps: suggestion?.reps ?? null }}
        restSeconds={exercise?.defaultRest ?? 90}
        submitText={t.logSet}
        onSubmit={log}
      />
      <div className="row start">
        <button type="button" onClick={onReplace}>
          {t.replace}
        </button>
        {sets.length === 0 && (
          <button
            type="button"
            onClick={() =>
              draftStore.update((d) => ({
                ...d,
                exercises: d.exercises.filter((e) => e.exercise !== item.exercise),
              }))
            }
          >
            {t.remove}
          </button>
        )}
      </div>
      {editing && (
        <Dialog title={t.editSet} onClose={() => setEditing(undefined)}>
          <div className="stack">
            <SetForm
              start={editing}
              restSeconds={editing.restSeconds}
              submitText={t.save}
              onSubmit={(values) => {
                draftStore.update((d) => changeSet(d, editing.entryId, values));
                setEditing(undefined);
                void syncWorkout();
              }}
            />
            <button
              type="button"
              className="danger"
              onClick={() => {
                draftStore.update((d) => deleteSet(d, editing.entryId));
                setEditing(undefined);
                void syncWorkout();
              }}
            >
              {t.deleteSet}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function FinishDialog({ draft, onClose, onDone }: { draft: Draft; onClose: () => void; onDone: () => void }) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const [rpe, setRpe] = useState('');
  const [notes, setNotes] = useState('');
  const [unsynced, setUnsynced] = useState(false);
  const { values, errors, valid } = readNumbers(t, { rpe }, { rpe: rules.rpe });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    void run(async () => {
      await syncWorkout();
      const latest = draftStore.get();
      setUnsynced(false);
      if (latest && pendingCount(latest) > 0) return setUnsynced(true);
      await api(`/data/sessions/${draft.session.id}`, 'PATCH', {
        status: 'Completed',
        endedAt: new Date().toISOString(),
        sessionRpe: values.rpe,
        summary: JSON.stringify(summarize(latest?.sets ?? [])),
        notes: notes.trim() || null,
      });
      draftStore.set(null);
      onDone();
    });
  }
  return (
    <Dialog title={t.finish} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <p>{t.finishText}</p>
        <Field label={t.rpe} suffix="1–10" numeric optional value={rpe} onChange={setRpe} error={errors.rpe} />
        <Field label={t.note} optional value={notes} onChange={setNotes} />
        {unsynced && (
          <p className="error" role="alert">
            {t.notSynced}
          </p>
        )}
        <ErrorMessage code={error} />
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t.saving : t.finish}
        </button>
      </form>
    </Dialog>
  );
}

const RETRY_MS = 15_000;

export function ActiveWorkout({
  draft,
  library,
  changeLibrary,
  onDone,
}: {
  draft: Draft;
  library: Library;
  changeLibrary: ChangeLibrary;
  onDone: () => void;
}) {
  const { t, onSessionEnded } = useApp();
  const cancel = useTask();
  /** 'add', or the exercise being replaced. */
  const [choosing, setChoosing] = useState<string>();
  const [finishing, setFinishing] = useState(false);
  const find = (id: string) => library.exercises.find((exercise) => exercise.id === id);
  const waiting = pendingCount(draft);

  // Keep trying to send waiting sets: now, when the connection returns, and every few seconds.
  useEffect(() => {
    const sync = () =>
      void syncWorkout().then((problem) => problem === 'unauthorized' && onSessionEnded());
    sync();
    window.addEventListener('online', sync);
    const timer = setInterval(() => {
      const latest = draftStore.get();
      if (latest && pendingCount(latest) > 0) sync();
    }, RETRY_MS);
    return () => {
      window.removeEventListener('online', sync);
      clearInterval(timer);
    };
  }, [onSessionEnded]);

  // Look up last time's weights for any exercise that does not have them yet.
  const missing = draft.exercises
    .map((item) => item.exercise)
    .filter((id) => draft.last[id] === undefined && find(id))
    .slice(0, 15)
    .map((id) => [id, find(id)?.equipment[0]].filter(Boolean).join(':'))
    .join(',');
  useEffect(() => {
    if (!missing) return;
    api<Record<string, LastTime | null>>(
      `/workouts/last?session=${draft.session.id}&exercises=${missing}`,
    ).then(
      (last) => draftStore.update((d) => ({ ...d, last: { ...d.last, ...last } })),
      // Logging works without this, so a failure is not worth interrupting a workout for.
      () => {},
    );
  }, [missing, draft.session.id]);

  function choose(exercise: Exercise) {
    const added: PlanItem = { exercise: exercise.id, sets: 3, reps: '' };
    draftStore.update((d) => {
      const index = d.exercises.findIndex((item) => item.exercise === choosing);
      if (index < 0) return { ...d, exercises: [...d.exercises, added] };
      const old = d.exercises[index]!;
      const keepOld = visibleSets(d, old.exercise).length > 0;
      const exercises = [...d.exercises];
      exercises.splice(index, 1, ...(keepOld ? [old] : []), { ...old, exercise: exercise.id });
      return { ...d, exercises };
    });
    setChoosing(undefined);
  }

  return (
    <>
      <div className="row">
        <h2>{draft.session.name}</h2>
        <p className="muted small" role="status">
          {waiting > 0 ? `${t.syncing}: ${waiting}` : draft.sets.length > 0 && t.allSynced}
        </p>
      </div>
      {draft.restUntil !== null && <RestTimer key={draft.restUntil} until={draft.restUntil} />}
      <div className="stack">
        {draft.exercises.map((item) => (
          <ExerciseBlock
            key={item.exercise}
            item={item}
            exercise={find(item.exercise)}
            draft={draft}
            library={library}
            onReplace={() => setChoosing(item.exercise)}
          />
        ))}
      </div>
      <div className="row start">
        <button type="button" onClick={() => setChoosing('add')}>
          {t.addExercise}
        </button>
        {draft.sets.length > 0 ? (
          <button type="button" className="primary" onClick={() => setFinishing(true)}>
            {t.finish}
          </button>
        ) : (
          <button
            type="button"
            className="danger"
            disabled={cancel.busy}
            onClick={() =>
              void cancel.run(async () => {
                await api(`/data/sessions/${draft.session.id}`, 'DELETE');
                draftStore.set(null);
                onDone();
              })
            }
          >
            {t.cancelWorkout}
          </button>
        )}
      </div>
      <ErrorMessage code={cancel.error} />
      {choosing && (
        <Exercises
          title={choosing === 'add' ? t.addExercise : t.replace}
          library={library}
          changeLibrary={changeLibrary}
          initialMuscle={(find(choosing)?.muscleGroup as MuscleGroup | null | undefined) ?? 'Chest'}
          exclude={draft.exercises.map((item) => item.exercise)}
          onChoose={choose}
          onClose={() => setChoosing(undefined)}
        />
      )}
      {finishing && <FinishDialog draft={draft} onClose={() => setFinishing(false)} onDone={onDone} />}
    </>
  );
}
