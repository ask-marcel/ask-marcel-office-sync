import { describe, expect, it } from 'bun:test';
import { emptyCalendarState, serializeCalendarState } from '../domain/calendar-state.ts';
import { ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import type { Files } from './ports/files.ts';
import { createPrune } from './prune.ts';

const STATE = 'kb/Calendar/.sync-state.json';
const PEOPLE = 'kb/Calendar/_meta/people.jsonl';
const NOTE = 'kb/Calendar/2026-09-01/Old.md';
const LINE = '{"event_id":"old","start":"2026-09-01T09:00:00Z"}\n';

const copyWith = (people: string | undefined): FilesFake => {
  const old = { file: NOTE, lastModified: '2026-01-05T08:00:00Z', subject: 'Old', outputs: [NOTE] };
  const state = serializeCalendarState({ ...emptyCalendarState(), events: { old }, ages: { old: { end: '2026-09-01T10:00:00Z' } } });
  return createFilesFake({ texts: { [STATE]: state, [NOTE]: '# Old', ...(people === undefined ? {} : { [PEOPLE]: people }) } });
};

// What the prune warned of the people.
const prune = async (disk: FilesFake, files: Files = disk): Promise<unknown> => {
  const logger = createLoggerFake();
  await createPrune({
    files,
    disk: createPruneDiskFake(disk),
    logger,
    kbRoot: 'kb',
    timezone: 'UTC',
    today: () => '2026-12-02',
    sources: async () => ok([]),
    owesDelete: async () => undefined,
  })({ days: 7, dryRun: false, skip: [], keepFolders: [], keepList: new Set(), recordChanges: async () => ok(undefined) });
  return logger.calls.filter(({ event }) => event === 'people.failed');
};

describe('the file with the people of the meetings, when a prune deletes a meeting', () => {
  it('has no line left of it, and nothing is warned of', async () => {
    const files = copyWith(LINE);

    expect(await prune(files)).toStrictEqual([]);
    expect(files.written.has(NOTE)).toBe(false);
    expect(files.written.get(PEOPLE)).toBe('');
  });

  it('says why when the disk does not take it, and the meeting goes all the same', async () => {
    const files = copyWith(LINE);
    const refusing: Files = {
      ...files,
      writeText: async (path, text) => (path === PEOPLE ? { ok: false, error: { kind: 'write-failed', path, message: 'held open' } } : files.writeText(path, text)),
    };

    expect(await prune(files, refusing)).toEqual([{ level: 'warn', event: 'people.failed', meta: { cause: 'write-failed' } }]);
    expect(files.written.has(NOTE)).toBe(false);
    expect(files.written.get(PEOPLE)).toBe(LINE);
  });
});
