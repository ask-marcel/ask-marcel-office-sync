import { describe, expect, it } from 'bun:test';
import { parseChosen } from '../domain/chosen-sources.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { FILE, FIRST, afterFirst, day, item, lookAt, newOn, openWith, site } from '../test-helpers/look-for-new-harness.ts';

const CHOSEN = 'kb/.chosen-sources.json';
const PARTS = openWith({ channels: { t1: [item('c1'), item('c2'), item('c3')] }, libraries: { s1: [item('d1'), item('d2'), item('d3')] } });

const chosenIn = (files: FilesFake): unknown => {
  const parsed = parseChosen(files.written.get(CHOSEN) ?? '');
  return parsed.ok ? parsed.value : parsed.error;
};

describe('a new channel or library of a source that is copied', () => {
  it('joins what the person chose, and what he left out before does not', async () => {
    const files = await afterFirst();
    expect(files.written.has(CHOSEN)).toBe(false);

    const { sources } = await lookAt(files, day(2), PARTS);

    expect(sources?.new).toHaveLength(0);
    expect(sources?.joined.map(({ id }) => id)).toEqual(['c3', 'd3']);
    expect(chosenIn(files)).toEqual({
      sources: [
        { kind: 'team', ...item('t1'), parts: [{ ...item('c3'), joined: true }], since: '2026-12-02' },
        { kind: 'site', ...item('s1'), webUrl: site('s1').webUrl, parts: [{ ...item('d3'), joined: true }], since: '2026-12-02' },
      ],
      asked: [],
    });
  });

  it('keeps the rest of the choice', async () => {
    const files = await afterFirst();
    const plan = { kind: 'plan', ...item('p7'), since: '2026-12-01' };
    await files.writeText(CHOSEN, JSON.stringify({ version: 1, sources: [plan], asked: [] }));

    await lookAt(files, day(2), PARTS);

    expect(chosenIn(files)).toMatchObject({ sources: [plan, { id: 't1' }, { id: 's1' }] });
  });

  it('joins one time, also when the person then takes it out of the knowledge base', async () => {
    const files = await afterFirst();
    await lookAt(files, day(2), PARTS);
    await files.writeText(CHOSEN, JSON.stringify({ version: 1, sources: [], asked: [] }));

    const { sources } = await lookAt(files, day(3), PARTS);

    expect(sources?.new).toHaveLength(0);
    expect(sources?.joined).toHaveLength(2);
    expect(chosenIn(files)).toEqual({ sources: [], asked: [] });
  });

  it('is named for 30 days', async () => {
    const files = await afterFirst();
    await lookAt(files, '2026-12-02T08:00:00.000Z', PARTS);

    expect((await lookAt(files, '2027-01-01T08:00:00.000Z', PARTS)).sources?.joined.map(({ id }) => id)).toEqual(['c3', 'd3']);
    // Also when nothing else joins.
    expect((await lookAt(files, '2027-01-02T08:00:00.001Z', PARTS)).sources?.joined).toHaveLength(0);
  });

  it('stays in the list and joins at the next look when the choice cannot be read', async () => {
    const files = await afterFirst();
    await files.writeText(CHOSEN, '{');

    expect((await newOn(files, 2, PARTS)).map(({ id }) => id)).toEqual(['c3', 'd3']);
    expect(files.written.get(CHOSEN)).toBe('{');

    await files.writeText(CHOSEN, JSON.stringify({ version: 1, sources: [], asked: [] }));
    const { sources } = await lookAt(files, day(3), PARTS);
    // With the time of the look at which it joins, so the report of that look names it.
    expect(sources).toMatchObject({ new: [], joined: ['c3', 'd3'].map((id) => ({ id, firstSeen: day(3) })) });
  });

  it('leaves a new notebook of the site to the question', async () => {
    const files = await afterFirst();
    const open = openWith({ notebooks: { ...FIRST.notebooks, s1: [item('n1'), item('n3')] } });

    expect(await newOn(files, 2, open)).toMatchObject([{ id: 'n3', copy: ['--notebook', 'n3'] }]);
    expect(files.written.has(CHOSEN)).toBe(false);
    expect(files.written.has(FILE)).toBe(true);
  });
});
