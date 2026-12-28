import { describe, expect, it } from 'bun:test';
import { NO_WORDS } from '../domain/prune-summary.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { err, ok } from '../domain/result.ts';
import type { Standing } from './own-words.ts';
import type { PruneWordsDeps } from './prune-words.ts';
import { sortFiles, sortUnits, unnamedMoves } from './prune-words.ts';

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
        lookAgain: () => undefined,
        unnamed: async () => [],
        judgeAgain: async () => 'own',
        letGo: async (path) => !path.endsWith('unread.md'),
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
    expect(await sortUnits({ disk: { sizeOf: async () => 1 } }, units, { dryRun: false })).toEqual({ goes: units, mine: new Set(), left: [], unsure: new Set() });
    expect(await sortUnits(asking({ 'a.pdf': 'gone' }).deps, units, { dryRun: false })).toEqual({ goes: units, mine: new Set(), left: [], unsure: new Set() });
  });

  it('go without the files that somebody changed, and the row of a changed note says where it is', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed', 'b.xlsx': 'changed' });
    const [a, b] = [unit('a', ['a.md', 'a.pdf']), unit('b', ['b.md', 'b.xlsx'])];
    const sorted = await sortUnits(deps, [a, b], { dryRun: false });

    expect(moved).toEqual(['kb/Mailbox/a.md', 'kb/Mailbox/b.xlsx']);
    expect(sorted.goes).toEqual([{ ...a, row: { ...a.row, archivePath: '_archive/kept/Mailbox/a.md' } }, b]);
    expect([...sorted.mine]).toEqual(moved);
    expect(sorted.words).toEqual({
      moved: { count: 2, bytes: 40 },
      keptIn: ['kb/_archive/kept/Mailbox/a.md', 'kb/_archive/kept/Mailbox/b.xlsx'],
      stays: { count: 0, bytes: 0 },
      unknown: { count: 0, bytes: 0 },
      unsure: { count: 0, bytes: 0 },
      unread: { count: 0, bytes: 0 },
      earlier: { count: 0, bytes: 0 },
      refused: 0,
    });
  });

  it('are only told in a dry run', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed' });
    const a = unit('a', ['a.md', 'a.pdf']);
    const sorted = await sortUnits(deps, [a], { dryRun: true });

    expect([moved, sorted.goes, sorted.words?.keptIn, sorted.words?.moved]).toEqual([[], [a], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it, so it goes to _archive/kept/ and is not deleted' }]);
  });

  it('stay whole when nobody knows of one file, also beside one that somebody changed', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed', 'gone.md': 'unknown' });
    const sorted = await sortUnits(deps, [unit('a', ['a.md', 'gone.md'])], { dryRun: false });

    expect([moved, sorted.goes, sorted.words?.unknown]).toEqual([[], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'nobody knows whether somebody wrote in it' }]);
  });

  it('stay in the archive when somebody changed such a copy', async () => {
    const { deps, moved } = asking({ 'a.md': 'changed' });
    const sorted = await sortUnits(deps, [unit('a', ['a.md'], 'archive')], { dryRun: false });

    expect([moved, sorted.goes, sorted.words?.stays]).toEqual([[], [], { count: 1, bytes: 10 }]);
    expect(sorted.left).toEqual([{ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it' }]);
  });

  it('stay whole when the disk does not let a changed file go, and the other ones go', async () => {
    const { deps } = asking({ 'a.md': 'changed', 'b.md': 'changed' }, 'a.md');
    const b = unit('b', ['b.md']);
    const sorted = await sortUnits(deps, [unit('a', ['a.md']), b], { dryRun: false });

    expect([sorted.goes.map(({ note }) => note), sorted.words?.refused, sorted.words?.moved.count]).toEqual([[b.note], 1, 1]);
    expect(sorted.left.at(-1)).toEqual({ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it, and it could not be moved: held open' });
  });
});

describe('the old units when the person asks to delete also what nobody knows', () => {
  const rules = { dryRun: false, deleteUnknown: true };

  it('go, and are counted without the changed file beside, which is moved as ever', async () => {
    const { deps, moved } = asking({ 'a.md': 'unknown', 'a.xlsx': 'changed' });
    const [a, b] = [unit('a', ['a.md', 'a.pdf', 'a.xlsx']), unit('b', ['b.md'])];
    const sorted = await sortUnits(deps, [a, b], rules);

    expect([sorted.goes, moved, [...sorted.unsure]]).toEqual([[a, b], ['kb/Mailbox/a.xlsx'], ['Mailbox/a.md']]);
    expect([sorted.words?.unsure, sorted.words?.unknown]).toEqual([
      { count: 1, bytes: 20 },
      { count: 0, bytes: 0 },
    ]);
  });

  it('are told of also when nothing stays', async () => {
    const sorted = await sortUnits(asking({ 'a.md': 'unknown' }).deps, [unit('a', ['a.md'])], { ...rules, dryRun: true });
    expect([sorted.left, sorted.words?.unsure.count]).toEqual([[], 1]);
  });

  it('stay when a file or its record does not read', async () => {
    const sorted = await sortUnits(asking({ 'unread.md': 'unknown' }).deps, [unit('a', ['a.md', 'unread.md'])], rules);
    expect([sorted.goes, [...sorted.unsure], sorted.words?.unknown.count]).toEqual([[], [], 1]);
  });
});

describe('the files of no unit', () => {
  const at = (name: string): string => `kb/Mailbox/${name}`;
  const paths = ['own.png', 'gone.md', 'mine.png', 'old.png'].map(at);
  const standings = { 'mine.png': 'changed', 'old.png': 'unknown', 'gone.md': 'gone' } as const;

  it('go, are moved, or wait, and each one that stays is named', async () => {
    const { deps, moved } = asking(standings);
    const sorted = await sortFiles(deps, paths, { dryRun: false });

    expect([sorted.goes, sorted.mine, sorted.waits, moved]).toEqual([[at('own.png'), at('gone.md')], [at('mine.png')], [at('old.png')], [at('mine.png')]]);
    expect(sorted.left).toEqual([
      { action: 'keep', path: 'Mailbox/mine.png', why: 'somebody changed it, so it goes to _archive/kept/ and is not deleted' },
      { action: 'keep', path: 'Mailbox/old.png', why: 'nobody knows whether somebody wrote in it' },
    ]);
    expect(sorted.words).toEqual({
      moved: { count: 1, bytes: 10 },
      keptIn: ['kb/_archive/kept/Mailbox/mine.png'],
      stays: { count: 0, bytes: 0 },
      unknown: { count: 1, bytes: 10 },
      unsure: { count: 0, bytes: 0 },
      unread: { count: 0, bytes: 0 },
      earlier: { count: 0, bytes: 0 },
      refused: 0,
    });
  });

  it('are only told of in a dry run', async () => {
    const { deps, moved } = asking(standings);
    const sorted = await sortFiles(deps, paths, { dryRun: true });
    expect([moved, sorted.mine, sorted.words?.moved.count, sorted.words?.keptIn]).toEqual([[], [at('mine.png')], 1, []]);
  });

  it('go when the person asks for it, but never a changed one or one that does not read', async () => {
    const { deps } = asking({ ...standings, 'unread.md': 'unknown' });
    const sorted = await sortFiles(deps, [...paths, at('unread.md')], { dryRun: false, deleteUnknown: true });
    expect([sorted.goes, sorted.mine, sorted.waits]).toEqual([[at('own.png'), at('gone.md'), at('old.png')], [at('mine.png')], [at('unread.md')]]);
    expect([sorted.words?.unsure.count, sorted.words?.unknown.count]).toEqual([1, 1]);
  });

  it('wait when the disk does not let a changed one go', async () => {
    const sorted = await sortFiles(asking(standings, 'mine.png').deps, paths, { dryRun: false });
    expect([sorted.waits, sorted.mine, sorted.words?.refused]).toEqual([[at('mine.png'), at('old.png')], [], 1]);
    expect(sorted.left[0]?.why).toBe('somebody changed it, and it could not be moved: held open');
  });

  it('go without a word when the tool wrote them, when a stopped run left them, or when there is no way to ask', async () => {
    const left = at('a.md.~a1b2c3');
    expect(await sortFiles(asking({ 'a.md.~a1b2c3': 'unknown' }).deps, [at('own.png'), left], { dryRun: false })).toEqual({
      goes: [at('own.png'), left],
      mine: [],
      waits: [],
      left: [],
    });
    expect(await sortFiles({ disk: { sizeOf: async () => 1 } }, paths, { dryRun: false })).toEqual({ goes: paths, mine: [], waits: [], left: [] });
  });
});

describe('a unit or a file whose record was damaged', () => {
  const why = 'the record of its texts is damaged or cannot be read, so nobody knows whether somebody wrote in it';

  it('stays, also when the person asks to delete what nobody knows, and says why', async () => {
    const rules = { dryRun: false, deleteUnknown: true };
    const units = await sortUnits(asking({ 'a.md': 'unread' }).deps, [unit('a', ['a.md'])], rules);
    expect([units.goes, units.left, units.words?.unread]).toEqual([[], [{ action: 'keep', path: 'Mailbox/a.md', why }], { count: 1, bytes: 10 }]);

    const files = await sortFiles(asking({ 'a.png': 'unread' }).deps, ['kb/Mailbox/a.png'], rules);
    expect([files.goes, files.waits, files.left, files.words?.unread.count]).toEqual([[], ['kb/Mailbox/a.png'], [{ action: 'keep', path: 'Mailbox/a.png', why }], 1]);
  });
});

describe('the files that an earlier run moved and did not name', () => {
  const moves = [
    { from: 'Mailbox/a.md', to: '_archive/kept/Mailbox/a.md' },
    { from: 'Mailbox/b.md', to: '_archive/kept/Mailbox/b.md' },
  ];
  const earlier = (): Asked['deps'] => {
    const { deps } = asking({ 'a.md': 'gone' });
    return deps.words === undefined ? deps : { ...deps, words: { ...deps.words, unnamed: async () => moves } };
  };

  it('are named with both paths, but not the ones that this prune says already', async () => {
    const done = [{ source: 'Mailbox', pruned: 0, kept: 0, bytes: 0, stuck: 0, lines: [], words: { ...NO_WORDS, keptIn: ['kb/_archive/kept/Mailbox/b.md'] } }];
    expect(await unnamedMoves(earlier(), done)).toEqual([
      {
        ...{ source: 'earlier run', pruned: 0, kept: 0, bytes: 0, stuck: 0 },
        lines: [{ action: 'keep', path: 'Mailbox/a.md', why: 'somebody changed it, and an earlier run moved it to _archive/kept/Mailbox/a.md' }],
        words: { ...NO_WORDS, keptIn: ['kb/_archive/kept/Mailbox/a.md'], earlier: { count: 1, bytes: 20 } },
      },
    ]);
  });

  it('are none when there are none, or no way to ask', async () => {
    expect([await unnamedMoves(asking({}).deps, []), await unnamedMoves({ disk: { sizeOf: async () => 1 } }, [])]).toEqual([[], []]);
  });

  it('give the row of the unit the place of its note', async () => {
    const sorted = await sortUnits(earlier(), [unit('a', ['a.md', 'a.pdf']), unit('c', ['c.md'])], { dryRun: false });
    expect(sorted.goes.map(({ row }) => row.archivePath)).toEqual(['_archive/kept/Mailbox/a.md', undefined]);
  });
});
