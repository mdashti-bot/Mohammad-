import { expect, it } from 'vitest';
import { ApiFailure, type api } from '../api.ts';
import {
  addSet,
  changeSet,
  deleteSet,
  pendingCount,
  sendPending,
  visibleSets,
  type Draft,
  type SetValues,
} from './draft.ts';

const values = (weightKg: number): SetValues => ({
  setType: 'Working',
  weightKg,
  reps: 10,
  rpe: null,
  restSeconds: 90,
  notes: null,
});
const bench = { id: 'bench', name: 'Bench', equipment: 'bar' };

/** A store in memory and a server that remembers rows, like the Worker does. */
function setUp() {
  let draft: Draft | null = {
    session: { id: 's', name: 'Push A', date: '2026-01-01', startedAt: '' },
    exercises: [],
    sets: [],
    last: {},
    restUntil: null,
  };
  const store = {
    get: () => draft,
    set: (next: Draft | null) => void (draft = next),
    update: (change: (d: Draft) => Draft) => void (draft = change(draft!)),
    subscribe: () => () => {},
  };
  const rows = new Map<string, any>();
  const server = {
    online: true,
    /** Saves the row but loses the answer, as a dropped connection can. */
    loseNextAnswer: false,
    beforeAnswer: () => {},
    calls: 0,
  };
  const request = (async (path: string, method: string, body: any) => {
    server.calls++;
    if (!server.online) throw new ApiFailure('offline');
    const id = path.split('/')[3];
    let result: any = {};
    if (method === 'POST') {
      if (body.reps > 1000) throw new ApiFailure('invalid_input');
      result = [...rows.values()].find((row) => row.entryId === body.entryId);
      if (!result) {
        result = { ...body, id: `row-${rows.size + 1}` };
        rows.set(result.id, result);
      }
      result = { ...result };
    } else {
      if (!rows.has(id!)) throw new ApiFailure('not_found');
      if (method === 'PATCH') rows.set(id!, { ...rows.get(id!), ...body });
      else rows.delete(id!);
    }
    server.beforeAnswer();
    if (server.loseNextAnswer) {
      server.loseNextAnswer = false;
      throw new ApiFailure('offline');
    }
    return result;
  }) as typeof api;
  const weights = () => [...rows.values()].map((row) => row.weightKg);
  return { store, server, weights, sync: () => sendPending(store, request) };
}

it('keeps sets logged offline and sends them in order later', async () => {
  const { store, server, weights, sync } = setUp();
  server.online = false;
  for (const kg of [50, 55, 60]) store.update((d) => addSet(d, bench, values(kg)));
  expect(await sync()).toBe('offline');
  expect(pendingCount(store.get()!)).toBe(3);
  expect(visibleSets(store.get()!, 'bench').map((s) => s.setNumber)).toEqual([1, 2, 3]);
  server.online = true;
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([50, 55, 60]);
  expect(pendingCount(store.get()!)).toBe(0);
});

it('does not duplicate a set when the answer was lost', async () => {
  const { store, server, weights, sync } = setUp();
  store.update((d) => addSet(d, bench, values(50)));
  server.loseNextAnswer = true;
  expect(await sync()).toBe('offline');
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([50]);
});

it('saves a correction made after the answer was lost', async () => {
  const { store, server, weights, sync } = setUp();
  store.update((d) => addSet(d, bench, values(50)));
  server.loseNextAnswer = true;
  await sync();
  store.update((d) => changeSet(d, d.sets[0]!.entryId, values(52.5)));
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([52.5]);
});

it('saves a correction made while the set was being sent', async () => {
  const { store, server, weights, sync } = setUp();
  store.update((d) => addSet(d, bench, values(50)));
  server.beforeAnswer = () => {
    server.beforeAnswer = () => {};
    store.update((d) => changeSet(d, d.sets[0]!.entryId, values(70)));
  };
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([70]);
});

it('deletes a set everywhere, even one whose answer was lost or that is being sent', async () => {
  const { store, server, weights, sync } = setUp();
  store.update((d) => addSet(d, bench, values(50)));
  server.loseNextAnswer = true;
  await sync();
  store.update((d) => deleteSet(d, d.sets[0]!.entryId));
  expect(visibleSets(store.get()!, 'bench')).toHaveLength(0);
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([]);

  store.update((d) => addSet(d, bench, values(60)));
  server.beforeAnswer = () => {
    server.beforeAnswer = () => {};
    store.update((d) => deleteSet(d, d.sets[0]!.entryId));
  };
  expect(await sync()).toBeNull();
  expect(weights()).toEqual([]);
  expect(store.get()!.sets).toEqual([]);
});

it('removes a set that was never sent without contacting the server', () => {
  const { store, server } = setUp();
  store.update((d) => addSet(d, bench, values(50)));
  store.update((d) => deleteSet(d, d.sets[0]!.entryId));
  expect(store.get()!.sets).toEqual([]);
  expect(server.calls).toBe(0);
});

it('sends the other sets when one is refused', async () => {
  const { store, weights, sync } = setUp();
  store.update((d) => addSet(d, bench, { ...values(50), reps: 5000 }));
  store.update((d) => addSet(d, bench, values(55)));
  expect(await sync()).toBe('invalid_input');
  expect(weights()).toEqual([55]);
  expect(pendingCount(store.get()!)).toBe(1);
});
