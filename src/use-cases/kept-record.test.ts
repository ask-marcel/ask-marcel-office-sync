import { describe, expect, it } from 'bun:test';
import { pickerView } from '../composition/picker-view.ts';
import { NO_WORDS } from '../domain/prune-summary.ts';
import type { SourcePruned } from '../domain/prune-summary.ts';
import { err, ok } from '../domain/result.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import type { OpenChangeLog } from './change-log.ts';
import { createKeptRecord } from './kept-record.ts';
import type { Prune } from './prune.ts';
import { createRunPrune } from './run-prune.ts';
import { createUpdateWhenStale } from './update-when-stale.ts';

const RECORD = 'kb/.last-update.json';
const REQUEST = { days: 7, dryRun: false, skip: [], keepFolders: [], keepList: new Set<string>() };
const [MORNING, NOON, NIGHT] = ['2026-12-02T07:00:00.000Z', '2026-12-02T12:00:00.000Z', '2026-12-02T22:00:00.000Z'];
const VIEW = { line: () => '', source: () => '', total: () => '' };
const openChangeLog: OpenChangeLog = () => ({ record: async () => ok(undefined), close: async () => undefined });

const prunedWith = (names: ReadonlyArray<string>): SourcePruned => ({
  ...{ source: 'Mailbox', pruned: 1, kept: 0, bytes: 1, stuck: 0, lines: [] },
  words: { ...NO_WORDS, keptIn: names.map((name) => `kb/_archive/kept/${name}`) },
});
const keeping = (...names: ReadonlyArray<string>): Prune => {
  const work: Prune = async () => ok([prunedWith(names)]);
  return work;
};

// Each run hands back how often it forgot the list of the moves.
const prune = async (files: FilesFake, at: string, work: Prune, dryRun = false): Promise<number> => {
  let named = 0;
  const deps = { prune: work, prompt: createPromptFake([]), view: VIEW, openChangeLog, retry: async () => undefined, clock: createClockFake(at), changeFile: () => '' };
  const keepRecord = createKeptRecord({ files, logger: createLoggerFake(), kbRoot: 'kb' });
  await createRunPrune({
    ...deps,
    keepRecord,
    named: async () => {
      named += 1;
    },
  })({ ...REQUEST, dryRun });
  return named;
};

const update = async (files: FilesFake, at: string, work?: Prune): Promise<void> => {
  await createUpdateWhenStale({
    ...{ runSync: async () => ok([]), files, clock: createClockFake(at), logger: createLoggerFake(), prompt: createPromptFake([]), view: pickerView, kbRoot: 'kb' },
    ...{ openChangeLog, writeProblems: async () => undefined, pruneView: VIEW, prune: work },
  })({ command: 'update', driveIds: [], maxBytes: 1, concurrency: 4, dryRun: false, prune: work === undefined ? undefined : REQUEST });
};

const recordOf = (files: FilesFake): unknown => JSON.parse(files.written.get(RECORD) ?? 'null');
const heldBy = (record: unknown): FilesFake => createFilesFake({ texts: { [RECORD]: JSON.stringify(record) } });
const ONE = { count: 1, folders: ['_archive/kept'] };

describe('a prune by itself', () => {
  it('writes what it kept beside the other fields, and changes none of them', async () => {
    const others = { at: MORNING, last_run: MORNING, problems: 'unwritten', changed_notes: ONE, later: { a: 1 } };
    const files = heldBy(others);

    expect(await prune(files, NOON, keeping('a.md', 'b.md'))).toBe(1);

    expect(recordOf(files)).toEqual({ ...others, kept_notes: { count: 2, folders: ['_archive/kept'], run: NOON } });
    expect(files.written.get(RECORD)).toEndWith('}\n');
  });

  it('writes it also when there is no record, or one that cannot be read as such', async () => {
    for (const text of [undefined, 'not json', 'null', '[]', '7']) {
      const files = createFilesFake({ texts: text === undefined ? {} : { [RECORD]: text } });
      await prune(files, NOON, keeping('a.md'));
      expect(recordOf(files)).toEqual({ kept_notes: { ...ONE, run: NOON } });
    }
  });

  it('writes nothing when it kept nothing, when it stopped, or when it is a dry run', async () => {
    const files = createFilesFake();
    const stopped: Prune = async () => err({ step: 'a', cause: 'b', message: 'c' });
    expect([await prune(files, NOON, keeping()), await prune(files, NOON, stopped), await prune(files, NOON, keeping('a.md'), true)]).toEqual([1, 0, 0]);
    expect(files.writeLog).toStrictEqual([]);
  });

  it('keeps the list of the moves for the next prune when the record does not reach the disk, or cannot be read', async () => {
    const full = createFilesFake({ failWriteWith: { kind: 'write-failed', path: RECORD, message: 'full' } });
    const unread = createFilesFake({ failReadWith: { kind: 'read-failed', path: RECORD, message: 'busy' } });
    expect([await prune(full, NOON, keeping('a.md')), await prune(unread, NOON, keeping('a.md'))]).toEqual([0, 0]);
    expect(unread.writeLog).toStrictEqual([]);
  });
});

describe('a prune whose record is refused', () => {
  it('names the cause in the log, and is silent when it was written', async () => {
    const logger = createLoggerFake();
    const full = createFilesFake({ failWriteWith: { kind: 'write-failed', path: RECORD, message: 'full' } });
    expect(await createKeptRecord({ files: createFilesFake(), logger, kbRoot: 'kb' })(['kb/_archive/kept/a.md'], NOON)).toBe(true);
    expect(await createKeptRecord({ files: full, logger, kbRoot: 'kb' })(['kb/_archive/kept/a.md'], NOON)).toBe(false);
    expect(logger.calls).toEqual([{ level: 'warn', event: 'lastUpdate.unkept', meta: { cause: 'write-failed' } }]);
  });

  it('owes nothing when no record is asked for', async () => {
    let named = 0;
    await createRunPrune({
      ...{ prune: keeping('a.md'), prompt: createPromptFake([]), view: VIEW, openChangeLog, retry: async () => undefined, clock: createClockFake(NOON), changeFile: () => '' },
      named: async () => {
        named += 1;
      },
    })(REQUEST);
    expect(named).toBe(1);
  });
});

describe('an update after that', () => {
  it('keeps the field as it is, however many follow, and with a prune that kept nothing', async () => {
    const files = createFilesFake();
    await prune(files, MORNING, keeping('a.md'));
    await update(files, NOON);
    await update(files, NIGHT, keeping());
    expect(recordOf(files)).toEqual({ at: NIGHT, last_run: NIGHT, kept_notes: { ...ONE, run: MORNING } });
  });

  it('names the run of a field that the prune of an earlier update wrote', async () => {
    const files = createFilesFake();
    await update(files, MORNING, keeping('a.md'));
    expect(recordOf(files)).toEqual({ at: MORNING, last_run: MORNING, kept_notes: ONE });
    await update(files, NOON);
    expect(recordOf(files)).toEqual({ at: NOON, last_run: NOON, kept_notes: { ...ONE, run: MORNING } });
  });

  it('writes its own in the place of it when its prune kept something', async () => {
    const files = createFilesFake();
    await prune(files, MORNING, keeping('a.md'));
    await update(files, NOON, keeping('b.md', 'c.md'));
    expect(recordOf(files)).toEqual({ at: NOON, last_run: NOON, kept_notes: { count: 2, folders: ['_archive/kept'] } });
  });

  it('drops a field that is not in this form', async () => {
    const bad = [
      7,
      null,
      { count: '1', folders: [] },
      { count: 1, folders: 'a' },
      { count: 1, folders: [7] },
      { count: 1, folders: ['_archive/kept', 7], run: MORNING },
      { ...ONE, run: 7 },
    ];
    for (const kept of bad) {
      const files = heldBy({ at: MORNING, last_run: MORNING, kept_notes: kept });
      await update(files, NOON);
      expect(recordOf(files)).toEqual({ at: NOON, last_run: NOON });
    }
  });
});
