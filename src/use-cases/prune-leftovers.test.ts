import { describe, expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import { compareText } from '../domain/utilities/compare-text.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import type { PruneDiskFakeSeed } from '../test-helpers/prune-disk-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import type { PruneDisk } from './ports/prune-disk.ts';
import { createPrune } from './prune.ts';
import type { PruneInput } from './prune.ts';
import { showPruned } from './run-prune.ts';
import type { PruneOutcome } from './run-prune.ts';

const OLD = 'kb/Mailbox/threads/budget/budget.md.~1a2b3c';
const ARCHIVED = 'kb/_archive/kept by hand/plan.md.~00ff00';
const YESTERDAY = 'kb/Mailbox/threads/budget/budget.md.~abcdef';

type Given = {
  readonly seed?: PruneDiskFakeSeed;
  readonly input?: Partial<PruneInput>;
  readonly disk?: (disk: PruneDisk) => PruneDisk;
  readonly logger?: LoggerFake;
};

const prune = async (
  files: FilesFake,
  { seed = {}, input = {}, disk = (one) => one, logger = createLoggerFake() }: Given = {}
): Promise<{
  readonly outcome: PruneOutcome;
  readonly owed: ReadonlyArray<string>;
}> => {
  const owed: string[] = [];
  const outcome = await createPrune({
    files,
    disk: disk(createPruneDiskFake(files, seed)),
    logger,
    kbRoot: 'kb',
    timezone: 'UTC',
    today: () => '2026-12-02',
    sources: async () => ok([]),
    owesDelete: async (stuck) => {
      owed.push(...stuck.map(({ path }) => path));
    },
  })({
    days: 30,
    dryRun: false,
    skip: [],
    keepFolders: [],
    keepList: new Set(),
    ...input,
  });
  return { outcome, owed };
};

const left = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].toSorted(compareText);

const world = (): FilesFake =>
  createFilesFake({
    texts: {
      [OLD]: 'an old mail',
      [ARCHIVED]: 'a copy',
      [YESTERDAY]: 'on its way',
      'kb/Mailbox/threads/budget/budget.md': 'the note',
    },
  });

const TIMES = {
  modified: {
    [OLD]: '2026-11-30T23:59:59.000Z',
    [ARCHIVED]: '2026-03-01T08:00:00.000Z',
    [YESTERDAY]: '2026-12-01T00:00:00.000Z',
  },
};

describe('the files that killed runs left behind', () => {
  it('go with a prune wherever they are, and one that was written yesterday stays with every note', async () => {
    const files = world();

    const { outcome } = await prune(files, { seed: TIMES });

    expect(left(files)).toEqual(['kb/Mailbox/threads/budget/budget.md', YESTERDAY]);
    expect(outcome).toMatchObject({
      ok: true,
      value: [{ source: 'leftover files', pruned: 2, kept: 0, bytes: 17, stuck: 0 }],
    });
  });

  it('go also when the prune leaves out the kind of their folder', async () => {
    const files = world();

    await prune(files, {
      seed: TIMES,
      input: { skip: ['mailbox', 'archive'] },
    });

    expect(left(files)).toEqual(['kb/Mailbox/threads/budget/budget.md', YESTERDAY]);
  });

  it('are named by a dry run, which deletes none', async () => {
    const files = world();

    const { outcome } = await prune(files, {
      seed: TIMES,
      input: { dryRun: true },
    });

    expect(left(files)).toHaveLength(4);
    expect(outcome.ok && outcome.value[0]?.lines).toEqual([
      {
        action: 'prune',
        path: '_archive/kept by hand/plan.md.~00ff00',
        why: 'left by a run that was stopped during a write',
      },
      {
        action: 'prune',
        path: 'Mailbox/threads/budget/budget.md.~1a2b3c',
        why: 'left by a run that was stopped during a write',
      },
    ]);
  });

  it('are written down for the next run when they will not delete', async () => {
    const { outcome, owed } = await prune(world(), {
      seed: { ...TIMES, busy: [OLD] },
    });

    expect(owed).toEqual([OLD]);
    expect(outcome).toMatchObject({ value: [{ stuck: 1 }] });
  });

  it('are known by the whole ending of the name only', async () => {
    const names = ['kb/a.md.~12345', 'kb/a.md.~1234567', 'kb/a.md.~12345g', 'kb/a.~123456.md', 'kb/a~123456'];
    const files = createFilesFake({
      texts: Object.fromEntries(names.map((name) => [name, 'mine'])),
    });

    const { outcome } = await prune(files);

    expect(left(files)).toEqual(names.toSorted(compareText));
    expect(outcome).toEqual({ ok: true, value: [] });
  });

  it('do not stop the prune when the folder cannot be listed, and the prune says that it did not look', async () => {
    const logger = createLoggerFake();
    const refused = (disk: PruneDisk): PruneDisk => ({
      ...disk,
      tree: async (folder) =>
        folder === 'kb'
          ? {
              ok: false,
              error: { kind: 'not-found', path: folder, message: 'EACCES' },
            }
          : disk.tree(folder),
    });

    const { outcome } = await prune(world(), {
      seed: TIMES,
      disk: refused,
      logger,
    });

    expect(outcome).toMatchObject({ ok: true, value: [{ source: 'leftover files', pruned: 0, stuck: 0, notLookedAt: 'EACCES' }] });
    expect(JSON.stringify(logger.calls)).toContain('prune.leftovers-unread');
  });

  it('do not make the prune speak of words that somebody wrote into a note', async () => {
    const prompt = createPromptFake();
    const view = {
      line: () => 'line',
      source: () => 'source',
      total: () => 'total',
      ownWords: () => 'own words',
    };
    const { outcome } = await prune(world(), { seed: TIMES });

    showPruned({ prompt, view }, outcome, false);

    expect(prompt.shown).toEqual(['source', 'total']);
  });
});
