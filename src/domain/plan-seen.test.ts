import { describe, expect, it } from 'bun:test';
import { parsePlanNames, planNames } from './plan-names.ts';
import { emptyPlanState, parsePlanState, serializePlanState, withTask } from './plan-state.ts';
import { parsePlanTask } from './planner.ts';

const PLAN = { id: 'plan-1', title: 'Offsite', groupId: '' };
const RECORD = { file: 'kb/a.md', fingerprint: 'x', title: 'a' };

const seenAfter = (seen: unknown): unknown => {
  const raw = JSON.parse(serializePlanState(withTask(emptyPlanState(PLAN), 'a', RECORD))) as object;
  const read = parsePlanState({ ...raw, tasks: { a: { ...RECORD, seen } } });
  return read.ok ? read.value.tasks['a']?.seen : read.error;
};

describe('what a state keeps of the last read of the details of a card', () => {
  it('is read back whole, or not at all', () => {
    const seen = { card: 'c', details: 'd', asked: '2026-09-12' };
    expect(seenAfter(seen)).toEqual(seen);
    for (const damaged of [undefined, null, 'c', {}, { ...seen, card: 1 }, { ...seen, details: undefined }, { ...seen, asked: null }]) expect(seenAfter(damaged)).toBeUndefined();
  });
});

describe('what a card says of its details', () => {
  it('is each part that Microsoft gave, also a none', () => {
    const raw = { id: 'a', hasDescription: false, checklistItemCount: 3, activeChecklistItemCount: 0, referenceCount: 2 };
    expect(parsePlanTask(raw)?.shows).toEqual({ hasDescription: false, checklist: 3, open: 0, references: 2 });
    expect(parsePlanTask({ id: 'a', checklistItemCount: 1, referenceCount: '2', hasDescription: null })?.shows).toEqual({ checklist: 1 });
    expect(Object.keys(parsePlanTask({ id: 'a' }) ?? {})).not.toContain('shows');
  });
});

describe('the day of a name', () => {
  it('is read back for each person, in the order of the ids, and is absent when there is none', () => {
    const asked = new Map([
      ['b', '2026-09-12'],
      ['a', '2026-09-11'],
    ]);
    const names = planNames(new Map([['b', 'Bea']]), undefined, asked);
    expect(Object.keys(names.asked ?? {})).toEqual(['a', 'b']);
    expect(parsePlanNames(JSON.parse(JSON.stringify(names)))).toEqual(names);
    expect(Object.keys(planNames(new Map(), undefined))).not.toContain('asked');
    expect(parsePlanNames({ people: {}, asked: ['2026-09-12', 7] })?.asked).toEqual({ '0': '2026-09-12' });
    expect(parsePlanNames({ people: {}, asked: 'text' })).toEqual({ people: {} });
  });
});
