import type { LastTime, PlanItem, SetType, WorkoutSession, WorkoutSet } from '@fitness/shared';
import { api, ApiFailure, type FailureCode } from '../api.ts';

/**
 * The workout in progress, kept on this device so that logging works without a connection. Each set
 * remembers what still has to be sent to Notion.
 */

export interface SetValues {
  setType: SetType;
  weightKg: number;
  reps: number;
  rpe: number | null;
  restSeconds: number | null;
  notes: string | null;
}

export interface DraftSet extends SetValues {
  entryId: string;
  /** Known once the set has reached Notion. */
  id: string | null;
  exercise: string;
  equipment: string | null;
  setNumber: number;
  name: string;
  pending: 'save' | 'delete' | null;
  /** True once sending was tried, after which the set may exist in Notion even without a known id. */
  attempted: boolean;
  /** Goes up with each change, so a change made while sending is not lost. */
  revision: number;
}

export interface Draft {
  session: { id: string; name: string; date: string; startedAt: string };
  exercises: PlanItem[];
  sets: DraftSet[];
  last: Record<string, LastTime | null>;
  /** When the current rest ends, in milliseconds since 1970. */
  restUntil: number | null;
}

type Request = typeof api;

const KEY = 'fitness.workout';

function load(): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}

let current: Draft | null | undefined;
const listeners = new Set<() => void>();

export const draftStore = {
  get(): Draft | null {
    if (current === undefined) current = load();
    return current;
  },
  set(draft: Draft | null): void {
    current = draft;
    if (draft) localStorage.setItem(KEY, JSON.stringify(draft));
    else localStorage.removeItem(KEY);
    listeners.forEach((listener) => listener());
  },
  update(change: (draft: Draft) => Draft): void {
    const draft = draftStore.get();
    if (draft) draftStore.set(change(draft));
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const visibleSets = (draft: Draft, exercise: string): DraftSet[] =>
  draft.sets.filter((set) => set.exercise === exercise && set.pending !== 'delete');

export const pendingCount = (draft: Draft): number => draft.sets.filter((set) => set.pending).length;

export const LIBRARY_KEY = 'fitness.library';

/** Clears workout data from this device, unless some sets have not reached Notion yet. */
export function forgetWorkout(): void {
  localStorage.removeItem(LIBRARY_KEY);
  const draft = draftStore.get();
  if (draft && pendingCount(draft) === 0) draftStore.set(null);
}

export function addSet(
  draft: Draft,
  exercise: { id: string; name: string; equipment: string | null },
  values: SetValues,
): Draft {
  const numbers = draft.sets.filter((set) => set.exercise === exercise.id).map((set) => set.setNumber);
  const setNumber = Math.max(0, ...numbers) + 1;
  const set: DraftSet = {
    ...values,
    entryId: crypto.randomUUID(),
    id: null,
    exercise: exercise.id,
    equipment: exercise.equipment,
    setNumber,
    name: `${exercise.name} · ${setNumber}`.slice(0, 200),
    pending: 'save',
    attempted: false,
    revision: 0,
  };
  return { ...draft, sets: [...draft.sets, set] };
}

const mapSet = (draft: Draft, entryId: string, change: (set: DraftSet) => DraftSet): Draft => ({
  ...draft,
  sets: draft.sets.map((set) => (set.entryId === entryId ? change(set) : set)),
});

export const changeSet = (draft: Draft, entryId: string, values: SetValues): Draft =>
  mapSet(draft, entryId, (set) => ({ ...set, ...values, pending: 'save', revision: set.revision + 1 }));

/** Sets that never left this device disappear at once; others are deleted from Notion too. */
export const deleteSet = (draft: Draft, entryId: string): Draft => ({
  ...draft,
  sets: draft.sets.flatMap((set) => {
    if (set.entryId !== entryId) return [set];
    if (!set.id && !set.attempted) return [];
    return [{ ...set, pending: 'delete' as const, revision: set.revision + 1 }];
  }),
});

/** Rebuilds a workout that was started on another device. */
export function draftFrom(session: WorkoutSession, sets: WorkoutSet[], plan: PlanItem[]): Draft {
  const exercises = [...plan];
  const ordered = [...sets].sort((a, b) => (a.setNumber ?? 0) - (b.setNumber ?? 0));
  for (const set of ordered) {
    const exercise = set.exercise[0];
    if (exercise && !exercises.some((item) => item.exercise === exercise)) {
      exercises.push({ exercise, sets: 3, reps: '' });
    }
  }
  return {
    session: {
      id: session.id,
      name: session.name ?? '',
      date: session.date ?? '',
      startedAt: session.startedAt ?? new Date().toISOString(),
    },
    exercises,
    sets: ordered.map((set) => ({
      entryId: set.entryId ?? set.id,
      id: set.id,
      exercise: set.exercise[0] ?? '',
      equipment: set.equipment[0] ?? null,
      setNumber: set.setNumber ?? 1,
      name: set.name ?? '',
      setType: (set.setType as SetType | null) ?? 'Working',
      weightKg: set.weightKg ?? 0,
      reps: set.reps ?? 0,
      rpe: set.rpe,
      restSeconds: set.restSeconds,
      notes: set.notes,
      pending: null,
      attempted: true,
      revision: 0,
    })),
    last: {},
    restUntil: null,
  };
}

const valuesOf = ({ setType, weightKg, reps, rpe, restSeconds, notes }: DraftSet) => ({
  setType,
  weightKg,
  reps,
  rpe,
  restSeconds,
  notes,
});

async function send(request: Request, session: Draft['session'], set: DraftSet): Promise<string> {
  const values = valuesOf(set);
  if (set.id) {
    await request(`/data/sets/${set.id}`, 'PATCH', values);
    return set.id;
  }
  const saved = await request<WorkoutSet>('/data/sets', 'POST', {
    ...values,
    entryId: set.entryId,
    name: set.name,
    date: session.date,
    session: [session.id],
    exercise: [set.exercise],
    equipment: set.equipment ? [set.equipment] : [],
    setNumber: set.setNumber,
    completed: true,
  });
  // An earlier try may have got through before the set was changed; Notion then has the old values.
  if (Object.entries(values).some(([key, value]) => saved[key as keyof typeof values] !== value)) {
    await request(`/data/sets/${saved.id}`, 'PATCH', values);
  }
  return saved.id;
}

/** Problems with one set, which should not hold up the others. */
const ownProblem = (error: unknown): error is ApiFailure =>
  error instanceof ApiFailure && ['invalid_input', 'bad_request', 'not_found'].includes(error.code);

/** Sends everything that is waiting, oldest first. Returns the last problem, if any. */
export async function sendPending(store = draftStore, request: Request = api): Promise<FailureCode | null> {
  const skipped = new Set<string>();
  let problem: FailureCode | null = null;
  for (;;) {
    const draft = store.get();
    const set = draft?.sets.find((s) => s.pending && !skipped.has(s.entryId));
    if (!draft || !set) return problem;
    const { entryId, revision } = set;
    try {
      if (set.pending === 'delete') {
        const id = set.id ?? (await send(request, draft.session, set));
        await request(`/data/sets/${id}`, 'DELETE').catch((error) => {
          if (!(error instanceof ApiFailure) || error.code !== 'not_found') throw error;
        });
        store.update((d) => ({ ...d, sets: d.sets.filter((s) => s.entryId !== entryId) }));
        continue;
      }
      store.update((d) => mapSet(d, entryId, (s) => ({ ...s, attempted: true })));
      const id = await send(request, draft.session, set);
      store.update((d) =>
        mapSet(d, entryId, (s) => ({ ...s, id, pending: s.revision === revision ? null : s.pending })),
      );
    } catch (error) {
      if (!ownProblem(error)) return error instanceof ApiFailure ? error.code : 'internal_error';
      problem = error.code;
      skipped.add(entryId);
    }
  }
}

let running: Promise<FailureCode | null> | null = null;

/** Sends what is waiting, without ever running twice at once. */
export function syncWorkout(): Promise<FailureCode | null> {
  running ??= sendPending().finally(() => {
    running = null;
  });
  return running;
}
