import {
  parsePlan,
  todayInKuwait,
  type Library,
  type Page,
  type PlanItem,
  type Program,
  type WorkoutSession,
  type WorkoutSet,
} from '@fitness/shared';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api.ts';
import { awardsChecked } from '../home/checked.ts';
import { Dialog, ErrorMessage, useApp, useTask } from '../ui.tsx';
import { ActiveWorkout } from './ActiveWorkout.tsx';
import { draftFrom, draftStore, LIBRARY_KEY } from './draft.ts';
import { EquipmentList, Exercises, type ChangeLibrary } from './Exercises.tsx';
import { ProgramDay } from './ProgramDay.tsx';
import { useNames, useSetText } from './shared.tsx';

function Starter({ onDone }: { onDone: () => void }) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [progress, setProgress] = useState({ done: 0, total: 88 });
  const add = () =>
    void run(async () => {
      let { done, total } = progress;
      while (done < total) {
        ({ done, total } = await api<typeof progress>('/workouts/starter', 'POST', { from: done }));
        setProgress({ done, total });
      }
      onDone();
    });
  return (
    <section className="card">
      <h2>{t.starterTitle}</h2>
      <p className="muted">{busy ? t.starterProgress : t.starterText}</p>
      {progress.done > 0 && (
        <progress
          value={progress.done}
          max={progress.total}
          aria-label={`${number(progress.done)} / ${number(progress.total)}`}
        />
      )}
      <ErrorMessage code={error} />
      <button type="button" className="primary" disabled={busy} onClick={add}>
        {busy ? `${number(progress.done)} / ${number(progress.total)}` : t.starterAdd}
      </button>
    </section>
  );
}

function SessionDetails({
  session,
  library,
  onClose,
}: {
  session: WorkoutSession;
  library: Library;
  onClose: () => void;
}) {
  const { t, number, date } = useApp();
  const nameOf = useNames();
  const setText = useSetText();
  const { error, run } = useTask();
  const [sets, setSets] = useState<WorkoutSet[]>();
  const load = () =>
    void run(async () =>
      setSets((await api<Page<WorkoutSet>>(`/data/sets?session=${session.id}&limit=100`)).items),
    );
  useEffect(load, []);

  const ordered = [...(sets ?? [])].sort((a, b) => (a.setNumber ?? 0) - (b.setNumber ?? 0));
  const exercises = [...new Set(ordered.map((set) => set.exercise[0] ?? ''))];
  return (
    <Dialog title={session.name ?? t.freeWorkout} onClose={onClose}>
      <div className="stack">
        <p className="muted">
          {session.date && date(session.date)}
          {session.sessionRpe !== null && ` · ${t.rpe} ${number(session.sessionRpe, 1)}`}
        </p>
        {session.notes && <p dir="auto">{session.notes}</p>}
        <ErrorMessage code={error} onRetry={load} />
        {!sets && !error && <p role="status">{t.loading}</p>}
        {exercises.map((id) => {
          const own = ordered.filter((set) => set.exercise[0] === id);
          return (
            <section key={id}>
              <h3>
                <bdi>
                  {nameOf(library.exercises.find((exercise) => exercise.id === id)) ||
                    own[0]?.name?.replace(/ · \d+$/, '')}
                </bdi>
              </h3>
              <ol className="plain-sets">
                {own.map((set) => (
                  <li key={set.id}>
                    <bdi>{setText(set)}</bdi>
                    <span className="muted">
                      {set.setType === 'Warm-up' && ` · ${t['Warm-up']}`}
                      {set.setType === 'Drop set' && ` · ${t['Drop set']}`}
                      {set.rpe !== null && ` · ${t.rpe} ${number(set.rpe, 1)}`}
                      {set.notes && ` · ${set.notes}`}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}

function History({ library }: { library: Library }) {
  const { t, date } = useApp();
  const { busy, error, run } = useTask();
  const [pages, setPages] = useState<Page<WorkoutSession>>();
  const [open, setOpen] = useState<WorkoutSession>();
  const load = (cursor?: string) =>
    void run(async () => {
      const next = await api<Page<WorkoutSession>>(
        `/data/sessions?status=Completed&limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      setPages((shown) => ({ ...next, items: [...(cursor && shown ? shown.items : []), ...next.items] }));
    });
  useEffect(load, []);
  return (
    <section className="card">
      <h2>{t.history}</h2>
      <ErrorMessage code={error} onRetry={() => load()} />
      {!pages && !error && <p role="status">{t.loading}</p>}
      {pages?.items.length === 0 && <p className="muted">{t.noHistory}</p>}
      <ul className="list">
        {pages?.items.map((session) => (
          <li key={session.id}>
            <button type="button" className="item" onClick={() => setOpen(session)}>
              <bdi>{session.name}</bdi>
              <span className="muted">{session.date && date(session.date)}</span>
            </button>
          </li>
        ))}
      </ul>
      {pages?.nextCursor && (
        <button type="button" disabled={busy} onClick={() => load(pages.nextCursor ?? undefined)}>
          {busy ? t.loading : t.showMore}
        </button>
      )}
      {open && <SessionDetails session={open} library={library} onClose={() => setOpen(undefined)} />}
    </section>
  );
}

function Home({ library, changeLibrary }: { library: Library; changeLibrary: ChangeLibrary }) {
  const { t, number } = useApp();
  const nameOf = useNames();
  const { busy, error, run } = useTask();
  const [open, setOpen] = useState<'exercises' | 'equipment' | 'newDay' | Program>();
  const weekday = new Date(`${todayInKuwait()}T00:00:00Z`).toLocaleDateString('en', {
    weekday: 'long',
    timeZone: 'UTC',
  });
  // Kept for this visit, so a second tap after a lost answer continues the same workout.
  const [entryId] = useState(() => crypto.randomUUID());

  const start = (name: string, plan: PlanItem[], program?: Program) =>
    void run(async () => {
      const session = await api<WorkoutSession>('/workouts/start', 'POST', {
        entryId,
        name,
        ...(program && { program: [program.id] }),
      });
      const known = plan.filter((item) => library.exercises.some((e) => e.id === item.exercise));
      draftStore.set(draftFrom(session, [], known));
    });
  const resume = (session: WorkoutSession) =>
    void run(async () => {
      const sets = await api<Page<WorkoutSet>>(`/data/sets?session=${session.id}&limit=100`);
      const program = library.programs.find((p) => p.id === session.program[0]);
      draftStore.set(draftFrom(session, sets.items, parsePlan(program?.plan ?? null)));
    });
  const close = () => setOpen(undefined);

  return (
    <>
      {library.active && (
        <section className="card">
          <p>{t.continueElsewhere}</p>
          <div className="row">
            <strong>{library.active.name}</strong>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => library.active && resume(library.active)}
            >
              {t.continueWorkout}
            </button>
          </div>
        </section>
      )}
      <ErrorMessage code={error} />
      <div className="columns">
        <section className="card">
          <h2>{t.program}</h2>
          <ul className="list">
            {library.programs.map((program) => {
              const plan = parsePlan(program.plan);
              const isToday = program.weekday === weekday;
              return (
                <li key={program.id} className="card inner" data-today={isToday || undefined}>
                  <div className="row">
                    <h3>
                      <bdi>{program.name}</bdi>
                    </h3>
                    <span className={isToday ? 'good small' : 'muted small'}>
                      {isToday ? t.today : program.weekday && t[program.weekday as 'Sunday']}
                    </span>
                  </div>
                  <p className="muted small">
                    {plan
                      .map((item) => nameOf(library.exercises.find((e) => e.id === item.exercise)))
                      .filter(Boolean)
                      .join(' · ') || `${number(0)} ${t.exercises}`}
                  </p>
                  <div className="row start">
                    <button
                      type="button"
                      className={isToday ? 'primary' : undefined}
                      aria-label={`${t.startWorkout}: ${program.name}`}
                      disabled={busy}
                      onClick={() => start(program.name ?? t.freeWorkout, plan, program)}
                    >
                      {t.startWorkout}
                    </button>
                    <button
                      type="button"
                      aria-label={`${t.edit}: ${program.name}`}
                      onClick={() => setOpen(program)}
                    >
                      {t.edit}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="row start">
            <button type="button" disabled={busy} onClick={() => start(t.freeWorkout, [])}>
              {t.startEmpty}
            </button>
            <button type="button" onClick={() => setOpen('newDay')}>
              {t.newDay}
            </button>
          </div>
        </section>
        <div className="stack">
          <div className="buttons">
            <button type="button" onClick={() => setOpen('exercises')}>
              {t.exercises}
            </button>
            <button type="button" onClick={() => setOpen('equipment')}>
              {t.equipment}
            </button>
          </div>
          <History library={library} />
        </div>
      </div>
      {open === 'exercises' && <Exercises library={library} changeLibrary={changeLibrary} onClose={close} />}
      {open === 'equipment' && (
        <EquipmentList library={library} changeLibrary={changeLibrary} onClose={close} />
      )}
      {(open === 'newDay' || typeof open === 'object') && (
        <ProgramDay
          program={typeof open === 'object' ? open : undefined}
          library={library}
          changeLibrary={changeLibrary}
          onClose={close}
        />
      )}
    </>
  );
}

/** The last library seen, so a workout can go on if the page reloads without a connection. */
function savedLibrary(): Library | undefined {
  try {
    return (JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? 'null') as Library | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export function Workouts() {
  const { t } = useApp();
  const { error, run } = useTask();
  const draft = useSyncExternalStore(draftStore.subscribe, draftStore.get);
  const [library, setLibrary] = useState<Library | undefined>(() => (draft ? savedLibrary() : undefined));

  const changeLibrary: ChangeLibrary = useCallback(
    (change) =>
      setLibrary((shown) => {
        if (!shown) return shown;
        const next = change(shown);
        localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));
        return next;
      }),
    [],
  );
  const load = () =>
    void run(async () => {
      const loaded = await api<Library>('/workouts/library');
      localStorage.setItem(LIBRARY_KEY, JSON.stringify(loaded));
      setLibrary(loaded);
    });
  useEffect(load, []);

  if (!library) {
    return error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>;
  }
  if (draft) {
    return (
      <ActiveWorkout
        draft={draft}
        library={library}
        changeLibrary={changeLibrary}
        onDone={() => {
          awardsChecked.forget();
          changeLibrary((l) => ({ ...l, active: null }));
        }}
      />
    );
  }
  if (library.exercises.length === 0) return <Starter onDone={load} />;
  return <Home library={library} changeLibrary={changeLibrary} />;
}
