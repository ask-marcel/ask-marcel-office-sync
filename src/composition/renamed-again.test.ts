import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { TWINS, choose, updateSaying, wholeCopy } from '../test-helpers/whole-copy-world.ts';
import { compareText } from '../domain/utilities/compare-text.ts';
import { exitCodeOf } from './exit-code.ts';

const foldersIn = (files: FilesFake): ReadonlyArray<string> =>
  [...new Set([...files.written.keys()].filter((path) => /^kb\/[^/_.]+\/[^/]+\//.test(path)).map((path) => path.split('/').slice(0, 3).join('/')))].toSorted(compareText);

const called = (name: string, which: 'first' | 'second'): string => (which === 'second' ? `${name} of 2027` : name);
const EDITED = '2026-09-13T08:00:00Z';

// A plan is not here: its folder follows its name.
describe('a source that got another name at Microsoft and is chosen again', () => {
  it.each(TWINS.filter(({ kind }) => kind !== 'plan'))('stays in its folder, and what is new comes there: $kind', async ({ second }) => {
    const files = await wholeCopy();
    await choose(files, second, '2026-09-11T10:00:00Z');
    const before = foldersIn(files);

    const again = await choose(files, second, '2026-09-12T10:00:00Z', { called });
    const later = await updateSaying(files, { called, edited: EDITED }, '2026-09-13T10:00:00Z');

    expect(foldersIn(files)).toEqual(before);
    expect([exitCodeOf(again.outcome), exitCodeOf(later.outcome)]).toEqual([0, 0]);
    const isNew = [...files.written].filter(([path, text]) => path.endsWith('.md') && !path.includes('/_') && text.includes('2026-09-13'));
    expect(isNew.length).toBeGreaterThan(0);
  });
});
