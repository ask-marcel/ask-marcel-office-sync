import { describe, expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import type { PruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import type { OwnWords, Standing } from './own-words.ts';
import { pruneSource } from './prune-steps.ts';
import type { PruneStepsDeps, SourcePrune } from './prune-steps.ts';

const at = (name: string): string => `kb/Mailbox/${name}`;

const unit = (name: string, files: ReadonlyArray<string>, age = '2026-09-01'): PruneUnit => ({
  facts: { key: name, age },
  note: `Mailbox/${name}`,
  files: files.map(at),
  row: { sourceKind: 'mailbox', source: 'Mailbox', key: name, kind: 'pruned', what: [], who: 'unknown', path: `Mailbox/${name}` },
  ageLabel: 'last message',
});

type Owed = ReadonlyArray<string>;
type Tried = { readonly deps: PruneStepsDeps; readonly disk: PruneDiskFake; readonly source: SourcePrune; readonly saved: Owed[] };

// Each file holds ten bytes.
const trying = (units: ReadonlyArray<PruneUnit>, standings: Readonly<Record<string, Standing>>): Tried => {
  const paths = [...units.flatMap((one) => one.files), at('old.png'), at('mine.png')];
  const files = createFilesFake({ texts: Object.fromEntries(paths.map((path) => [path, '0123456789'])) });
  const disk = createPruneDiskFake(files);
  const words: OwnWords = {
    kbRoot: 'kb',
    judge: async (path) => standings[path.slice(at('').length)] ?? 'own',
    judgeAgain: async () => 'own',
    letGo: async () => true,
    wouldGo: () => undefined,
    lookAgain: () => undefined,
    unnamed: async () => [],
    keepAside: async (paths) => ok(paths.map((path) => path.replace('kb/', 'kb/_archive/kept/'))),
  };
  const saved: Owed[] = [];
  const commit: SourcePrune['commit'] = async (_, owed) => {
    saved.push(owed);
    return ok(undefined);
  };
  const deps = { disk, owesDelete: async () => undefined, timezone: 'UTC', words };
  return { deps, disk, saved, source: { name: 'Mailbox', root: 'kb/Mailbox', units, owed: [], commit, indexes: async () => undefined } };
};

const rules = (dryRun: boolean): Parameters<typeof pruneSource>[1] => ({ limit: '2026-11-01', keepList: new Set(), dryRun });

describe('the prune of one source in which somebody wrote', () => {
  it('deletes the one file beside the one changed file, and saves both as owed first', async () => {
    const { deps, disk, saved, source } = trying([unit('a.md', ['a.md', 'a.pdf'])], { 'a.md': 'changed' });
    const pruned = await pruneSource(deps, rules(false), source);

    expect(disk.removed).toEqual([at('a.pdf')]);
    expect(saved).toEqual([[at('a.pdf'), at('a.md')], []]);
    expect(pruned.ok && [pruned.value.pruned, pruned.value.stuck, pruned.value.words?.moved.count]).toEqual([1, 0, 1]);
  });

  it('saves the state without a unit of which each file was changed, and deletes nothing', async () => {
    const { deps, disk, saved, source } = trying([unit('a.md', ['a.md'])], { 'a.md': 'changed' });
    await pruneSource(deps, rules(false), source);

    expect(disk.removed).toStrictEqual([]);
    expect(saved).toEqual([[at('a.md')], []]);
  });

  it('says in a dry run of each unit once what becomes of it, and counts only the bytes that go', async () => {
    const units = [unit('a.md', ['a.md', 'a.pdf']), unit('b.md', ['b.md']), unit('c.md', ['c.md']), unit('young.md', ['young.md'], '2026-11-20')];
    const { deps, disk, saved, source } = trying(units, { 'a.md': 'changed', 'b.md': 'unknown' });
    const pruned = await pruneSource(deps, rules(true), source);

    expect([disk.removed, saved]).toEqual([[], []]);
    expect(pruned.ok && [pruned.value.pruned, pruned.value.kept, pruned.value.bytes]).toEqual([2, 0, 20]);
    expect(pruned.ok && pruned.value.lines.map(({ action, path }) => `${action} ${path}`)).toEqual([
      'prune Mailbox/a.md',
      'prune Mailbox/c.md',
      'keep Mailbox/a.md',
      'keep Mailbox/b.md',
    ]);
  });

  it('has nothing to say of words when there were none', async () => {
    const { deps, source } = trying([unit('a.md', ['a.md'])], {});
    const pruned = await pruneSource(deps, rules(true), source);

    expect(pruned.ok && Object.keys(pruned.value)).toEqual(['source', 'pruned', 'kept', 'lines', 'bytes', 'stuck']);
  });

  it('keeps a shared picture that nobody knows as owed, says so each time, and then saves nothing new', async () => {
    const { deps, disk, saved, source } = trying([unit('a.md', ['a.md'])], { 'old.png': 'unknown' });
    const first = await pruneSource(deps, rules(false), { ...source, extra: () => [at('old.png')] });
    expect(saved).toEqual([[at('a.md'), at('old.png')], [at('old.png')]]);
    expect([disk.removed, first.ok && first.value.words?.unknown.count]).toEqual([[at('a.md')], 1]);

    const next = await pruneSource(deps, rules(false), { ...source, units: [], owed: [at('old.png')] });
    expect(saved).toHaveLength(2);
    expect(next.ok && [next.value.words?.unknown.count, next.value.lines.map(({ path }) => path)]).toEqual([1, ['Mailbox/old.png']]);
  });

  it('deletes such a picture once when the person asks for it, also when it is owed and unused now', async () => {
    const { deps, disk, saved, source } = trying([unit('a.md', ['a.md'])], { 'old.png': 'unknown' });
    await pruneSource(deps, { ...rules(false), deleteUnknown: true }, { ...source, owed: [at('old.png')], extra: () => [at('old.png')] });

    expect(disk.removed).toEqual([at('old.png'), at('a.md')]);
    expect(saved.at(-1)).toStrictEqual([]);
  });

  it('counts a changed shared picture with the changed notes', async () => {
    const { deps, disk, source } = trying([unit('a.md', ['a.md'])], { 'a.md': 'changed', 'mine.png': 'changed' });
    const pruned = await pruneSource(deps, rules(false), { ...source, extra: () => [at('mine.png')] });

    expect(disk.removed).toStrictEqual([]);
    expect(pruned.ok && pruned.value.words?.keptIn).toEqual(['kb/_archive/kept/Mailbox/a.md', 'kb/_archive/kept/Mailbox/mine.png']);
  });

  it('says in a dry run which note goes although nobody knows', async () => {
    const { deps, source } = trying([unit('a.md', ['a.md']), unit('b.md', ['b.md'])], { 'a.md': 'unknown' });
    const pruned = await pruneSource(deps, { ...rules(true), deleteUnknown: true }, source);

    expect(pruned.ok && pruned.value.lines.map(({ why }) => why)).toEqual(['last message 2026-09-01; nobody knows whether somebody wrote in it', 'last message 2026-09-01']);
  });
});
