import { describe, expect, it } from 'bun:test';
import { parseChosen, withoutJoined, withSource } from '../domain/chosen-sources.ts';
import type { Chosen, ChosenSource } from '../domain/chosen-sources.ts';
import { ok } from '../domain/result.ts';
import type { SourceRun } from './sync-site.ts';
import { openFirstCopy } from './first-copy.ts';
import type { FirstCopy } from './first-copy.ts';

const PART = { id: 'c3', name: 'Planning' };
const JOINED: ChosenSource = { kind: 'team', id: 't1', name: 'Contoso', since: '2026-12-02', parts: [{ ...PART, joined: true }] };
const RUN: SourceRun = {
  id: 'team!t1',
  kind: 'team',
  source: 'Contoso',
  summary: { converted: 0, moved: 0, archived: 0, skipped: 0, failed: 0, queued: 0 },
  notes: { skipped: [], failed: [], givenUp: [], archived: [] },
};

const copyOf = async (source: ChosenSource): Promise<FirstCopy> => {
  let held: Chosen = { sources: [source], asked: [] };
  const store = {
    load: async () => ok(held),
    save: async (now: Chosen) => {
      held = now;
      return ok(undefined);
    },
  };
  const opened = await openFirstCopy(store, '2026-12-02', false);
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
};

describe('a channel that came in by itself', () => {
  it('is not missing before a run tried it', async () => {
    const copy = await copyOf(JOINED);

    expect([copy.missing(), copy.named([])]).toEqual([[], []]);
  });

  it.each([
    ['refused it', { refusedParts: [{ id: 'c3', status: 503, message: 'busy' }] }],
    ['did not get it', {}],
  ])('is missing once a run %s', async (_, more) => {
    const copy = await copyOf(JOINED);
    await copy.settle(JOINED, ok({ ...RUN, ...more }), async () => []);

    expect(copy.missing()).toEqual(['Contoso (Planning)']);
    expect(copy.held().sources[0]?.parts?.[0]?.joined).toBeUndefined();
  });

  it('is missing when the person chooses it too', async () => {
    const copy = await copyOf(JOINED);
    await copy.change((now) => withSource(now, { ...JOINED, parts: [PART] }));

    expect(copy.missing()).toEqual(['Contoso (Planning)']);
  });

  it('goes when the person takes other parts of the source, and what he chose before stays', () => {
    const chosen = { id: 'c4', name: 'Deals' };
    const taken = { id: 'c5', name: 'Fairs', joined: true as const };
    const now = {
      sources: [
        { ...JOINED, parts: [{ ...PART, joined: true as const }, chosen, taken] },
        { ...JOINED, id: 't2' },
      ],
      asked: [],
    };

    expect(withoutJoined(now, 't1', [taken]).sources).toEqual([
      { ...JOINED, parts: [chosen, taken] },
      { ...JOINED, id: 't2' },
    ]);
    const whole: Chosen = { sources: [{ kind: 'team', id: 't1', name: 'Contoso' }], asked: [] };
    expect(withoutJoined(whole, 't1', [])).toEqual(whole);
  });

  it('is read from the file only in the form that is written', () => {
    const stored = (joined: unknown): string => JSON.stringify({ version: 1, sources: [{ ...JOINED, parts: [{ ...PART, joined }] }], asked: [] });

    expect([parseChosen(stored(true)).ok, parseChosen(stored('yes')).ok]).toEqual([true, false]);
  });
});
