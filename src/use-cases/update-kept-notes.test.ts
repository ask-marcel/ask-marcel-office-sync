import { describe, expect, it } from 'bun:test';
import { pruneExitCode } from '../composition/exit-code.ts';
import { pickerView } from '../composition/picker-view.ts';
import { NO_WORDS } from '../domain/prune-summary.ts';
import type { PrunedWords, SourcePruned } from '../domain/prune-summary.ts';
import { err, ok } from '../domain/result.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFakeSeed } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import type { Prune } from './prune.ts';
import { createUpdateWhenStale } from './update-when-stale.ts';
import type { UpdateInput } from './update-when-stale.ts';

const UPDATE: UpdateInput = {
  ...{ command: 'update', driveIds: [], maxBytes: 1, concurrency: 4, dryRun: false },
  prune: { days: 7, dryRun: false, skip: [], keepFolders: [], keepList: new Set<string>() },
};

const prunedWith = (words: Partial<PrunedWords>): SourcePruned => ({ source: 'Mailbox', pruned: 1, kept: 0, bytes: 1, stuck: 0, lines: [], words: { ...NO_WORDS, ...words } });

type Updated = { readonly named: number; readonly record: Record<string, unknown>; readonly outcome: Awaited<ReturnType<ReturnType<typeof createUpdateWhenStale>>> };

const update = async (prune: Prune, input: Partial<UpdateInput> = {}, seed: FilesFakeSeed = {}): Promise<Updated> => {
  const files = createFilesFake(seed);
  let named = 0;
  const outcome = await createUpdateWhenStale({
    runSync: async () => ok([]),
    files,
    clock: createClockFake('2026-12-02T07:00:00.000Z'),
    logger: createLoggerFake(),
    prompt: createPromptFake([]),
    view: pickerView,
    kbRoot: 'kb',
    prune,
    pruneView: { line: () => '', source: () => '', total: () => '' },
    openChangeLog: () => ({ record: async () => ok(undefined), close: async () => undefined }),
    writeProblems: async () => undefined,
    named: async () => {
      named += 1;
    },
  })({ ...UPDATE, ...input });
  return { record: JSON.parse(files.written.get('kb/.last-update.json') ?? '{}'), outcome, named };
};

describe('an update whose prune keeps what somebody changed', () => {
  it('writes the number and the folders beside the time of the run, over all sources', async () => {
    const kept = ['kb/_archive/kept/Mailbox/a.md', 'kb/_archive/kept-2/Mailbox/a.md'];
    const { record, outcome } = await update(async () => ok([prunedWith({ keptIn: kept }), prunedWith({ keptIn: ['kb/_archive/kept/Calendar/b.md'] })]));

    expect(outcome).toEqual(ok([]));
    expect(record).toEqual({
      at: '2026-12-02T07:00:00.000Z',
      last_run: '2026-12-02T07:00:00.000Z',
      kept_notes: { count: 3, folders: ['_archive/kept', '_archive/kept-2'] },
    });
  });

  it('says nothing of it when there was none, also with no prune and with one that stopped', async () => {
    const stopped: Prune = async () => err({ step: 'savePruneState', cause: 'write-failed', message: 'full' });
    for (const { record } of [await update(async () => ok([prunedWith({})])), await update(async () => ok([]), { prune: undefined }), await update(stopped)])
      expect(record).not.toHaveProperty('kept_notes');
  });

  it('ends with failures when the disk did not let such a file go', async () => {
    const { outcome } = await update(async () => ok([prunedWith({ refused: 2 })]));

    expect(outcome.ok && outcome.value.map(({ kind, summary }) => [kind, summary.failed])).toEqual([['prune', 2]]);
    expect([pruneExitCode(ok([prunedWith({ refused: 1 })])), pruneExitCode(ok([prunedWith({ unknown: { count: 1, bytes: 1 } })]))]).toEqual([3, 0]);
  });

  it('forgets the moves only once they stand in the record, and never after a prune that stopped or a dry run', async () => {
    const done: Prune = async () => ok([prunedWith({})]);
    const stopped: Prune = async () => err({ step: 'savePruneState', cause: 'write-failed', message: 'full' });
    const runs = [
      await update(done),
      await update(stopped),
      await update(done, { dryRun: true }),
      await update(done, { prune: undefined }),
      await update(done, {}, { failWritesMatching: '.last-update.json' }),
    ];
    expect(runs.map(({ named }) => named)).toEqual([1, 0, 0, 0, 0]);
  });
});
