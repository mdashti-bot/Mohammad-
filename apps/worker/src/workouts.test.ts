import {
  exerciseOptions,
  MUSCLE_GROUPS,
  parsePlan,
  resourceOf,
  todayInKuwait,
  type Library,
} from '@fitness/shared';
import { describe, expect, it } from 'vitest';
import { call, create, items, world } from '../test/harness.ts';
import { catalog } from './catalog.ts';
import { parseValues } from './convert.ts';

async function addStarter() {
  let done = 0;
  let total = 1;
  while (done < total) {
    ({ done, total } = (await call('POST', '/workouts/starter', { from: done })).data);
  }
}
const library = async (): Promise<Library> => (await call('GET', '/workouts/library')).data;

describe('starter catalogue', () => {
  it('is valid, complete and internally consistent', () => {
    for (const item of catalog.equipment) parseValues(resourceOf('equipment'), item, false);
    for (const { values } of catalog.exercises) {
      parseValues(resourceOf('exercises'), values, false);
      expect(values.arabicInstructions).toMatch(/[\u0600-\u06ff]/);
    }
    const equipment = catalog.equipment.map((item) => item.name);
    const exercises = catalog.exercises.map((item) => item.values.name);
    expect(new Set(exercises).size).toBe(exercises.length);
    for (const item of catalog.exercises) expect(equipment).toContain(item.equipmentName);
    for (const program of catalog.programs) {
      for (const [name] of program.plan) expect(exercises).toContain(name);
    }
  });

  it('is copied once, even when run again or while Notion lags', async () => {
    world.notion.indexLag = true;
    await addStarter();
    await addStarter();
    world.notion.indexLag = false;
    const { equipment, exercises, programs } = await library();
    expect(equipment).toHaveLength(catalog.equipment.length);
    expect(exercises).toHaveLength(catalog.exercises.length);
    expect(programs.map((p) => p.name)).toEqual(['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B']);
    const bench = exercises.find((e) => e.name === 'Barbell Bench Press')!;
    expect(parsePlan(programs[0]!.plan)[0]).toEqual({ exercise: bench.id, sets: 3, reps: '6-10' });
    expect(equipment.find((e) => e.id === bench.equipment[0])?.name).toBe('Barbell');
  });

  it('keeps changes the owner already made', async () => {
    await create('equipment', { name: 'Barbell', type: 'Barbell', available: false });
    await addStarter();
    expect((await library()).equipment.filter((e) => e.name === 'Barbell')).toMatchObject([
      { available: false },
    ]);
  });

  it('rejects a bad starting point', async () => {
    for (const from of [-1, 1.5, 9999, 'x']) {
      expect((await call('POST', '/workouts/starter', { from })).status).toBe(400);
    }
  });
});

describe('exercise options', () => {
  it('offers five for every muscle group, with different equipment first', async () => {
    await addStarter();
    const all = await library();
    for (const muscle of MUSCLE_GROUPS) expect(exerciseOptions(all, muscle)).toHaveLength(5);
    const typeOf = (id?: string) => all.equipment.find((e) => e.id === id)?.type;
    const types = exerciseOptions(all, 'Chest').map((e) => typeOf(e.equipment[0]));
    expect(new Set(types)).toEqual(new Set(['Machine', 'Smith Machine', 'Barbell', 'Dumbbell', 'Cable']));
  });

  it('still offers five replacements for every exercise in the starter program', async () => {
    await addStarter();
    const all = await library();
    for (const program of all.programs) {
      const used = parsePlan(program.plan).map((item) => item.exercise);
      for (const id of used) {
        const muscle = all.exercises.find((e) => e.id === id)!.muscleGroup!;
        expect(exerciseOptions(all, muscle, 5, used), `${program.name} ${muscle}`).toHaveLength(5);
      }
    }
  });

  it('leaves out missing equipment and puts preferred exercises first', async () => {
    await addStarter();
    const all = await library();
    const smith = all.equipment.find((e) => e.name === 'Smith Machine')!;
    smith.available = false;
    const cable = all.exercises.find((e) => e.name === 'Cable Chest Press')!;
    cable.preferred = true;
    const options = exerciseOptions(all, 'Chest');
    expect(options[0]).toBe(cable);
    expect(options.map((e) => e.name)).not.toContain('Smith Machine Bench Press');
    expect(exerciseOptions(all, 'Chest', 5, [cable.id])).not.toContain(cable);
  });

  it('copes with a plan broken by hand in Notion', () => {
    expect(parsePlan(null)).toEqual([]);
    expect(parsePlan('{oops')).toEqual([]);
    expect(parsePlan('{"a":1}')).toEqual([]);
    expect(parsePlan('[null, {"exercise":"x","sets":"many"}, {"sets":3}]')).toEqual([
      { exercise: 'x', sets: 3, reps: '' },
    ]);
  });
});

describe('workouts', () => {
  const start = (entryId: string) => call('POST', '/workouts/start', { entryId, name: 'Push A' });
  const set = (session: string, exercise: string, extra: object) => ({
    name: 'Set',
    date: todayInKuwait(),
    session: [session],
    exercise: [exercise],
    setType: 'Working',
    completed: true,
    ...extra,
  });

  it('starts once, linked to today, and shows as unfinished until completed', async () => {
    const [first, second] = await Promise.all([start('w-1'), start('w-1')]);
    expect(first.data.id).toBe(second.data.id);
    expect(first.data).toMatchObject({ name: 'Push A', date: todayInKuwait(), status: 'In progress' });
    expect((await items('/data/days'))[0].id).toBe(first.data.day[0]);
    expect((await library()).active?.id).toBe(first.data.id);
    await call('PATCH', `/data/sessions/${first.data.id}`, { status: 'Completed' });
    expect((await library()).active).toBeNull();
  });

  it('remembers last time for the same equipment only', async () => {
    const machine = await create('equipment', { name: 'A', type: 'Machine' });
    const barbell = await create('equipment', { name: 'B', type: 'Barbell' });
    const press = await create('exercises', { name: 'Press', muscleGroup: 'Chest' });
    const old = await create('sessions', { name: 'Old', date: '2026-01-01', entryId: 's-0' });
    const before = await create('sessions', { name: 'Before', date: '2026-01-08', entryId: 's-1' });
    const other = await create('sessions', { name: 'Other', date: '2026-01-09', entryId: 's-2' });
    const now = (await start('w-1')).data;
    const add = (session: { id: string }, date: string, gear: { id: string }, n: number, kg: number) =>
      create('sets', {
        ...set(session.id, press.id, { equipment: [gear.id], setNumber: n, weightKg: kg, reps: 10 }),
        date,
        entryId: `${session.id}-${n}-${kg}`,
      });
    await add(old, '2026-01-01', machine, 1, 40);
    await add(before, '2026-01-08', machine, 2, 55);
    await add(before, '2026-01-08', machine, 1, 50);
    await add(other, '2026-01-09', barbell, 1, 80);
    await add(now, todayInKuwait(), machine, 1, 60);

    const last = async (equipment: string) =>
      (await call('GET', `/workouts/last?session=${now.id}&exercises=${press.id}:${equipment}`)).data[press.id];
    expect(await last(machine.id)).toMatchObject({
      date: '2026-01-08',
      sets: [{ weightKg: 50 }, { weightKg: 55 }],
    });
    expect(await last(barbell.id)).toMatchObject({ date: '2026-01-09', sets: [{ weightKg: 80 }] });
    const fresh = await create('exercises', { name: 'New', muscleGroup: 'Chest' });
    expect((await call('GET', `/workouts/last?exercises=${fresh.id}`)).data).toEqual({ [fresh.id]: null });
  });

  it('rejects malformed requests', async () => {
    expect((await call('GET', '/workouts/last?exercises=nope')).status).toBe(400);
    expect((await call('GET', '/workouts/last')).status).toBe(400);
    expect((await call('POST', '/workouts/start', { name: 'x' })).status).toBe(422);
    expect((await call('GET', '/workouts/nope')).status).toBe(404);
  });
});
