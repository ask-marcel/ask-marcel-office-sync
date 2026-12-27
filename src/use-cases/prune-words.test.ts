import { describe, expect, it } from 'bun:test';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { err, ok } from '../domain/result.ts';
import type { Standing } from './own-words.ts';
import type { PruneWordsDeps } from './prune-words.ts';
import { sortUnits } from './prune-words.ts';

const unit = (name: string, files: ReadonlyArray<string>, sourceKind: 'mailbox' | 'archive' = 'mailbox'): PruneUnit => ({
  facts: { key: name, age: '2026-09-01' },
  note: `Mailbox/${name}.md`,
  files: files.map((file) => `kb/Mailbox/${file}`),
  row: { sourceKind, source: 'Mailbox', key: name, kind: 'pruned', what: [], who: 'unknown', path: `Mailbox/${name}.md` },
  ageLabel: 'last message',
});

type Asked = { readonly deps: PruneWordsDeps; readonly moved: string[] };

const weightOf = (path: string): number => (path.includes('/kept/') ? 20 : 10);

// Each file weighs 10 bytes, and 10 more once it was moved.
const asking = (standings: Readonly<Record<string, Standing>>, held = ''): Asked => {
  const moved: string[] = [];
  return {
    moved,
    deps: {
      disk: { sizeOf: async (path) => (path.endsWith('gone.md') ? undefined : weightOf(path)) },
      words: {
        kbRoot: 'kb',
        wouldGo: () => undefined,
        judgeAgain: async () => 'own',
        judge: async (path) => standings[path.slice('kb/Mailbox/'.length)] ?? 'own',
        keepAside: async (paths) => {
          if (paths.some((path) => path.endsWith(held)) && held !== '') return err({ kind: 'write-failed', path: held, message: 'held open' });
          moved.push(...paths);
          return ok(paths.map((path) => path.replace('kb/', 'kb/_archive/kept/')));
        },
      },
    },
  };
};

describe('the old units of a source, by the words of a person in them', () => {
  it('all go when there is no way to ask, or when the tool wrote each file', async () => {
    const units = [unit('a', ['a.md', 'a.pdf'])];
    expect(await sortUnits({ disk: { sizeOf: async () => 1 } }, units, false)).toEqual({ goes: units, mine: new Set(), left: [] });
    expect(await sortUnits(asking({ 'a.pdf': 'gone' }).deps, units, false)).toEqual({ goes: units, mine: new Set(), left: [] });
  });

  it('go without the files that somebody changed, and the row of a changed note says where it is', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed', 'b.xlsx': 'changed' });
    const [a, b] = [unit('a', ['a.md', 'a.pdf']), unit('b', ['b.md', 'b.xlsx'])];
    const sorted = await sortUnits(deps, [a, b], false);

    expect(moved).toEqual(['kb/Mailbox/a.md', 'kb/Mailbox/b.xlsx']);
    expect(sorted.goes).toEqual([{ ...a, row: { ...a.row, archivePath: '_archive/kept/Mailbox/a.md' } }, b]);
    expect([...sorted.mine]).toEqual(moved);
    expect(sorted.words).toEqual({
      moved: { count: 2, bytes: 40 },
      keptIn: ['kb/_archive/kept/Mailbox/a.md', 'kb/_archive/kept/Mailbox/b.xlsx'],
      stays: { count: 0, bytes: 0 },
      unknown: { count: 0, bytes: 0 },
      refused: 0,
    });
  });

  it('are only told in a dry run', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed' });
    const a = unit('a', ['a.md', 'a.pdf']);
    const sorted = await sortUnits(deps, [a], true);

    expect([moved, sorted.goes, sorted.words?.keptIn, sorted.words?.moved]).toEqual([[], [a], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it, so it goes to _archive/kept/ and is not deleted' }]);
  });

  it('stay whole when nobody knows of one file, also beside one that somebody changed', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed', 'gone.md': 'unknown' });
    const sorted = await sortUnits(deps, [unit('a', ['a.md', 'gone.md'])], false);

    expect([moved, sorted.goes, sorted.words?.unknown]).toEqual([[], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'nobody knows whether somebody wrote in it' }]);
  });

  it('stay in the archive when somebody changed such a copy', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed' });
    const sorted = await sortUnits(deps, [unit('a', ['a.md'], 'archive')], false);

    expect([moved, sorted.goes, sorted.words?.stays]).toEqual([[], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it' }]);
  });

  it('stay whole when the disk does not let a changed file go, and the other ones go', async () => {
    const { deps } = asking({ 'a.md': 'changed', 'b.md': 'changed' }, 'a.md');
    const b = unit('b', ['b.md']);
    const sorted = await sortUnits(deps, [unit('a', ['a.md']), b], false);

    expect([sorted.goes.map(({ note }) => note), sorted.words?.refused, sorted.words?.moved.count]).toEqual([[b.note], 1, 1]);
    expect(sorted.left.at(-1)).toEqual({ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it, and it could not be moved: held open' });
  });
});
